// OPENLINKD phase 2: Saturday Showdown tournament (tournaments.js) and
// bounties (bounties.js), both driven only by verified game results.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "../src/db.js";
import { createStats } from "../src/stats.js";
import { createSocial } from "../src/social.js";
import { BOUNTY_RULES } from "../src/bounties.js";
import { prizePool, tournamentAt, TOURNAMENT_RULES } from "../src/tournaments.js";
import { itemInfo } from "../src/mastery.js";

const quiet = { info() {}, warn() {}, error() {} };
const SAT = Date.parse("2026-12-06T02:00:00Z"); // Sat Dec 5, 8:00 PM CT
const HOUR = 3_600_000;

function world(startMs = Date.parse("2026-12-05T18:00:00Z")) {
  const db = openDb(":memory:");
  let t = startMs;
  createSocial(db, { now: () => t });
  const stats = createStats(db, { now: () => t, log: quiet });
  const users = {};
  for (const [i, name] of ["Alpha", "Bravo", "Charlie", "Delta", "Echo"].entries()) {
    const id = `u${i + 1}`;
    db.prepare(`INSERT INTO users(id,public_id,username,username_lc,discriminator,email,email_lc,email_verified_at,pw_hash,created_at,soft)
      VALUES (?,?,?,?,'0001',?,?,1,'x',1,10000)`).run(id, `p${id}`, name, name.toLowerCase(), `${id}@x.test`, `${id}@x.test`);
    users[name] = db.prepare("SELECT * FROM users WHERE id=?").get(id);
  }
  let n = 0;
  /** order: user ids best first; first wins. killedBy: {victimId: killerId}. */
  const game = ({ order, ranked = true, type = "Public", start = t, dur = 900, killedBy = {}, elims = {} }) => {
    const id = `g${String(++n).padStart(4, "0")}`;
    const players = order.map((u, i) => ({ clientID: `c_${u}`, username: u, persistentID: u,
      stats: { ...(i > 0 ? { deathPosition: i + 1 } : {}), conquests: ["0", String(elims[u] ?? 0)], ...(killedBy[u] ? { killedBy: `c_${killedBy[u]}` } : {}) } }));
    stats.processRecord({ info: { gameID: id, start, duration: dur,
      config: { gameType: type, gameMode: "Free For All", gameMap: "Europe", ...(ranked ? { rankedType: "ffa" } : {}) },
      players, winner: ["player", `c_${order[0]}`] } });
    return id;
  };
  const soft = (id) => db.prepare("SELECT soft FROM users WHERE id=?").get(id).soft;
  return { db, stats, users, game, soft, at: (ms) => (t = ms), now: () => t };
}

test("tournament window: Saturday 8 to 10 PM CT, final at 11 PM", () => {
  const w = tournamentAt(Date.parse("2026-12-04T23:00:00Z"));
  assert.equal(w.id, "2026-12-05");
  assert.equal(new Date(w.startsAt).toISOString(), "2026-12-06T02:00:00.000Z");
  assert.equal(new Date(w.endsAt).toISOString(), "2026-12-06T04:00:00.000Z");
  assert.equal(new Date(w.finalAt).toISOString(), "2026-12-06T05:00:00.000Z");
  assert.equal(tournamentAt(w.finalAt).id, "2026-12-12");
  assert.equal(tournamentAt(w.finalAt - 1).id, "2026-12-05");
  assert.equal(prizePool(1), 0);
  assert.equal(prizePool(2), 5000);
  assert.equal(prizePool(40), 15000);
});

