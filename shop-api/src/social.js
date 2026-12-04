// OPENLINKD phase 3: friends, presence and lobby invites, and clans. The
// routes follow the stock client's API contract (FriendsApi.ts, ClanApi.ts)
// where one exists; OPENLINKD additions are marked. One clan per player keeps
// the name tag and clan-only lobbies unambiguous.
import { tx } from "./db.js";
import { checkDescription, checkName, checkTag } from "./moderation.js";
import { seasonAt } from "./seasons.js";

export const SOCIAL_RULES = Object.freeze({
  onlineMs: 150_000, // the client heartbeat runs every 60 s
  inviteTtlMs: 15 * 60_000,
  maxFriends: 200,
  maxPendingOut: 50,
  clanMaxMembers: 50,
  clanInviteTtlMs: 7 * 86_400_000,
});

export const SOCIAL_SCHEMA = `
CREATE TABLE IF NOT EXISTS friends (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL, PRIMARY KEY (user_id, friend_id)
);
CREATE TABLE IF NOT EXISTS friend_requests (
  from_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL, PRIMARY KEY (from_id, to_id)
);
CREATE INDEX IF NOT EXISTS friend_requests_to ON friend_requests(to_id);
CREATE TABLE IF NOT EXISTS presence (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL, lobby_id TEXT, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS lobby_invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_id TEXT NOT NULL, created_at INTEGER NOT NULL, dismissed_at INTEGER,
  UNIQUE (from_id, to_id, game_id)
);
CREATE INDEX IF NOT EXISTS lobby_invites_to ON lobby_invites(to_id, created_at);
CREATE TABLE IF NOT EXISTS clans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tag TEXT NOT NULL UNIQUE, name TEXT NOT NULL, name_lc TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '', is_open INTEGER NOT NULL DEFAULT 1,
  created_by TEXT, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS clan_members (
  clan_id INTEGER NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL, joined_at INTEGER NOT NULL, PRIMARY KEY (clan_id, user_id)
);
CREATE TABLE IF NOT EXISTS clan_requests (
  clan_id INTEGER NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL, PRIMARY KEY (clan_id, user_id)
);
CREATE TABLE IF NOT EXISTS clan_invites (
  clan_id INTEGER NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invited_by TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (clan_id, user_id)
);
CREATE TABLE IF NOT EXISTS clan_bans (
  clan_id INTEGER NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  banned_by TEXT, reason TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (clan_id, user_id)
);
`;

const iso = (ms) => new Date(ms).toISOString();
const R = (status, body) => ({ status, body });
const ROLE_RANK = { leader: 3, officer: 2, member: 1 };
const GAME_ID = /^[A-Za-z0-9]{4,20}$/;
const pageArgs = (q, max = 100) => {
  const page = Math.max(1, Math.floor(Number(q?.get?.("page"))) || 1);
  const limit = Math.min(max, Math.max(1, Math.floor(Number(q?.get?.("limit"))) || 20));
  return { page, limit, offset: (page - 1) * limit };
};
const likeArg = (s) => `%${s.replace(/[%_\\]/g, "")}%`;

