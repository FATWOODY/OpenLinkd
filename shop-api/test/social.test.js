import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";
import { createApp } from "../src/app.js";
import { openDb } from "../src/db.js";
import { loadCatalog } from "../src/shop.js";
import { createStats } from "../src/stats.js";
import { createSocial, SOCIAL_RULES } from "../src/social.js";
import { blocked, checkName, checkTag } from "../src/moderation.js";

const quiet = { info() {}, warn() {}, error() {} };
const q = (o = {}) => new URLSearchParams(o);

function world() {
  const db = openDb(":memory:");
  let t = Date.parse("2026-12-03T18:00:00Z");
  const stats = createStats(db, { now: () => t, log: quiet });
  const social = createSocial(db, { now: () => t });
  const U = {};
  for (const [i, name] of ["Alpha", "Bravo", "Charlie", "Delta", "Echo"].entries()) {
    db.prepare(`INSERT INTO users(id,public_id,username,username_lc,discriminator,email,email_lc,email_verified_at,pw_hash,created_at)
      VALUES (?,?,?,?,'0001',?,?,1,'x',1)`).run(`u${i}`, `pid${i}`, name, name.toLowerCase(), `${name}@x.test`, `${name}@x.test`);
    U[name] = db.prepare("SELECT * FROM users WHERE id=?").get(`u${i}`);
  }
  return { db, stats, social, U, advance: (ms) => (t += ms), now: () => t };
}

test("moderation: tag and name rules, blocklist without obvious false positives", () => {
  assert.equal(checkTag("ab").tag, "AB");
  for (const bad of ["A", "TOOLONG", "A B", "ADMIN", "MOD", "N4ZI", "SEX"]) assert.equal(checkTag(bad).ok, false, bad);
  assert.equal(checkName("Wolf Pack").ok, true);
  for (const ok of ["Scunthorpe United", "Analytics Crew", "Essex Raiders", "Grass Classic"]) assert.equal(checkName(ok).ok, true, ok);
  for (const bad of ["xx", "Sh1t Lords", "OpenLinkd Official", "!!!!", "a".repeat(36)]) assert.equal(checkName(bad).ok, false, bad);
  assert.equal(blocked("f u c k"), "fuck");
});

test("friends: request by username, mutual auto-accept, accept, decline, remove", () => {
  const { social, U } = world();
  assert.deepEqual(social.sendRequest(U.Alpha, "bravo").body, { status: "requested" });
  assert.equal(social.sendRequest(U.Alpha, "Bravo.0001").status, 409); // already requested
  assert.equal(social.sendRequest(U.Alpha, "alpha").status, 400);
  assert.equal(social.sendRequest(U.Alpha, "nobody").status, 404);
  assert.equal(social.unread(U.Bravo.id).friendRequests, 1);
  assert.equal(social.requests(U.Bravo).incoming[0].username, "Alpha");
  assert.equal(social.requests(U.Alpha).outgoing[0].publicId, "pid1");
  assert.equal(social.acceptRequest(U.Bravo, "pid0").status, 204);
  assert.deepEqual(social.friendIds(U.Alpha.id), ["pid1"]);
  assert.deepEqual(social.friendIds(U.Bravo.id), ["pid0"]);
  assert.equal(social.sendRequest(U.Alpha, "pid1").status, 409); // already friends
  // Mutual request: the second one accepts.
  social.sendRequest(U.Charlie, "Alpha");
  assert.deepEqual(social.sendRequest(U.Alpha, "Charlie").body, { status: "accepted" });
  // Decline.
  social.sendRequest(U.Delta, "Alpha");
  assert.equal(social.deleteRequest(U.Alpha, "pid3").status, 204);
  assert.equal(social.requests(U.Alpha).incoming.length, 0);
  // Remove.
  assert.equal(social.removeFriend(U.Alpha, "pid2").status, 204);
  assert.equal(social.listFriends(U.Alpha, q()).total, 1);
  assert.equal(social.listFriends(U.Charlie, q()).total, 0);
});

