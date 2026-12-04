// OPENLINKD phase 3: clan treasury and clan wars (clanwars.js).
import assert from "node:assert/strict";
import { test } from "node:test";
import { createClanWars, CLAN_RULES } from "../src/clanwars.js";
import { openDb, applyLedger } from "../src/db.js";
import { createSocial } from "../src/social.js";
import { createStats } from "../src/stats.js";

const quiet = { info() {}, warn() {}, error() {} };
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function world() {
  const db = openDb(":memory:");
  let t = Date.parse("2026-12-01T18:00:00Z");
  const now = () => t;
  const social = createSocial(db, { now });
  const stats = createStats(db, { now, log: quiet });
  const wars = createClanWars(db, {
    now,
    applyLedger,
    achievements: stats.achievements,
    social,
  });
  const u = {};
  for (const [i, name] of [
    "Alpha",
    "Bravo",
    "Charlie",
    "Delta",
    "Echo",
  ].entries()) {
    const id = `u${i + 1}`;
    db.prepare(`INSERT INTO users(id,public_id,username,username_lc,discriminator,email,email_lc,email_verified_at,pw_hash,created_at,soft)
      VALUES (?,?,?,?,'0001',?,?,1,'x',1,10000)`).run(
      id,
      `p${id}`,
      name,
      name.toLowerCase(),
      `${id}@x.test`,
      `${id}@x.test`,
    );
    u[name] = db.prepare("SELECT * FROM users WHERE id=?").get(id);
  }
  let n = 0;
  const game = ({ order, type = "Public", start = t, dur = 900 }) => {
    const id = `g${String(++n).padStart(4, "0")}`;
    const players = order.map((p, i) => ({
      clientID: `c_${p}`,
      username: p,
      persistentID: p,
      stats: { ...(i > 0 ? { deathPosition: i + 1 } : {}) },
    }));
    stats.processRecord({
      info: {
        gameID: id,
        start,
        duration: dur,
        config: { gameType: type, gameMode: "Free For All", gameMap: "Europe" },
        players,
        winner: ["player", `c_${order[0]}`],
      },
    });
  };
  const soft = (id) =>
    db.prepare("SELECT soft FROM users WHERE id=?").get(id).soft;
  return { db, social, stats, wars, u, game, soft, at: (ms) => (t = ms), now };
}
function twoClans(w) {
  const { Alpha: A, Bravo: B, Charlie: C, Delta: D } = w.u;
  assert.equal(
    w.social.createClan(A, { tag: "AAA", name: "Alpha Clan" }).status,
    201,
  );
  assert.equal(w.social.join(B, "AAA").status, 200);
  assert.equal(
    w.social.createClan(C, { tag: "CCC", name: "Charlie Clan" }).status,
    201,
  );
  assert.equal(w.social.join(D, "CCC").status, 200);
}

test("treasury: members donate within limits, only the leader grants to members of 3+ days", () => {
  const w = world();
  twoClans(w);
  const { Alpha: A, Bravo: B, Charlie: C, Echo: E } = w.u;
  assert.equal(w.wars.donate(E, "AAA", { amount: 100 }).status, 403);
  assert.equal(w.wars.donate(B, "AAA", { amount: 5 }).body.error, "bad_amount");
  assert.equal(
    w.wars.donate(B, "AAA", { amount: 5001 }).body.error,
    "bad_amount",
  );
  assert.equal(w.wars.donate(B, "AAA", { amount: 4000 }).status, 200);
  assert.equal(w.soft("u2"), 6000);
  assert.equal(w.wars.donate(B, "AAA", { amount: 5000 }).status, 200);
  assert.equal(
    w.wars.donate(B, "AAA", { amount: 2000 }).body.error,
    "insufficient_balance",
  );
  assert.equal(w.soft("u2"), 1000);
  assert.equal(w.wars.balance(w.social.clanByTag("AAA").id), 9000);
  assert.equal(
    w.wars.grant(B, "AAA", { targetPublicId: "pu2", amount: 100 }).status,
    403,
  );
  assert.equal(
    w.wars.grant(A, "AAA", { targetPublicId: "pu3", amount: 100 }).body.error,
    "not_member",
  );
  assert.equal(
    w.wars.grant(A, "AAA", { targetPublicId: "pu2", amount: 100 }).body.error,
    "too_new",
  );
  w.at(w.now() + 3 * DAY);
  assert.equal(
    w.wars.grant(A, "AAA", { targetPublicId: "pu2", amount: 500 }).status,
    200,
  );
  assert.equal(w.soft("u2"), 1500);
  const tr = w.wars.treasury(A, "AAA").body;
  assert.equal(tr.balance, 8500);
  assert.deepEqual(
    tr.log.map((l) => [l.kind, l.delta]),
    [
      ["grant", -500],
      ["donate", 5000],
      ["donate", 4000],
    ],
  );
  assert.equal(w.wars.treasury(C, "AAA").body.log, undefined); // outsiders see the balance only
  // Ending the clan pays the balance to the leader who ended it.
  assert.equal(
    w.social.memberAction(A, "AAA", "kick", { targetPublicId: "pu2" }).status,
    204,
  );
  const before = w.soft("u1");
  assert.equal(w.social.disband(A, "AAA").status, 204);
  assert.equal(w.soft("u1"), before + 8500);
});