export function createSocial(db, { now = () => Date.now() } = {}) {
  db.exec(SOCIAL_SCHEMA);
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const all = (sql, ...a) => db.prepare(sql).all(...a);
  const run = (sql, ...a) => db.prepare(sql).run(...a);
  const count = (sql, ...a) => Number(one(sql, ...a).n);

  /** A user by publicId, or by username (case-insensitive; "Name#1234" also works). */
  function findUser(idOrName) {
    const s = String(idOrName ?? "").trim();
    if (!s || s.length > 60) return null;
    return one("SELECT * FROM users WHERE public_id=?", s)
      ?? one("SELECT * FROM users WHERE username_lc=?", s.replace(/[#.]\d{1,6}$/, "").toLowerCase()) ?? null;
  }
  const entry = (u, at) => ({ publicId: u.public_id, username: u.username, createdAt: iso(at) });
  const areFriends = (a, b) => !!one("SELECT 1 FROM friends WHERE user_id=? AND friend_id=?", a, b);

  // ------------------------------------------------------------ presence
  function presenceOf(userId) {
    const p = one("SELECT status, lobby_id, updated_at FROM presence WHERE user_id=?", userId);
    if (!p || now() - p.updated_at > SOCIAL_RULES.onlineMs) return { status: "offline", lobbyId: null };
    return { status: p.status, lobbyId: p.status === "lobby" ? p.lobby_id : null };
  }
  function heartbeat(user, body) {
    let status = ["online", "lobby", "game"].includes(body?.status) ? body.status : "online";
    const lobbyId = status === "lobby" && GAME_ID.test(String(body?.lobbyId ?? "")) ? String(body.lobbyId) : null;
    if (status === "lobby" && !lobbyId) status = "online";
    run(`INSERT INTO presence(user_id,status,lobby_id,updated_at) VALUES (?,?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET status=excluded.status, lobby_id=excluded.lobby_id, updated_at=excluded.updated_at`,
    user.id, status, lobbyId, now());
    return { presence: presenceOf(user.id), invites: pendingInvites(user.id), unread: unread(user.id) };
  }
  function goOffline(user) { run("DELETE FROM presence WHERE user_id=?", user.id); }
  function pendingInvites(userId) {
    return all(`SELECT li.id, li.game_id, li.created_at, u.public_id, u.username FROM lobby_invites li JOIN users u ON u.id=li.from_id
      WHERE li.to_id=? AND li.dismissed_at IS NULL AND li.created_at>? ORDER BY li.created_at DESC LIMIT 10`, userId, now() - SOCIAL_RULES.inviteTtlMs)
      .map((r) => ({ id: r.id, gameId: r.game_id, from: { publicId: r.public_id, username: r.username }, createdAt: iso(r.created_at),
        expiresAt: iso(r.created_at + SOCIAL_RULES.inviteTtlMs) }));
  }
  function unread(userId) {
    const friendRequests = count("SELECT COUNT(*) n FROM friend_requests WHERE to_id=?", userId);
    const clanInvites = count("SELECT COUNT(*) n FROM clan_invites WHERE user_id=? AND created_at>?", userId, now() - SOCIAL_RULES.clanInviteTtlMs);
    const lobbyInvites = pendingInvites(userId).length;
    return { friendRequests, clanInvites, lobbyInvites, total: friendRequests + clanInvites + lobbyInvites };
  }
  function invite(user, body) {
    const to = findUser(body?.to);
    if (!to || to.id === user.id) return R(404, { error: "not_found" });
    if (!areFriends(user.id, to.id)) return R(403, { error: "not_friends" });
    const gameId = String(body?.gameId ?? "");
    if (!GAME_ID.test(gameId)) return R(400, { error: "bad_game" });
    const r = run(`INSERT INTO lobby_invites(from_id,to_id,game_id,created_at) VALUES (?,?,?,?)
      ON CONFLICT(from_id,to_id,game_id) DO UPDATE SET created_at=excluded.created_at, dismissed_at=NULL
      WHERE lobby_invites.created_at < excluded.created_at - 60000`, user.id, to.id, gameId, now());
    return R(200, { status: r.changes ? "sent" : "already_sent" });
  }
  function dismissInvite(user, id) {
    const r = run("UPDATE lobby_invites SET dismissed_at=? WHERE id=? AND to_id=? AND dismissed_at IS NULL", now(), Number(id), user.id);
    return r.changes ? R(204) : R(404, { error: "not_found" });
  }

  // ------------------------------------------------------------- friends
  function friendIds(userId) {
    return all("SELECT u.public_id FROM friends f JOIN users u ON u.id=f.friend_id WHERE f.user_id=?", userId).map((r) => r.public_id);
  }
  function listFriends(user, q) {
    const { page, limit, offset } = pageArgs(q);
    const total = count("SELECT COUNT(*) n FROM friends WHERE user_id=?", user.id);
    // Online and in-lobby friends first, then in a game, then offline.
    const rows = all(`SELECT u.*, f.created_at AS since, p.status AS p_status, p.updated_at AS p_at FROM friends f JOIN users u ON u.id=f.friend_id
      LEFT JOIN presence p ON p.user_id=u.id WHERE f.user_id=?
      ORDER BY CASE WHEN p.updated_at IS NULL OR p.updated_at < ? THEN 3 WHEN p.status='lobby' THEN 0 WHEN p.status='online' THEN 1 ELSE 2 END, u.username_lc
      LIMIT ? OFFSET ?`, user.id, now() - SOCIAL_RULES.onlineMs, limit, offset);
    return { results: rows.map((u) => ({ ...entry(u, u.since), presence: presenceOf(u.id) })), total, page, limit };
  }
  function requests(user) {
    const incoming = all("SELECT u.*, r.created_at AS at FROM friend_requests r JOIN users u ON u.id=r.from_id WHERE r.to_id=? ORDER BY r.created_at DESC", user.id).map((u) => entry(u, u.at));
    const outgoing = all("SELECT u.*, r.created_at AS at FROM friend_requests r JOIN users u ON u.id=r.to_id WHERE r.from_id=? ORDER BY r.created_at DESC", user.id).map((u) => entry(u, u.at));
    return { incoming, outgoing };
  }
  const befriend = (a, b) => {
    run("INSERT OR IGNORE INTO friends(user_id,friend_id,created_at) VALUES (?,?,?)", a, b, now());
    run("INSERT OR IGNORE INTO friends(user_id,friend_id,created_at) VALUES (?,?,?)", b, a, now());
    run("DELETE FROM friend_requests WHERE (from_id=? AND to_id=?) OR (from_id=? AND to_id=?)", a, b, b, a);
  };
  function sendRequest(user, target) {
    const to = findUser(target);
    if (!to) return R(404, { error: "not_found" });
    if (to.id === user.id) return R(400, { error: "self" });
    if (areFriends(user.id, to.id)) return R(409, { error: "already_friends" });
    return tx(db, () => {
      // A request the other way already exists: that is mutual, so accept it.
      if (one("SELECT 1 FROM friend_requests WHERE from_id=? AND to_id=?", to.id, user.id)) { befriend(user.id, to.id); return R(200, { status: "accepted" }); }
      if (one("SELECT 1 FROM friend_requests WHERE from_id=? AND to_id=?", user.id, to.id)) return R(409, { error: "already_requested" });
      if (count("SELECT COUNT(*) n FROM friend_requests WHERE from_id=?", user.id) >= SOCIAL_RULES.maxPendingOut) return R(429, { error: "too_many_pending" });
      if (count("SELECT COUNT(*) n FROM friends WHERE user_id=?", user.id) >= SOCIAL_RULES.maxFriends) return R(400, { error: "friend_limit" });
      run("INSERT INTO friend_requests(from_id,to_id,created_at) VALUES (?,?,?)", user.id, to.id, now());
      return R(200, { status: "requested" });
    });
  }
  function acceptRequest(user, publicId) {
    const from = findUser(publicId);
    if (!from || !one("SELECT 1 FROM friend_requests WHERE from_id=? AND to_id=?", from.id, user.id)) return R(404, { error: "not_found" });
    tx(db, () => befriend(user.id, from.id));
    return R(204);
  }
  function deleteRequest(user, publicId) {
    const o = findUser(publicId);
    if (!o) return R(404, { error: "not_found" });
    const r = run("DELETE FROM friend_requests WHERE (from_id=? AND to_id=?) OR (from_id=? AND to_id=?)", o.id, user.id, user.id, o.id);
    return r.changes ? R(204) : R(404, { error: "not_found" });
  }
  function removeFriend(user, publicId) {
    const o = findUser(publicId);
    if (!o || !areFriends(user.id, o.id)) return R(404, { error: "not_found" });
    run("DELETE FROM friends WHERE (user_id=? AND friend_id=?) OR (user_id=? AND friend_id=?)", user.id, o.id, o.id, user.id);
    return R(204);
  }
  // --------------------------------------------------------------- clans
  const clanByTag = (tag) => one("SELECT * FROM clans WHERE tag=?", String(tag ?? "").toUpperCase());
  const membership = (userId) => one("SELECT cm.*, c.tag, c.name FROM clan_members cm JOIN clans c ON c.id=cm.clan_id WHERE cm.user_id=?", userId);
  const memberCount = (clanId) => count("SELECT COUNT(*) n FROM clan_members WHERE clan_id=?", clanId);
  const roleIn = (clanId, userId) => one("SELECT role FROM clan_members WHERE clan_id=? AND user_id=?", clanId, userId)?.role ?? null;
  const staff = (clanId, userId) => (ROLE_RANK[roleIn(clanId, userId)] ?? 0) >= 2;
  const info = (c) => ({ name: c.name, tag: c.tag, description: c.description, isOpen: !!c.is_open, createdAt: iso(c.created_at), memberCount: memberCount(c.id) });
  const bad = (chk) => R(400, { code: chk.code, message: chk.message });

  function createClan(user, body) {
    const t = checkTag(body?.tag); if (!t.ok) return bad(t);
    const n = checkName(body?.name); if (!n.ok) return bad(n);
    const d = checkDescription(body?.description); if (!d.ok) return bad(d);
    if (!user.email_verified_at) return R(403, { code: "unverified", message: "Verify your email before creating a clan." });
    return tx(db, () => {
      if (membership(user.id)) return R(409, { code: "already_in_clan", message: "Leave your clan first." });
      if (clanByTag(t.tag)) return R(409, { code: "tag_taken", message: "That tag is taken." });
      if (one("SELECT 1 FROM clans WHERE name_lc=?", n.name.toLowerCase())) return R(409, { code: "name_taken", message: "That name is taken." });
      const r = run("INSERT INTO clans(tag,name,name_lc,description,is_open,created_by,created_at) VALUES (?,?,?,?,?,?,?)",
        t.tag, n.name, n.name.toLowerCase(), d.description, body?.isOpen === false ? 0 : 1, user.id, now());
      run("INSERT INTO clan_members(clan_id,user_id,role,joined_at) VALUES (?,?,?,?)", r.lastInsertRowid, user.id, "leader", now());
      run("DELETE FROM clan_requests WHERE user_id=?", user.id);
      run("DELETE FROM clan_invites WHERE user_id=?", user.id);
      return R(201, info(clanByTag(t.tag)));
    });
  }
  function browse(q) {
    const { page, limit, offset } = pageArgs(q, 50);
    const where = []; const args = [];
    const search = String(q.get("search") ?? "").trim().toLowerCase();
    if (search) { where.push("(c.name_lc LIKE ? OR lower(c.tag) LIKE ?)"); args.push(likeArg(search), likeArg(search)); }
    if (q.get("open") === "true") where.push("c.is_open=1"); else if (q.get("open") === "false") where.push("c.is_open=0");
    const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const sf = q.get("sortField"); const dir = q.get("sortOrder") === "ASC" ? "ASC" : "DESC";
    const order = sf === "name" ? `c.name_lc ${q.get("sortOrder") === "DESC" ? "DESC" : "ASC"}` : sf === "createdAt" ? `c.created_at ${dir}` : `members ${dir}, c.created_at ASC`;
    const total = count(`SELECT COUNT(*) n FROM clans c ${w}`, ...args);
    const rows = all(`SELECT c.*, (SELECT COUNT(*) FROM clan_members m WHERE m.clan_id=c.id) AS members FROM clans c ${w} ORDER BY ${order} LIMIT ? OFFSET ?`, ...args, limit, offset);
    return { results: rows.map(info), total, page, limit };
  }
  function detail(tag) { const c = clanByTag(tag); return c ? R(200, info(c)) : R(404, { error: "not_found" }); }
  function updateClan(user, tag, body) {
    const c = clanByTag(tag); if (!c) return R(404, { error: "not_found" });
    const role = roleIn(c.id, user.id);
    if (!staff(c.id, user.id)) return R(403, { error: "forbidden" });
    const next = { name: c.name, description: c.description, is_open: c.is_open };
    if (body?.name !== undefined && body.name !== c.name) {
      if (role !== "leader") return R(403, { error: "forbidden" });
      const n = checkName(body.name); if (!n.ok) return bad(n);
      if (n.name.toLowerCase() !== c.name_lc && one("SELECT 1 FROM clans WHERE name_lc=?", n.name.toLowerCase())) return R(409, { code: "name_taken", message: "That name is taken." });
      next.name = n.name;
    }
    if (body?.description !== undefined) { const d = checkDescription(body.description); if (!d.ok) return bad(d); next.description = d.description; }
    if (body?.isOpen !== undefined) next.is_open = body.isOpen ? 1 : 0;
    run("UPDATE clans SET name=?, name_lc=?, description=?, is_open=? WHERE id=?", next.name, next.name.toLowerCase(), next.description, next.is_open, c.id);
    return R(200, info(clanByTag(c.tag)));
  }
  // OPENLINKD: clanwars.js forfeits open wars and pays the treasury to the
  // leader ending the clan, in the same transaction as the delete.
  let clanEndHook = null;
  const setClanEndHook = (fn) => { clanEndHook = fn; };
  const endClan = (c, user) => tx(db, () => { clanEndHook?.(c, user); run("DELETE FROM clans WHERE id=?", c.id); });
  function disband(user, tag) {
    const c = clanByTag(tag); if (!c) return R(404, { error: "not_found" });
    if (roleIn(c.id, user.id) !== "leader") return R(403, { error: "forbidden" });
    endClan(c, user);
    return R(204);
  }
  function members(viewer, tag, q) {
    const c = clanByTag(tag); if (!c) return R(404, { error: "not_found" });
    const { page, limit, offset } = pageArgs(q);
    const search = String(q.get("search") ?? "").trim().toLowerCase();
    const args = [c.id]; let w = "cm.clan_id=?";
    if (search) { w += " AND u.username_lc LIKE ?"; args.push(likeArg(search)); }
    const total = count(`SELECT COUNT(*) n FROM clan_members cm JOIN users u ON u.id=cm.user_id WHERE ${w}`, ...args);
    const rows = all(`SELECT cm.role, cm.joined_at, u.public_id, u.username FROM clan_members cm JOIN users u ON u.id=cm.user_id WHERE ${w}
      ORDER BY CASE cm.role WHEN 'leader' THEN 0 WHEN 'officer' THEN 1 ELSE 2 END, cm.joined_at LIMIT ? OFFSET ?`, ...args, limit, offset);
    const body = { results: rows.map((r) => ({ role: r.role, joinedAt: iso(r.joined_at), publicId: r.public_id, username: r.username })), total, page, limit };
    if (viewer && staff(c.id, viewer.id)) body.pendingRequests = count("SELECT COUNT(*) n FROM clan_requests WHERE clan_id=?", c.id);
    return R(200, body);
  }
  function addMember(c, userId) {
    run("INSERT INTO clan_members(clan_id,user_id,role,joined_at) VALUES (?,?,?,?)", c.id, userId, "member", now());
    run("DELETE FROM clan_requests WHERE user_id=?", userId);
    run("DELETE FROM clan_invites WHERE user_id=?", userId);
  }
  const invitedTo = (clanId, userId) => !!one("SELECT 1 FROM clan_invites WHERE clan_id=? AND user_id=? AND created_at>?", clanId, userId, now() - SOCIAL_RULES.clanInviteTtlMs);
  function join(user, tag) {
    const c = clanByTag(tag); if (!c) return R(404, { error: "not_found" });
    return tx(db, () => {
      const m = membership(user.id);
      if (m) return R(409, { message: m.clan_id === c.id ? "Already a member." : "Leave your clan first." });
      const ban = one("SELECT reason FROM clan_bans WHERE clan_id=? AND user_id=?", c.id, user.id);
      if (ban) return R(403, { code: "BANNED", reason: ban.reason ?? null });
      if (memberCount(c.id) >= SOCIAL_RULES.clanMaxMembers) return R(409, { message: "This clan is full." });
      if (c.is_open || invitedTo(c.id, user.id)) { addMember(c, user.id); return R(200, { status: "joined" }); }
      if (one("SELECT 1 FROM clan_requests WHERE clan_id=? AND user_id=?", c.id, user.id)) return R(409, { message: "Request already pending." });
      run("INSERT INTO clan_requests(clan_id,user_id,created_at) VALUES (?,?,?)", c.id, user.id, now());
      return R(200, { status: "requested" });
    });
  }
  function leave(user, tag) {
    const c = clanByTag(tag); if (!c) return R(404, { error: "not_found" });
    const role = roleIn(c.id, user.id); if (!role) return R(404, { error: "not_member" });
    if (role === "leader") {
      if (memberCount(c.id) > 1) return R(409, { code: "transfer_first", message: "Transfer leadership before leaving." });
      endClan(c, user); // the last member leaving ends the clan
      return R(204);
    }
    run("DELETE FROM clan_members WHERE clan_id=? AND user_id=?", c.id, user.id);
    return R(204);
  }
  function memberAction(user, tag, action, body) {
    const c = clanByTag(tag); if (!c) return R(404, { error: "not_found" });
    const actor = roleIn(c.id, user.id);
    const target = findUser(body?.targetPublicId);
    if (!actor) return R(403, { error: "forbidden" });
    if (!target) return R(404, { error: "not_found" });
    const trole = roleIn(c.id, target.id);
    const outranks = trole ? ROLE_RANK[actor] > ROLE_RANK[trole] : true;
    if (action === "ban") {
      if (ROLE_RANK[actor] < 2 || target.id === user.id || !outranks) return R(403, { error: "forbidden" });
      const reason = typeof body?.reason === "string" && body.reason.trim() ? body.reason.trim().slice(0, 200) : null;
      tx(db, () => {
        run("DELETE FROM clan_members WHERE clan_id=? AND user_id=?", c.id, target.id);
        run("DELETE FROM clan_requests WHERE clan_id=? AND user_id=?", c.id, target.id);
        run("DELETE FROM clan_invites WHERE clan_id=? AND user_id=?", c.id, target.id);
        run("INSERT OR REPLACE INTO clan_bans(clan_id,user_id,banned_by,reason,created_at) VALUES (?,?,?,?,?)", c.id, target.id, user.id, reason, now());
      });
      return R(204);
    }
    if (action === "unban") {
      if (ROLE_RANK[actor] < 2) return R(403, { error: "forbidden" });
      return run("DELETE FROM clan_bans WHERE clan_id=? AND user_id=?", c.id, target.id).changes ? R(204) : R(404, { error: "not_found" });
    }
    if (!trole || target.id === user.id) return R(404, { error: "not_found" });
    if (action === "kick") {
      if (ROLE_RANK[actor] < 2 || !outranks) return R(403, { error: "forbidden" });
      run("DELETE FROM clan_members WHERE clan_id=? AND user_id=?", c.id, target.id);
      return R(204);
    }
    if (actor !== "leader") return R(403, { error: "forbidden" });
    const setRole = (r, id) => run("UPDATE clan_members SET role=? WHERE clan_id=? AND user_id=?", r, c.id, id);
    if (action === "promote") { if (trole !== "member") return R(409, { error: "not_a_member_role" }); setRole("officer", target.id); return R(204); }
    if (action === "demote") { if (trole !== "officer") return R(409, { error: "not_an_officer" }); setRole("member", target.id); return R(204); }
    if (action === "transfer") { tx(db, () => { setRole("officer", user.id); setRole("leader", target.id); }); return R(204); }
    return R(404, { error: "not_found" });
  }
  function clanRequests(user, tag, q) {
    const c = clanByTag(tag); if (!c) return R(404, { error: "not_found" });
    if (!staff(c.id, user.id)) return R(403, { error: "forbidden" });
    const { page, limit, offset } = pageArgs(q);
    const total = count("SELECT COUNT(*) n FROM clan_requests WHERE clan_id=?", c.id);
    const rows = all("SELECT r.created_at, u.public_id, u.username FROM clan_requests r JOIN users u ON u.id=r.user_id WHERE r.clan_id=? ORDER BY r.created_at LIMIT ? OFFSET ?", c.id, limit, offset);
    return R(200, { results: rows.map((r) => ({ publicId: r.public_id, username: r.username, createdAt: iso(r.created_at) })), total, page, limit });
  }
  function decideRequest(user, tag, body, approve) {
    const c = clanByTag(tag); if (!c) return R(404, { error: "not_found" });
    if (!staff(c.id, user.id)) return R(403, { error: "forbidden" });
    const target = findUser(body?.targetPublicId);
    if (!target || !one("SELECT 1 FROM clan_requests WHERE clan_id=? AND user_id=?", c.id, target.id)) return R(404, { error: "not_found" });
    return tx(db, () => {
      if (!approve) { run("DELETE FROM clan_requests WHERE clan_id=? AND user_id=?", c.id, target.id); return R(204); }
      if (membership(target.id)) { run("DELETE FROM clan_requests WHERE user_id=?", target.id); return R(409, { message: "That player already joined a clan." }); }
      if (memberCount(c.id) >= SOCIAL_RULES.clanMaxMembers) return R(409, { message: "This clan is full." });
      addMember(c, target.id);
      return R(204);
    });
  }
  function withdraw(user, tag) {
    const c = clanByTag(tag); if (!c) return R(404, { error: "not_found" });
    return run("DELETE FROM clan_requests WHERE clan_id=? AND user_id=?", c.id, user.id).changes ? R(204) : R(404, { error: "not_found" });
  }
  function bans(user, tag, q) {
    const c = clanByTag(tag); if (!c) return R(404, { error: "not_found" });
    if (!staff(c.id, user.id)) return R(403, { error: "forbidden" });
    const { page, limit, offset } = pageArgs(q);
    const total = count("SELECT COUNT(*) n FROM clan_bans WHERE clan_id=?", c.id);
    const rows = all(`SELECT b.reason, b.created_at, u.public_id, u.username, bu.public_id AS by_pid, bu.username AS by_name FROM clan_bans b
      JOIN users u ON u.id=b.user_id LEFT JOIN users bu ON bu.id=b.banned_by WHERE b.clan_id=? ORDER BY b.created_at DESC LIMIT ? OFFSET ?`, c.id, limit, offset);
    return R(200, { results: rows.map((r) => ({ publicId: r.public_id, username: r.username, bannedBy: r.by_pid ?? "", bannedByUsername: r.by_name ?? null,
      reason: r.reason ?? null, createdAt: iso(r.created_at) })), total, page, limit });
  }
  // OPENLINKD: leaders and officers invite players by username.
  function inviteToClan(user, tag, body) {
    const c = clanByTag(tag); if (!c) return R(404, { error: "not_found" });
    if (!staff(c.id, user.id)) return R(403, { error: "forbidden" });
    const target = findUser(body?.username ?? body?.targetPublicId);
    if (!target) return R(404, { error: "not_found", message: "No player with that name." });
    if (membership(target.id)) return R(409, { error: "already_in_clan", message: "That player is already in a clan." });
    if (one("SELECT 1 FROM clan_bans WHERE clan_id=? AND user_id=?", c.id, target.id)) return R(409, { error: "banned", message: "That player is banned from this clan." });
    run("INSERT OR REPLACE INTO clan_invites(clan_id,user_id,invited_by,created_at) VALUES (?,?,?,?)", c.id, target.id, user.id, now());
    return R(200, { status: "invited", username: target.username });
  }
  function myClanInvites(user) {
    return all(`SELECT c.*, ci.created_at AS at, u.username AS by_name FROM clan_invites ci JOIN clans c ON c.id=ci.clan_id LEFT JOIN users u ON u.id=ci.invited_by
      WHERE ci.user_id=? AND ci.created_at>? ORDER BY ci.created_at DESC`, user.id, now() - SOCIAL_RULES.clanInviteTtlMs)
      .map((c) => ({ ...info(c), invitedBy: c.by_name ?? null, invitedAt: iso(c.at) }));
  }
  function answerClanInvite(user, tag, accept) {
    const c = clanByTag(tag); if (!c) return R(404, { error: "not_found" });
    if (!invitedTo(c.id, user.id)) return R(404, { error: "not_found" });
    if (!accept) { run("DELETE FROM clan_invites WHERE clan_id=? AND user_id=?", c.id, user.id); return R(204); }
    return join(user, tag);
  }
  // Verified (server-recorded) public and private games members played while in the clan.
  function clanGames(tag, q) {
    const c = clanByTag(tag); if (!c) return R(404, { error: "not_found" });
    const f = q.get("filter");
    const fw = f === "ffa" ? "AND gp.mode_key='Free For All'" : f === "team" ? "AND gp.mode_key='Team'" : f === "hvn" ? "AND gp.mode_key='Humans Vs Nations'" : f === "ranked" ? "AND gp.ranked=1" : "";
    const cursor = Number(q.get("cursor")) || null;
    const rows = all(`SELECT gp.*, u.public_id FROM game_players gp JOIN clan_members cm ON cm.user_id=gp.user_id AND cm.clan_id=?
      JOIN users u ON u.id=gp.user_id WHERE gp.game_type IN ('Public','Private') AND gp.start>=cm.joined_at ${fw} ${cursor ? "AND gp.start<?" : ""}
      ORDER BY gp.start DESC, gp.game_id DESC LIMIT 400`, c.id, ...(cursor ? [cursor] : []));
    const games = new Map();
    for (const r of rows) {
      if (!games.has(r.game_id)) {
        if (games.size >= 20) break;
        games.set(r.game_id, { gameId: r.game_id, start: iso(r.start), durationSeconds: Math.max(0, Math.round(Number(r.duration) || 0)), map: r.map || undefined, mode: r.game_mode || undefined,
          playerTeams: r.player_teams ?? undefined, rankedType: r.ranked ? "ffa" : undefined, result: "defeat", totalPlayers: r.total_players ?? undefined, clanPlayers: [], _s: r.start });
      }
      const g = games.get(r.game_id);
      g.clanPlayers.push({ publicId: r.public_id, username: r.username || "Player", verified: true, won: r.result === "victory" });
      if (r.result === "victory") g.result = "victory";
    }
    const list = [...games.values()];
    return R(200, { results: list.map(({ _s, ...g }) => g), nextCursor: list.length === 20 ? String(list.at(-1)._s) : null });
  }
  /** Clan board: members' current-season Caps and lifetime verified wins (public and private games). */
  function leaderboard() {
    const s = seasonAt(now());
    const rows = all(`SELECT c.tag, c.name, c.created_at,
        (SELECT COUNT(*) FROM clan_members m WHERE m.clan_id=c.id) AS members,
        COALESCE((SELECT SUM(sc.caps) FROM season_caps sc JOIN clan_members m ON m.user_id=sc.user_id WHERE m.clan_id=c.id AND sc.season=?),0) AS caps,
        (SELECT COUNT(*) FROM game_players gp JOIN clan_members m ON m.user_id=gp.user_id WHERE m.clan_id=c.id AND gp.game_type IN ('Public','Private') AND gp.result='victory') AS wins
      FROM clans c ORDER BY caps DESC, wins DESC, c.created_at ASC LIMIT 100`, s.season);
    return { season: s.season, seasonName: s.name, endsAt: iso(s.endsAt),
      clans: rows.map((r, i) => ({ rank: i + 1, tag: r.tag, name: r.name, memberCount: Number(r.members), seasonCaps: Number(r.caps), wins: Number(r.wins) })) };
  }
  /** player.clans and player.clanRequests for /users/@me. */
  function meClans(userId) {
    const m = membership(userId);
    return {
      clans: m ? [{ tag: m.tag, name: m.name, role: m.role, joinedAt: iso(m.joined_at), memberCount: memberCount(m.clan_id) }] : [],
      clanRequests: all("SELECT c.tag, c.name, r.created_at FROM clan_requests r JOIN clans c ON c.id=r.clan_id WHERE r.user_id=?", userId)
        .map((r) => ({ tag: r.tag, name: r.name, createdAt: iso(r.created_at) })),
    };
  }
  /** Every clan tag is reserved: the game server drops a tag the player is not a member of. */
  const reservedTags = () => all("SELECT tag FROM clans ORDER BY tag").map((r) => r.tag);

  return {
    findUser, presenceOf, heartbeat, goOffline, invite, dismissInvite, pendingInvites, unread,
    friendIds, listFriends, requests, sendRequest, acceptRequest, deleteRequest, removeFriend,
    createClan, browse, detail, updateClan, disband, members, join, leave, memberAction, clanRequests, decideRequest, withdraw, bans,
    inviteToClan, myClanInvites, answerClanInvite, clanGames, leaderboard, meClans, reservedTags, clanByTag, membership, setClanEndHook,
  };
}