test("signup, scoring from rated ranked games in the window, best 3, payout once, champion title for a week", () => {
  const w = world();
  const { Alpha: A, Bravo: B, Charlie: C, Delta: D } = w.users;
  for (const u of [A, B, C]) assert.equal(w.stats.tournaments.signup(u).status, 200);
  // Before the window: does not count.
  w.game({ order: ["u2", "u1"], start: SAT - HOUR });
  w.at(SAT + 10 * 60_000);
  assert.equal(w.stats.tournaments.withdraw(A.id).status, 409);
  w.game({ order: ["u1", "u2", "u3", "u4"], elims: { u1: 5 } }); // A: 2*3+5+3 = 14
  w.game({ order: ["u2", "u1", "u3"] });                        // B: 2*2+5 = 9, A: 2
  w.game({ order: ["u3", "u2"], ranked: false });               // unranked: ignored
  w.game({ order: ["u1", "u4"], type: "Private" });             // private: ignored
  for (let i = 0; i < 3; i++) w.game({ order: ["u2", "u3"] });  // B: 7 each
  const st = w.stats.tournaments.standings({ id: "2026-12-05", startsAt: SAT, endsAt: SAT + 2 * HOUR });
  assert.deepEqual(st.map((s) => [s.userId, s.points, s.counted]), [["u2", 23, 3], ["u1", 16, 2], ["u3", 2, 3]]);
  // D never signed up: not in the standings.
  assert.ok(!st.some((s) => s.userId === D.id));
  // Signups close at 10 PM; settle at 11 PM pays once.
  w.at(SAT + 2 * HOUR);
  assert.equal(w.stats.tournaments.signup(D).body.error, "signups_closed");
  assert.deepEqual(w.stats.tournaments.settle(), []);
  const before = { u1: w.soft("u1"), u2: w.soft("u2"), u3: w.soft("u3") };
  w.at(SAT + 3 * HOUR);
  assert.deepEqual(w.stats.tournaments.settle(), ["2026-12-05"]);
  assert.deepEqual(w.stats.tournaments.settle(), []);
  const pool = prizePool(3);
  assert.equal(w.soft("u2") - before.u2, Math.floor(pool * 0.5));
  assert.equal(w.soft("u1") - before.u1, Math.floor(pool * 0.3));
  assert.equal(w.soft("u3") - before.u3, Math.floor(pool * 0.2));
  const cur = w.stats.tournaments.current("u2");
  assert.equal(cur.id, "2026-12-12");
  assert.equal(cur.champion.username, "Bravo");
  assert.equal(cur.previous.results[0].prize, Math.floor(pool * 0.5));
  // Champion title while reigning, then it lapses; the badge stays.
  assert.ok(w.stats.mastery.identity("u2").items.some((i) => i.id === "title:champion:20261205" && i.unlocked));
  assert.equal(itemInfo("title:champion:20261205").label, "Reigning Champion");
  assert.ok(w.db.prepare("SELECT 1 FROM achievements WHERE user_id='u2' AND achievement=?").get(TOURNAMENT_RULES.achievement));
  w.at(SAT + 3 * HOUR + 7 * 86_400_000);
  assert.ok(!w.stats.mastery.identity("u2").items.some((i) => i.id === "title:champion:20261205" && i.unlocked));
});

test("no contest with fewer than 2 scorers: no prize, no champion", () => {
  const w = world();
  w.stats.tournaments.signup(w.users.Alpha);
  w.at(SAT + 60_000);
  w.game({ order: ["u1", "u2"] });
  w.at(SAT + 3 * HOUR);
  const s0 = w.soft("u1");
  w.stats.tournaments.settle();
  assert.equal(w.soft("u1"), s0);
  assert.equal(w.stats.tournaments.current(null).champion, null);
});

test("unverified accounts cannot sign up", () => {
  const w = world();
  w.db.prepare("UPDATE users SET email_verified_at=NULL WHERE id='u5'").run();
  const u = w.db.prepare("SELECT * FROM users WHERE id='u5'").get();
  assert.equal(w.stats.tournaments.signup(u).body.error, "email_unverified");
});

function wantedWorld() {
  const w = world(Date.parse("2026-12-04T18:00:00Z"));
  // Alpha is the top player (public wins).
  for (let i = 0; i < 3; i++) w.game({ order: ["u1", "u5"], ranked: false });
  return w;
}

test("bounties: escrow, limits, no self bounty, only Most Wanted targets", () => {
  const w = wantedWorld();
  const { Alpha: A, Bravo: B } = w.users;
  assert.equal(w.stats.bounties.wantedIds()[0].userId, "u1");
  assert.equal(w.stats.bounties.place(A, { targetPublicId: "pu1", amount: 500 }).body.error, "self_bounty");
  assert.equal(w.stats.bounties.place(B, { targetPublicId: "pu1", amount: 50 }).body.error, "bad_amount");
  assert.equal(w.stats.bounties.place(B, { targetPublicId: "pu1", amount: BOUNTY_RULES.max + 1 }).body.error, "bad_amount");
  assert.equal(w.stats.bounties.place(B, { targetPublicId: "pu3", amount: 500 }).body.error, "not_wanted");
  const s0 = w.soft("u2");
  assert.equal(w.stats.bounties.place(B, { targetPublicId: "pu1", amount: 500 }).status, 200);
  assert.equal(w.soft("u2"), s0 - 500);
  assert.equal(w.stats.bounties.place(B, { targetPublicId: "pu1", amount: 500 }).body.error, "already_on_target");
  w.db.prepare("UPDATE users SET soft=10 WHERE id='u3'").run();
  assert.equal(w.stats.bounties.place(w.users.Charlie, { targetPublicId: "pu1", amount: 500 }).body.error, "insufficient_balance");
  assert.equal(w.db.prepare("SELECT COUNT(*) n FROM bounties").get().n, 1);
  assert.equal(w.stats.bounties.board(null).wanted[0].bounty, 500);
});