test("war: challenge escrow, accept matches, public games with both rosters score, winner takes both stakes once", () => {
  const w = world();
  twoClans(w);
  const { Alpha: A, Bravo: B, Charlie: C, Echo: E } = w.u;
  w.wars.donate(A, "AAA", { amount: 3000 });
  w.wars.donate(C, "CCC", { amount: 3000 });
  assert.equal(
    w.wars.challenge(B, "AAA", { opponentTag: "CCC", stake: 1000 }).status,
    403,
  ); // member, not staff
  assert.equal(
    w.wars.challenge(A, "AAA", { opponentTag: "AAA" }).body.error,
    "self",
  );
  assert.equal(
    w.wars.challenge(A, "AAA", { opponentTag: "CCC", stake: 20000 }).body.error,
    "bad_stake",
  );
  assert.equal(
    w.wars.challenge(A, "AAA", { opponentTag: "CCC", stake: 5000 }).body.error,
    "insufficient_treasury",
  );
  const ch = w.wars.challenge(A, "AAA", {
    opponentTag: "CCC",
    stake: 2000,
    hours: 24,
  });
  assert.equal(ch.status, 201);
  assert.equal(
    w.wars.challenge(A, "AAA", { opponentTag: "CCC" }).body.error,
    "busy",
  );
  assert.equal(w.wars.balance(1), 1000);
  assert.equal(w.wars.answer(A, "AAA", ch.body.id, "accept").status, 403); // challenger can't accept
  assert.equal(w.wars.answer(C, "CCC", ch.body.id, "accept").status, 200);
  assert.equal(w.wars.balance(2), 1000);
  const start = w.now();
  // E joins CCC after the start: not on the roster, so does not score.
  assert.equal(w.social.join(E, "CCC").status, 200);
  w.at(start + HOUR);
  w.game({ order: ["u1", "u3", "u2", "u4"] }); // A wins: 2 ahead + 3 = 5; C: 1 (ahead of B); B: 1 (ahead of D); D: 0
  w.game({ order: ["u3", "u1"], type: "Private" }); // private: ignored
  w.game({ order: ["u5", "u1"] }); // E not on roster, A alone: ignored
  w.game({ order: ["u4", "u2"], dur: 30 }); // too short
  w.game({ order: ["u4", "u2"], start: start - HOUR }); // before the war
  const s = w.wars.score(
    w.db.prepare("SELECT * FROM clan_wars WHERE id=?").get(ch.body.id),
  );
  assert.deepEqual([s.a, s.b], [6, 1]);
  const view = w.wars.wars(null, "CCC").body;
  assert.equal(view.current.side, "b");
  assert.equal(view.current.a.score, 6);
  // Final 1 h after the end; winner treasury gets both stakes once; scorers get War Victor.
  w.at(start + 24 * HOUR + 30 * 60_000);
  assert.deepEqual(w.wars.expire(), []);
  w.at(start + 25 * HOUR);
  assert.deepEqual(w.wars.expire(), [ch.body.id]);
  assert.deepEqual(w.wars.expire(), []);
  assert.equal(w.wars.balance(1), 5000);
  assert.equal(w.wars.balance(2), 1000);
  const ach = (id) =>
    w.db
      .prepare("SELECT 1 FROM achievements WHERE user_id=? AND achievement=?")
      .get(id, CLAN_RULES.achievement);
  assert.ok(ach("u1") && ach("u2"));
  assert.ok(!ach("u3") && !ach("u4"));
  // Rematch waits 7 days.
  assert.equal(
    w.wars.challenge(C, "CCC", { opponentTag: "AAA" }).body.error,
    "rematch_wait",
  );
  assert.equal(w.wars.board().recent[0].winner, "AAA");
});

test("war: decline and expiry refund, ties refund both, disbanding mid-war forfeits", () => {
  const w = world();
  twoClans(w);
  const { Alpha: A, Charlie: C } = w.u;
  w.wars.donate(A, "AAA", { amount: 3000 });
  w.wars.donate(C, "CCC", { amount: 3000 });
  let ch = w.wars.challenge(A, "AAA", { opponentTag: "CCC", stake: 1000 });
  assert.equal(
    w.wars.answer(C, "CCC", ch.body.id, "decline").body.status,
    "declined",
  );
  assert.equal(w.wars.balance(1), 3000);
  ch = w.wars.challenge(A, "AAA", { opponentTag: "CCC", stake: 1000 });
  w.at(w.now() + 25 * HOUR);
  assert.deepEqual(w.wars.expire(), [ch.body.id]);
  assert.equal(w.wars.balance(1), 3000);
  // Tie (no games): both refunded.
  ch = w.wars.challenge(A, "AAA", {
    opponentTag: "CCC",
    stake: 1000,
    hours: 24,
  });
  w.wars.answer(C, "CCC", ch.body.id, "accept");
  w.at(w.now() + 26 * HOUR);
  w.wars.expire();
  assert.deepEqual([w.wars.balance(1), w.wars.balance(2)], [3000, 3000]);
  // Forfeit: AAA disbands mid-war, CCC gets the pot, A gets AAA's remaining treasury.
  w.at(w.now() + 8 * DAY);
  ch = w.wars.challenge(C, "CCC", { opponentTag: "AAA", stake: 1500 });
  assert.equal(w.wars.answer(A, "AAA", ch.body.id, "accept").status, 200);
  w.social.memberAction(A, "AAA", "kick", { targetPublicId: "pu2" });
  const before = w.soft("u1");
  assert.equal(w.social.disband(A, "AAA").status, 204);
  assert.equal(w.soft("u1"), before + 1500);
  assert.equal(w.wars.balance(2), 4500);
  const row = w.db
    .prepare("SELECT status, forfeit, winner_clan FROM clan_wars WHERE id=?")
    .get(ch.body.id);
  assert.deepEqual({ ...row }, { status: "done", forfeit: 1, winner_clan: 2 });
});