test("presence and lobby invites: online window, friends only, expiry, dismiss", () => {
  const { social, U, advance } = world();
  social.sendRequest(U.Alpha, "Bravo"); social.acceptRequest(U.Bravo, "pid0");
  assert.equal(social.presenceOf(U.Alpha.id).status, "offline");
  social.heartbeat(U.Alpha, { status: "lobby", lobbyId: "AbCd1234" });
  assert.deepEqual(social.listFriends(U.Bravo, q()).results[0].presence, { status: "lobby", lobbyId: "AbCd1234" });
  social.heartbeat(U.Alpha, { status: "lobby", lobbyId: "bad id!" });
  assert.equal(social.presenceOf(U.Alpha.id).status, "online");
  advance(SOCIAL_RULES.onlineMs + 1);
  assert.equal(social.presenceOf(U.Alpha.id).status, "offline");
  assert.equal(social.invite(U.Alpha, { to: "Charlie", gameId: "AbCd1234" }).status, 403);
  assert.equal(social.invite(U.Alpha, { to: "Bravo", gameId: "x" }).status, 400);
  assert.equal(social.invite(U.Alpha, { to: "Bravo", gameId: "AbCd1234" }).body.status, "sent");
  assert.equal(social.invite(U.Alpha, { to: "Bravo", gameId: "AbCd1234" }).body.status, "already_sent");
  const hb = social.heartbeat(U.Bravo, { status: "online" });
  assert.equal(hb.invites.length, 1);
  assert.equal(hb.invites[0].from.username, "Alpha");
  assert.equal(hb.unread.lobbyInvites, 1);
  assert.equal(social.dismissInvite(U.Bravo, hb.invites[0].id).status, 204);
  assert.equal(social.pendingInvites(U.Bravo.id).length, 0);
  social.invite(U.Alpha, { to: "Bravo", gameId: "Zzzz9999" });
  advance(SOCIAL_RULES.inviteTtlMs + 1);
  assert.equal(social.pendingInvites(U.Bravo.id).length, 0);
});

