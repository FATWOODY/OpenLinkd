// OPENLINKD clan treasury and clan wars (revision 1).
//
// Treasury: every clan has a Caps treasury. Any member donates Caps from
// their own balance (10 to 5,000 per donation, 20,000 per player per day).
// Only the leader spends it: on war stakes, or as grants to members who have
// been in the clan for 3+ days (10 to 5,000 each, 20,000 out per day). Every
// movement is in the clan's treasury log, which members can read. If the
// clan ends (disband, or the last member leaves) the balance goes to the
// leader who ended it.
//
// Clan wars: a leader or officer challenges another clan, optionally with a
// stake of up to 10,000 Caps from the treasury (held in escrow). The other
// clan's leader or officer accepts within 24 hours by matching the stake (or
// declines; either way an unanswered challenge is refunded). Both rosters
// are frozen when the war starts and it runs 24, 48 or 72 hours. Points come
// from PUBLIC games (60 s or longer, started during the war) where members of
// both rosters played: 1 point per enemy roster member you finished ahead of,
// +3 for winning that game. Each player's first 10 such games count. Results
// are final 1 hour after the war ends; the higher score takes both stakes
// into its treasury, a tie refunds both. Members of the winning roster who
// scored get the "War Victor" badge and title. A clan that ends mid-war
// forfeits. One pending or active war per clan, 2+ members per clan, and the
// same two clans can meet again 7 days after their last war ended. No Caps
// are created by a war: stakes only move between the two treasuries.
// Private, single-player and guest games never count.
import { randomUUID } from "node:crypto";

export const CLAN_RULES = Object.freeze({
  revision: 1,
  donate: { min: 10, max: 5000, perUserDay: 20000 },
  grant: { min: 10, max: 5000, outPerDay: 20000, memberMinDays: 3 },
  war: {
    stakeMax: 10000,
    hours: [24, 48, 72],
    challengeHours: 24,
    minMembers: 2,
    rematchDays: 7,
    perAhead: 1,
    winBonus: 3,
    gamesPerPlayer: 10,
    minGameSeconds: 60,
    finalHours: 1,
  },
  achievement: "clan_war_victor",
});
const DAY = 86_400_000;
const HOUR = 3_600_000;
const iso = (ms) =>
  ms === null || ms === undefined ? null : new Date(ms).toISOString();
const R_ = (status, body) => ({ status, body });
const rankKey = (r) =>
  r.result === "victory"
    ? 0
    : r.placement === null || r.placement === undefined
      ? 1
      : 1 + Number(r.placement);
const ROLE_RANK = { leader: 3, officer: 2, member: 1 };

export const CLANWARS_SCHEMA = `
CREATE TABLE IF NOT EXISTS clan_treasury (
  clan_id INTEGER PRIMARY KEY REFERENCES clans(id) ON DELETE CASCADE,
  balance INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS clan_treasury_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, clan_id INTEGER NOT NULL, user_id TEXT, delta INTEGER NOT NULL,
  kind TEXT NOT NULL, note TEXT, ref TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS clan_treasury_log_clan ON clan_treasury_log(clan_id, created_at);
CREATE TABLE IF NOT EXISTS clan_wars (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  a_clan INTEGER NOT NULL, b_clan INTEGER NOT NULL, a_tag TEXT NOT NULL, b_tag TEXT NOT NULL, a_name TEXT NOT NULL, b_name TEXT NOT NULL,
  stake INTEGER NOT NULL, hours INTEGER NOT NULL,
  status TEXT NOT NULL, -- pending | active | declined | cancelled | expired | done
  created_by TEXT, created_at INTEGER NOT NULL, starts_at INTEGER, ends_at INTEGER,
  a_score INTEGER, b_score INTEGER, winner_clan INTEGER, forfeit INTEGER NOT NULL DEFAULT 0, closed_at INTEGER
);
CREATE INDEX IF NOT EXISTS clan_wars_a ON clan_wars(a_clan, status);
CREATE INDEX IF NOT EXISTS clan_wars_b ON clan_wars(b_clan, status);
CREATE TABLE IF NOT EXISTS clan_war_roster (
  war_id INTEGER NOT NULL, clan_id INTEGER NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (war_id, user_id)
);
`;