test("bounties pay the eliminator in a public game, never the staker, friends or clanmates", () => {
  const w = wantedWorld();
  const { Bravo: B, Charlie: C } = w.users;
  w.stats.bounties.place(B, { targetPublicId: "pu1", amount: 1000 });
  w.stats.bounties.place(C, { targetPublicId: "pu1", amount: 400 });
  w.at(w.now() + 60_000);
  // Private game and guest killers do not pay.
  w.game({ order: ["u4", "u1"], type: "Private", ranked: false, killedBy: { u1: "u4" } });
  assert.equal(w.db.prepare("SELECT COUNT(*) n FROM bounties WHERE status='active'").get().n, 2);
  // The staker kills the target: their own bounty stays, Charlie's pays Bravo.
  const s0 = w.soft("u2");
  w.game({ order: ["u2", "u1"], ranked: false, killedBy: { u1: "u2" } });
  assert.equal(w.soft("u2") - s0 >= 400, true);
  const rows = w.db.prepare("SELECT staker_id, status, collector_id FROM bounties ORDER BY id").all().map((r) => ({ ...r }));
  assert.deepEqual(rows, [{ staker_id: "u2", status: "active", collector_id: null }, { staker_id: "u3", status: "paid", collector_id: "u2" }]);
  // Delta is Alpha's friend: cannot collect Bravo's bounty.
  w.db.prepare("INSERT INTO friends(user_id,friend_id,created_at) VALUES ('u1','u4',1),('u4','u1',1)").run();
  w.game({ order: ["u4", "u1"], ranked: false, killedBy: { u1: "u4" } });
  assert.equal(w.db.prepare("SELECT status FROM bounties WHERE id=1").get().status, "active");
  // A short game does not pay either.
  w.game({ order: ["u5", "u1"], ranked: false, dur: 30, killedBy: { u1: "u5" } });
  assert.equal(w.db.prepare("SELECT status FROM bounties WHERE id=1").get().status, "active");
  // Echo (unrelated) collects it.
  const e0 = w.soft("u5");
  w.game({ order: ["u5", "u1"], ranked: false, killedBy: { u1: "u5" } });
  assert.equal(w.db.prepare("SELECT status, collector_id FROM bounties WHERE id=1").get().collector_id, "u5");
  assert.ok(w.soft("u5") - e0 >= 1000);
  // Paid once only.
  assert.equal(w.db.prepare("SELECT COUNT(*) n FROM ledger WHERE ref LIKE 'bounty:pay:%'").get().n, 2);
});

test("clanmates cannot target each other; bounties expire with a full refund", () => {
  const w = wantedWorld();
  const { Bravo: B, Charlie: C } = w.users;
  w.db.prepare("INSERT INTO clans(id,tag,name,name_lc,created_at) VALUES (1,'ABC','A','a',1)").run();
  w.db.prepare("INSERT INTO clan_members(clan_id,user_id,role,joined_at) VALUES (1,'u1','leader',1),(1,'u3','member',1)").run();
  assert.equal(w.stats.bounties.place(C, { targetPublicId: "pu1", amount: 500 }).body.error, "related");
  const s0 = w.soft("u2");
  w.stats.bounties.place(B, { targetPublicId: "pu1", amount: 700 });
  // A clanmate's kill does not pay.
  w.at(w.now() + 60_000);
  w.game({ order: ["u3", "u1"], ranked: false, killedBy: { u1: "u3" } });
  assert.equal(w.db.prepare("SELECT status FROM bounties").get().status, "active");
  w.at(w.now() + BOUNTY_RULES.days * 86_400_000);
  assert.equal(w.stats.bounties.expire(), 1);
  assert.equal(w.stats.bounties.expire(), 0);
  assert.equal(w.soft("u2"), s0);
  assert.equal(w.db.prepare("SELECT status FROM bounties").get().status, "refunded");
});