test("clans: create, unique tag and name, roles, requests, invites, kick, ban, transfer, leave", () => {
  const { social, U } = world();
  const c = social.createClan(U.Alpha, { tag: "wolf", name: "Wolf Pack", description: "Hi", isOpen: false });
  assert.equal(c.status, 201);
  assert.equal(c.body.tag, "WOLF");
  assert.equal(social.createClan(U.Bravo, { tag: "WOLF", name: "Other" }).body.code, "tag_taken");
  assert.equal(social.createClan(U.Bravo, { tag: "OTH", name: "wolf pack" }).body.code, "name_taken");
  assert.equal(social.createClan(U.Alpha, { tag: "TWO", name: "Second" }).body.code, "already_in_clan");
  assert.equal(social.createClan(U.Bravo, { tag: "ADMIN", name: "Fine" }).body.code, "tag_not_allowed");
  assert.deepEqual(social.reservedTags(), ["WOLF"]);
  assert.equal(social.meClans(U.Alpha.id).clans[0].role, "leader");
  // Closed clan: join becomes a request; officers approve.
  assert.deepEqual(social.join(U.Bravo, "wolf").body, { status: "requested" });
  assert.equal(social.meClans(U.Bravo.id).clanRequests[0].tag, "WOLF");
  assert.equal(social.members(U.Alpha, "WOLF", q()).body.pendingRequests, 1);
  assert.equal(social.members(null, "WOLF", q()).body.pendingRequests, undefined);
  assert.equal(social.decideRequest(U.Alpha, "WOLF", { targetPublicId: "pid1" }, true).status, 204);
  // Invite by username skips the request.
  assert.equal(social.inviteToClan(U.Bravo, "WOLF", { username: "Charlie" }).status, 403); // members cannot invite
  assert.equal(social.memberAction(U.Alpha, "WOLF", "promote", { targetPublicId: "pid1" }).status, 204);
  assert.equal(social.inviteToClan(U.Bravo, "WOLF", { username: "charlie" }).status, 200);
  assert.equal(social.unread(U.Charlie.id).clanInvites, 1);
  assert.equal(social.myClanInvites(U.Charlie)[0].invitedBy, "Bravo");
  assert.deepEqual(social.answerClanInvite(U.Charlie, "WOLF", true).body, { status: "joined" });
  assert.equal(social.members(null, "WOLF", q()).body.total, 3);
  // Officers cannot kick officers; leader can. Members cannot kick.
  assert.equal(social.memberAction(U.Charlie, "WOLF", "kick", { targetPublicId: "pid1" }).status, 403);
  assert.equal(social.memberAction(U.Bravo, "WOLF", "kick", { targetPublicId: "pid0" }).status, 403);
  assert.equal(social.memberAction(U.Bravo, "WOLF", "kick", { targetPublicId: "pid2" }).status, 204);
  // Ban blocks rejoin and invites.
  social.inviteToClan(U.Alpha, "WOLF", { username: "Charlie" });
  assert.equal(social.memberAction(U.Bravo, "WOLF", "ban", { targetPublicId: "pid2", reason: "spam" }).status, 204);
  assert.equal(social.join(U.Charlie, "WOLF").body.code, "BANNED");
  assert.equal(social.bans(U.Alpha, "WOLF", q()).body.results[0].reason, "spam");
  assert.equal(social.memberAction(U.Alpha, "WOLF", "unban", { targetPublicId: "pid2" }).status, 204);
  // Leader must transfer before leaving.
  assert.equal(social.leave(U.Alpha, "WOLF").body.code, "transfer_first");
  assert.equal(social.memberAction(U.Bravo, "WOLF", "transfer", { targetPublicId: "pid0" }).status, 403);
  assert.equal(social.memberAction(U.Alpha, "WOLF", "transfer", { targetPublicId: "pid1" }).status, 204);
  assert.equal(social.meClans(U.Bravo.id).clans[0].role, "leader");
  assert.equal(social.meClans(U.Alpha.id).clans[0].role, "officer");
  assert.equal(social.leave(U.Alpha, "WOLF").status, 204);
  assert.equal(social.updateClan(U.Bravo, "WOLF", { name: "Wolf Pack Two", isOpen: true }).body.name, "Wolf Pack Two");
  assert.equal(social.updateClan(U.Bravo, "WOLF", { description: "fuck" }).status, 400);
  // Last member leaving ends the clan.
  assert.equal(social.leave(U.Bravo, "WOLF").status, 204);
  assert.equal(social.detail("WOLF").status, 404);
  assert.deepEqual(social.reservedTags(), []);
});

test("clan board: current-season Caps and verified (server-recorded) wins only", () => {
  const { social, stats, U, db } = world();
  social.createClan(U.Alpha, { tag: "AAA", name: "Team A" });
  social.join(U.Bravo, "AAA");
  social.createClan(U.Charlie, { tag: "CCC", name: "Team C" });
  const rec = (id, type, winnerUser, users) => stats.processRecord({ info: { gameID: id, start: Date.parse("2026-12-03T18:30:00Z"), duration: 900,
    config: { gameType: type, gameMode: "Free For All", gameMap: "Europe" },
    players: users.map((u, i) => ({ clientID: `c${i}`, username: u.username, ...(type === "Singleplayer" ? {} : { persistentID: u.id }) })),
    winner: ["player", `c${users.indexOf(winnerUser)}`] } }, { singleplayerUserId: type === "Singleplayer" ? users[0].id : null });
  rec("g1", "Public", U.Alpha, [U.Alpha, U.Charlie]);
  rec("g2", "Public", U.Bravo, [U.Bravo, U.Charlie]);
  rec("g3", "Singleplayer", U.Charlie, [U.Charlie]);
  const b = social.leaderboard();
  const a = b.clans.find((c) => c.tag === "AAA"), c = b.clans.find((x) => x.tag === "CCC");
  assert.equal(a.wins, 2);
  assert.equal(c.wins, 0); // the single-player win does not count
  const caps = (uid) => Number(db.prepare("SELECT COALESCE(SUM(caps),0) n FROM season_caps WHERE user_id=?").get(uid).n);
  assert.equal(a.seasonCaps, caps(U.Alpha.id) + caps(U.Bravo.id));
  assert.equal(b.clans[0].tag, a.seasonCaps >= c.seasonCaps ? "AAA" : "CCC");
  const games = social.clanGames("AAA", q()).body.results;
  assert.equal(games.length, 2);
  assert.equal(games.every((g) => g.result === "victory"), true);
});