export function createClanWars(
  db,
  { now = () => Date.now(), applyLedger, achievements, social },
) {
  db.exec(CLANWARS_SCHEMA);
  const C = CLAN_RULES;
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const all = (sql, ...a) => db.prepare(sql).all(...a);
  const run = (sql, ...a) => db.prepare(sql).run(...a);
  const begin = (fn) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const r = fn();
      db.exec("COMMIT");
      return r;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  };
  const clanById = (id) => one("SELECT * FROM clans WHERE id=?", id);
  const roleIn = (clanId, userId) =>
    one(
      "SELECT role FROM clan_members WHERE clan_id=? AND user_id=?",
      clanId,
      userId,
    )?.role ?? null;
  const memberCount = (clanId) =>
    Number(
      one("SELECT COUNT(*) n FROM clan_members WHERE clan_id=?", clanId).n,
    );
  const balance = (clanId) =>
    Number(
      one("SELECT balance FROM clan_treasury WHERE clan_id=?", clanId)
        ?.balance ?? 0,
    );
  const amountOf = (v) =>
    Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null;
  const dayStart = () => now() - DAY; // rolling 24 h

  /** Move Caps in or out of a treasury once per ref. Throws insufficient_balance. Call inside a transaction. */
  function move(clanId, delta, kind, userId, note, ref) {
    if (one("SELECT 1 FROM clan_treasury_log WHERE ref=?", ref)) return false;
    if (delta < 0 && balance(clanId) + delta < 0) {
      const e = new Error("Insufficient treasury");
      e.code = "insufficient_treasury";
      throw e;
    }
    run(
      `INSERT INTO clan_treasury(clan_id,balance,updated_at) VALUES (?,?,?)
      ON CONFLICT(clan_id) DO UPDATE SET balance=balance+excluded.balance, updated_at=excluded.updated_at`,
      clanId,
      delta,
      now(),
    );
    run(
      "INSERT INTO clan_treasury_log(clan_id,user_id,delta,kind,note,ref,created_at) VALUES (?,?,?,?,?,?,?)",
      clanId,
      userId ?? null,
      delta,
      kind,
      note ?? null,
      ref,
      now(),
    );
    return true;
  }
  const fail = (e) => {
    if (e?.code === "insufficient_balance")
      return R_(409, {
        error: "insufficient_balance",
        message: "You don't have enough Caps.",
      });
    if (e?.code === "insufficient_treasury")
      return R_(409, {
        error: "insufficient_treasury",
        message: "The treasury doesn't have enough Caps.",
      });
    throw e;
  };

  // ---- treasury
  function donate(user, tag, body) {
    const c = social.clanByTag(tag);
    if (!c) return R_(404, { error: "not_found" });
    if (!roleIn(c.id, user.id))
      return R_(403, {
        error: "forbidden",
        message: "Only members can donate.",
      });
    const amt = amountOf(body?.amount);
    if (!amt || amt < C.donate.min || amt > C.donate.max)
      return R_(400, {
        error: "bad_amount",
        message: `Donate ${C.donate.min} to ${C.donate.max} Caps.`,
      });
    try {
      return begin(() => {
        const today = -Number(
          one(
            "SELECT COALESCE(SUM(delta),0) s FROM ledger WHERE user_id=? AND ref LIKE 'clan:donate:%' AND created_at>=?",
            user.id,
            dayStart(),
          ).s,
        );
        if (today + amt > C.donate.perUserDay)
          return R_(409, {
            error: "daily_limit",
            message: `Up to ${C.donate.perUserDay} Caps per day.`,
          });
        const ref = `clan:donate:${c.id}:${user.id}:${randomUUID()}`;
        applyLedger(db, user.id, "soft", -amt, `clan donation ${c.tag}`, ref);
        move(c.id, amt, "donate", user.id, null, ref);
        return R_(200, treasury(user, tag).body);
      });
    } catch (e) {
      return fail(e);
    }
  }
  function grant(user, tag, body) {
    const c = social.clanByTag(tag);
    if (!c) return R_(404, { error: "not_found" });
    if (roleIn(c.id, user.id) !== "leader")
      return R_(403, {
        error: "forbidden",
        message: "Only the leader can grant Caps.",
      });
    const target = social.findUser(body?.targetPublicId ?? body?.username);
    const m = target
      ? one(
          "SELECT joined_at FROM clan_members WHERE clan_id=? AND user_id=?",
          c.id,
          target.id,
        )
      : null;
    if (!m)
      return R_(404, {
        error: "not_member",
        message: "That player is not in this clan.",
      });
    if (now() - Number(m.joined_at) < C.grant.memberMinDays * DAY)
      return R_(409, {
        error: "too_new",
        message: `Members need ${C.grant.memberMinDays} days in the clan first.`,
      });
    const amt = amountOf(body?.amount);
    if (!amt || amt < C.grant.min || amt > C.grant.max)
      return R_(400, {
        error: "bad_amount",
        message: `Grant ${C.grant.min} to ${C.grant.max} Caps.`,
      });
    try {
      return begin(() => {
        const out = -Number(
          one(
            "SELECT COALESCE(SUM(delta),0) s FROM clan_treasury_log WHERE clan_id=? AND kind='grant' AND created_at>=?",
            c.id,
            dayStart(),
          ).s,
        );
        if (out + amt > C.grant.outPerDay)
          return R_(409, {
            error: "daily_limit",
            message: `Up to ${C.grant.outPerDay} Caps of grants per day.`,
          });
        const ref = `clan:grant:${c.id}:${target.id}:${randomUUID()}`;
        move(c.id, -amt, "grant", target.id, `to ${target.username}`, ref);
        applyLedger(db, target.id, "soft", amt, `clan grant ${c.tag}`, ref);
        return R_(200, treasury(user, tag).body);
      });
    } catch (e) {
      return fail(e);
    }
  }
  function treasury(viewer, tag) {
    const c = social.clanByTag(tag);
    if (!c) return R_(404, { error: "not_found" });
    const role = viewer ? roleIn(c.id, viewer.id) : null;
    const body = {
      tag: c.tag,
      balance: balance(c.id),
      rules: { donate: C.donate, grant: C.grant },
      role,
    };
    if (role) {
      body.log = all(
        `SELECT l.delta, l.kind, l.note, l.created_at, u.username FROM clan_treasury_log l LEFT JOIN users u ON u.id=l.user_id
        WHERE l.clan_id=? ORDER BY l.id DESC LIMIT 30`,
        c.id,
      ).map((r) => ({
        delta: Number(r.delta),
        kind: r.kind,
        note: r.note,
        username: r.username ?? null,
        at: iso(r.created_at),
      }));
    }
    return R_(200, body);
  }

  // ---- wars
  const openWar = (clanId) =>
    one(
      "SELECT * FROM clan_wars WHERE (a_clan=? OR b_clan=?) AND status IN ('pending','active') ORDER BY id DESC LIMIT 1",
      clanId,
      clanId,
    );
  function challenge(user, tag, body) {
    const a = social.clanByTag(tag);
    if (!a) return R_(404, { error: "not_found" });
    if ((ROLE_RANK[roleIn(a.id, user.id)] ?? 0) < 2)
      return R_(403, {
        error: "forbidden",
        message: "Only the leader or an officer can declare war.",
      });
    const b = social.clanByTag(body?.opponentTag);
    if (!b)
      return R_(404, {
        error: "no_opponent",
        message: "No clan with that tag.",
      });
    if (a.id === b.id)
      return R_(400, { error: "self", message: "Pick another clan." });
    const stake =
      body?.stake === undefined || body?.stake === null || body?.stake === ""
        ? 0
        : Number(body.stake);
    if (!Number.isInteger(stake) || stake < 0 || stake > C.war.stakeMax)
      return R_(400, {
        error: "bad_stake",
        message: `Stake 0 to ${C.war.stakeMax} Caps.`,
      });
    const hours = body?.hours === undefined ? 48 : Number(body.hours);
    if (!C.war.hours.includes(hours))
      return R_(400, {
        error: "bad_hours",
        message: "Wars last 24, 48 or 72 hours.",
      });
    if (
      memberCount(a.id) < C.war.minMembers ||
      memberCount(b.id) < C.war.minMembers
    )
      return R_(409, {
        error: "too_small",
        message: `Both clans need ${C.war.minMembers}+ members.`,
      });
    try {
      return begin(() => {
        if (openWar(a.id))
          return R_(409, {
            error: "busy",
            message: "Your clan already has a war or challenge open.",
          });
        if (openWar(b.id))
          return R_(409, {
            error: "opponent_busy",
            message: "That clan already has a war or challenge open.",
          });
        const last = one(
          `SELECT MAX(COALESCE(ends_at, closed_at)) t FROM clan_wars WHERE status IN ('active','done')
          AND ((a_clan=? AND b_clan=?) OR (a_clan=? AND b_clan=?))`,
          a.id,
          b.id,
          b.id,
          a.id,
        )?.t;
        if (last && now() < Number(last) + C.war.rematchDays * DAY)
          return R_(409, {
            error: "rematch_wait",
            message: `Same clans can meet again ${C.war.rematchDays} days after their last war.`,
          });
        const r = run(
          `INSERT INTO clan_wars(a_clan,b_clan,a_tag,b_tag,a_name,b_name,stake,hours,status,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,'pending',?,?)`,
          a.id,
          b.id,
          a.tag,
          b.tag,
          a.name,
          b.name,
          stake,
          hours,
          user.id,
          now(),
        );
        const id = Number(r.lastInsertRowid);
        if (stake > 0)
          move(
            a.id,
            -stake,
            "war_stake",
            user.id,
            `war vs ${b.tag}`,
            `war:${id}:stake:a`,
          );
        return R_(201, warView(one("SELECT * FROM clan_wars WHERE id=?", id)));
      });
    } catch (e) {
      return fail(e);
    }
  }
  function refundA(w, why) {
    if (w.stake > 0)
      move(
        w.a_clan,
        w.stake,
        "war_refund",
        null,
        `${why} vs ${w.b_tag}`,
        `war:${w.id}:refund:a`,
      );
  }
  function answer(user, tag, warId, action) {
    const c = social.clanByTag(tag);
    if (!c) return R_(404, { error: "not_found" });
    const w = one("SELECT * FROM clan_wars WHERE id=?", Number(warId));
    if (
      !w ||
      w.status !== "pending" ||
      (w.a_clan !== c.id && w.b_clan !== c.id)
    )
      return R_(404, { error: "not_found" });
    if ((ROLE_RANK[roleIn(c.id, user.id)] ?? 0) < 2)
      return R_(403, { error: "forbidden" });
    if (now() >= Number(w.created_at) + C.war.challengeHours * HOUR) {
      expire();
      return R_(409, { error: "expired" });
    }
    if (action === "cancel") {
      if (w.a_clan !== c.id) return R_(403, { error: "forbidden" });
      begin(() => {
        run(
          "UPDATE clan_wars SET status='cancelled', closed_at=? WHERE id=?",
          now(),
          w.id,
        );
        refundA(w, "cancelled");
      });
      return R_(200, warView(one("SELECT * FROM clan_wars WHERE id=?", w.id)));
    }
    if (w.b_clan !== c.id) return R_(403, { error: "forbidden" });
    if (action === "decline") {
      begin(() => {
        run(
          "UPDATE clan_wars SET status='declined', closed_at=? WHERE id=?",
          now(),
          w.id,
        );
        refundA(w, "declined");
      });
      return R_(200, warView(one("SELECT * FROM clan_wars WHERE id=?", w.id)));
    }
    if (
      memberCount(w.a_clan) < C.war.minMembers ||
      memberCount(w.b_clan) < C.war.minMembers
    )
      return R_(409, {
        error: "too_small",
        message: `Both clans need ${C.war.minMembers}+ members.`,
      });
    try {
      return begin(() => {
        if (w.stake > 0)
          move(
            w.b_clan,
            -w.stake,
            "war_stake",
            user.id,
            `war vs ${w.a_tag}`,
            `war:${w.id}:stake:b`,
          );
        const t = now();
        run(
          "UPDATE clan_wars SET status='active', starts_at=?, ends_at=? WHERE id=?",
          t,
          t + w.hours * HOUR,
          w.id,
        );
        for (const side of [w.a_clan, w.b_clan]) {
          run(
            "INSERT OR IGNORE INTO clan_war_roster(war_id,clan_id,user_id) SELECT ?, clan_id, user_id FROM clan_members WHERE clan_id=?",
            w.id,
            side,
          );
        }
        return R_(
          200,
          warView(one("SELECT * FROM clan_wars WHERE id=?", w.id)),
        );
      });
    } catch (e) {
      return fail(e);
    }
  }

  /** Live score of an active or finished war from verified public games. */
  function score(w) {
    const out = { a: 0, b: 0, players: new Map() };
    if (!w.starts_at) return out;
    const roster = new Map(
      all(
        "SELECT user_id, clan_id FROM clan_war_roster WHERE war_id=?",
        w.id,
      ).map((r) => [r.user_id, r.clan_id]),
    );
    if (!roster.size) return out;
    const rows = all(
      `SELECT gp.game_id, gp.user_id, gp.username, gp.result, gp.placement, gp.start FROM game_players gp
      JOIN clan_war_roster r ON r.user_id=gp.user_id AND r.war_id=?
      WHERE gp.game_type='Public' AND gp.duration >= ? AND gp.start >= ? AND gp.start < ? ORDER BY gp.start ASC, gp.game_id ASC`,
      w.id,
      C.war.minGameSeconds,
      w.starts_at,
      w.ends_at,
    );
    const games = new Map();
    for (const r of rows) {
      if (!games.has(r.game_id)) games.set(r.game_id, []);
      games.get(r.game_id).push(r);
    }
    const counted = new Map();
    for (const list of games.values()) {
      for (const p of list) {
        const side = roster.get(p.user_id);
        const foes = list.filter((o) => roster.get(o.user_id) !== side);
        if (!foes.length) continue;
        const n = counted.get(p.user_id) ?? 0;
        if (n >= C.war.gamesPerPlayer) continue;
        counted.set(p.user_id, n + 1);
        const pts =
          C.war.perAhead * foes.filter((o) => rankKey(o) > rankKey(p)).length +
          (p.result === "victory" ? C.war.winBonus : 0);
        if (side === w.a_clan) out.a += pts;
        else out.b += pts;
        const cur = out.players.get(p.user_id) ?? {
          userId: p.user_id,
          username: p.username,
          side: side === w.a_clan ? "a" : "b",
          points: 0,
          games: 0,
        };
        cur.points += pts;
        cur.games += 1;
        out.players.set(p.user_id, cur);
      }
    }
    return out;
  }
  function finish(w, winner, s, forfeit) {
    run(
      "UPDATE clan_wars SET status='done', a_score=?, b_score=?, winner_clan=?, forfeit=?, closed_at=? WHERE id=?",
      s.a,
      s.b,
      winner,
      forfeit ? 1 : 0,
      now(),
      w.id,
    );
    if (w.stake > 0) {
      if (winner && clanById(winner))
        move(
          winner,
          w.stake * 2,
          "war_pot",
          null,
          `won vs ${winner === w.a_clan ? w.b_tag : w.a_tag}`,
          `war:${w.id}:pot`,
        );
      else if (!winner) {
        if (clanById(w.a_clan))
          move(
            w.a_clan,
            w.stake,
            "war_refund",
            null,
            `draw vs ${w.b_tag}`,
            `war:${w.id}:refund:a`,
          );
        if (clanById(w.b_clan))
          move(
            w.b_clan,
            w.stake,
            "war_refund",
            null,
            `draw vs ${w.a_tag}`,
            `war:${w.id}:refund:b`,
          );
      }
    }
    if (winner && !forfeit) {
      const side = winner === w.a_clan ? "a" : "b";
      for (const p of s.players.values())
        if (p.side === side && p.points > 0)
          achievements.award(p.userId, C.achievement, null, now());
    }
  }
  /** Refund stale challenges and settle finished wars. Idempotent. Returns ids touched. */
  function expire() {
    const t = now();
    const done = [];
    for (const w of all(
      "SELECT * FROM clan_wars WHERE status='pending' AND created_at<=?",
      t - C.war.challengeHours * HOUR,
    )) {
      begin(() => {
        run(
          "UPDATE clan_wars SET status='expired', closed_at=? WHERE id=? AND status='pending'",
          t,
          w.id,
        );
        if (clanById(w.a_clan)) refundA(w, "expired");
      });
      done.push(w.id);
    }
    for (const w of all(
      "SELECT * FROM clan_wars WHERE status='active' AND ends_at<=?",
      t - C.war.finalHours * HOUR,
    )) {
      const s = score(w);
      begin(() =>
        finish(w, s.a > s.b ? w.a_clan : s.b > s.a ? w.b_clan : null, s, false),
      );
      done.push(w.id);
    }
    return done;
  }
  /** social.js hook, inside its transaction: a clan is ending. Forfeit wars, pay the treasury to `user`. */
  function onClanEnd(clan, user) {
    for (const w of all(
      "SELECT * FROM clan_wars WHERE (a_clan=? OR b_clan=?) AND status IN ('pending','active')",
      clan.id,
      clan.id,
    )) {
      if (w.status === "pending") {
        run(
          "UPDATE clan_wars SET status='cancelled', closed_at=? WHERE id=?",
          now(),
          w.id,
        );
        if (w.a_clan !== clan.id) refundA(w, "cancelled");
        else if (w.stake > 0)
          move(
            w.a_clan,
            w.stake,
            "war_refund",
            null,
            `cancelled vs ${w.b_tag}`,
            `war:${w.id}:refund:a`,
          );
      } else {
        finish(w, w.a_clan === clan.id ? w.b_clan : w.a_clan, score(w), true);
      }
    }
    const bal = balance(clan.id);
    if (bal > 0) {
      const ref = `clan:dissolve:${clan.id}:${randomUUID()}`;
      move(clan.id, -bal, "dissolve", user.id, "clan ended", ref);
      applyLedger(
        db,
        user.id,
        "soft",
        bal,
        `clan ${clan.tag} ended (treasury)`,
        ref,
      );
    }
  }

  function warView(w, { detail = false } = {}) {
    const s = w.status === "active" ? score(w) : null;
    const t = now();
    const v = {
      id: w.id,
      status: w.status,
      stake: w.stake,
      hours: w.hours,
      a: { tag: w.a_tag, name: w.a_name, score: s ? s.a : (w.a_score ?? null) },
      b: { tag: w.b_tag, name: w.b_name, score: s ? s.b : (w.b_score ?? null) },
      createdAt: iso(w.created_at),
      startsAt: iso(w.starts_at),
      endsAt: iso(w.ends_at),
      answerBy:
        w.status === "pending"
          ? iso(Number(w.created_at) + C.war.challengeHours * HOUR)
          : null,
      finalAt: w.ends_at
        ? iso(Number(w.ends_at) + C.war.finalHours * HOUR)
        : null,
      phase:
        w.status === "active"
          ? t < w.ends_at
            ? "live"
            : "finishing"
          : w.status,
      winner: w.winner_clan
        ? w.winner_clan === w.a_clan
          ? w.a_tag
          : w.b_tag
        : null,
      forfeit: Boolean(w.forfeit),
    };
    if (detail) {
      const sc = s ?? (w.starts_at ? score(w) : null);
      v.top = sc
        ? [...sc.players.values()]
            .sort((x, y) => y.points - x.points)
            .slice(0, 10)
            .map((p) => ({
              username: p.username,
              clan: p.side === "a" ? w.a_tag : w.b_tag,
              points: p.points,
              games: p.games,
            }))
        : [];
    }
    return v;
  }
  function wars(viewer, tag) {
    const c = social.clanByTag(tag);
    if (!c) return R_(404, { error: "not_found" });
    expire();
    const open = openWar(c.id);
    const past = all(
      "SELECT * FROM clan_wars WHERE (a_clan=? OR b_clan=?) AND status='done' ORDER BY closed_at DESC LIMIT 10",
      c.id,
      c.id,
    );
    const role = viewer ? roleIn(c.id, viewer.id) : null;
    return R_(200, {
      revision: C.revision,
      tag: c.tag,
      role,
      rules: C.war,
      current: open
        ? {
            ...warView(open, { detail: true }),
            side: open.a_clan === c.id ? "a" : "b",
          }
        : null,
      record: { wins: past.filter((w) => w.winner_clan === c.id).length },
      history: past.map((w) => warView(w)),
    });
  }
  function board() {
    expire();
    const active = all(
      "SELECT * FROM clan_wars WHERE status='active' ORDER BY starts_at DESC LIMIT 20",
    ).map((w) => warView(w));
    const recent = all(
      "SELECT * FROM clan_wars WHERE status='done' ORDER BY closed_at DESC LIMIT 10",
    ).map((w) => warView(w));
    return { revision: C.revision, rules: C.war, active, recent };
  }
  social.setClanEndHook?.(onClanEnd);
  return {
    donate,
    grant,
    treasury,
    challenge,
    answer,
    score,
    expire,
    wars,
    board,
    onClanEnd,
    balance,
    rules: C,
  };
}