test("http: friends and clans routes, rate limit, userMe and reserved tags", async () => {
  const catalog = loadCatalog(new URL("./cosmetics.fixture.json", import.meta.url));
  const mails = [];
  const cfg = loadConfig({ dbPath: ":memory:", publicBase: "http://shop.test/api-shop", audience: "openlinkd.test", siteOrigin: "http://site.test", cookieSecure: false });
  const app = await createApp(cfg, { db: openDb(":memory:"), catalog, log: quiet, mailer: { enabled: true, async send(to, subject, text) { mails.push({ to, text }); } } });
  const srv = app.server().listen(0);
  await new Promise((r) => srv.once("listening", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (method, path, body, jwt) => {
    const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
    const t = await r.text();
    return { status: r.status, body: t ? JSON.parse(t) : null };
  };
  const reg = async (name) => {
    await call("POST", "/auth/register", { email: `${name}@example.test`, username: name, password: "correct horse battery" });
    await call("GET", mails.at(-1).text.match(/(\/auth\/verify\?token=\S+)/)[1]);
    return (await call("POST", "/auth/password/login", { login: name.toLowerCase(), password: "correct horse battery" })).body.jwt;
  };
  try {
    const a = await reg("Ann_A"), b = await reg("Ben_B");
    assert.equal((await call("POST", "/friends/requests/ben_b", undefined, a)).body.status, "requested");
    const bMe = (await call("GET", "/users/@me", undefined, b)).body.player;
    const inc = (await call("GET", "/friends/requests", undefined, b)).body.incoming;
    assert.equal(inc[0].username, "Ann_A");
    assert.equal((await call("POST", `/friends/requests/${inc[0].publicId}/accept`, undefined, b)).status, 204);
    const aMe = (await call("GET", "/users/@me", undefined, a)).body.player;
    assert.deepEqual(aMe.friends, [bMe.publicId]);
    assert.equal((await call("GET", "/public/player/by-username/BEN_B")).body.publicId, bMe.publicId);
    // Clan create, PATCH body, reserved tags, profile clans.
    assert.equal((await call("POST", "/clans", { tag: "ann", name: "Ann Clan" }, a)).status, 201);
    assert.equal((await call("PATCH", "/clans/ANN", { description: "Hello" }, a)).body.description, "Hello");
    assert.deepEqual((await call("GET", "/reserved_clan_tags")).body, ["ANN"]);
    assert.equal((await call("GET", `/public/player/${aMe.publicId}`)).body.clans[0].tag, "ANN");
    assert.equal((await call("GET", "/public/clan/ANN/exists")).status, 200);
    assert.equal((await call("POST", "/clans/ANN/join", undefined, b)).body.status, "joined");
    assert.equal((await call("GET", "/users/@me", undefined, b)).body.player.clans[0].tag, "ANN");
    assert.equal((await call("GET", "/clans/ANN/members")).body.total, 2);
    assert.equal((await call("GET", "/public/clan_leaderboard")).body.clans[0].memberCount, 2);
    // Lobby invite reaches the friend's heartbeat.
    assert.equal((await call("POST", "/users/@me/lobby_invites", { to: bMe.publicId, gameId: "Abcd1234" }, a)).body.status, "sent");
    assert.equal((await call("POST", "/users/@me/presence", { status: "online" }, b)).body.invites[0].gameId, "Abcd1234");
    // Friend requests are rate limited (5 a minute).
    const codes = [];
    for (let i = 0; i < 6; i++) codes.push((await call("POST", `/friends/requests/nobody${i}`, undefined, a)).status);
    assert.equal(codes.at(-1), 429);
    assert.equal((await call("GET", "/friends")).status, 401);
  } finally { srv.close(); }
});
