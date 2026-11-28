import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "../src/db.js";
import { RANKED, createStats, rankedTier } from "../src/stats.js";

const quiet = { info() {}, warn() {}, error() {} };
function world() {
  const db = openDb(":memory:");
  let t = Date.parse("2026-11-28T18:00:00Z");
  const stats = createStats(db, { now: () => t, log: quiet });
  for (const [id, n] of [["u1", "Alpha"], ["u2", "Bravo"], ["u3", "Charlie"]]) {
    db.prepare(`INSERT INTO users(id,public_id,username,username_lc,discriminator,email,email_lc,email_verified_at,pw_hash,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(id, `p${id}`, n, n.toLowerCase(), "0001", `${n}@x.test`, `${n}@x.test`, 1, "x", 1);
  }
  let k = 0;
  const game = ({ players = ["u1", "u2", "u3"], winner = "u1", ranked = true, type = "Public", dur = 900 } = {}) => {
    const id = `r${String(++k).padStart(5, "0")}`; t += 1000;
    stats.processRecord({ info: { gameID: id, start: t, duration: dur,
      config: { gameType: type, gameMode: "Free For All", gameMap: "Europe", ...(ranked ? { rankedType: "ffa", trusted: true } : {}) },
      players: [...players.map((u) => ({ clientID: `c${u}`, username: u, persistentID: u })), { clientID: "guest", username: "Bot guest" }],
      winner: winner ? ["player", `c${winner}`] : undefined } });
    return id;
  };
  return { db, stats, game };
}

test("ranked tiers", () => {
  assert.equal(rankedTier(699), "Iron III");
  assert.equal(rankedTier(1000), "Silver III");
  assert.equal(rankedTier(1049), "Silver III");
  assert.equal(rankedTier(1050), "Silver II");
  assert.equal(rankedTier(1749), "Master I");
  assert.equal(rankedTier(1750), "Grandmaster");
});

test("ranked: pairwise Elo is zero-sum, placement K 48 then 32, separate from casual Elo", () => {
  const w = world();
  const g = w.game();
  const rows = w.db.prepare("SELECT user_id, rk_before, rk_after, rk_index, rating_after, ranked FROM game_players WHERE game_id=? ORDER BY user_id").all(g);
  // 3 equal players: winner +24 (48 / 2 x (0.5 + 0.5)), others -12 (48 / 2 x (-0.5 + 0)).
  assert.deepEqual(rows.map((r) => Math.round(r.rk_after - r.rk_before)), [24, -12, -12]);
  assert.ok(Math.abs(rows.reduce((a, r) => a + (r.rk_after - r.rk_before), 0)) < 1e-9);
  assert.ok(rows.every((r) => r.ranked === 1 && r.rating_after === null)); // casual FFA Elo untouched
  // Casual public FFA does not move the ranked rating.
  w.game({ ranked: false });
  assert.equal(w.stats.rankedState("u1").games, 1);
  // Placement: not on the board, @me calibrating, no per-game rating reveal until game 5.
  assert.equal(w.stats.leaderboard(1).ffa.length, 0);
  assert.deepEqual(w.stats.meRanked("u1"), { calibrationGames: 1, games: 1, wins: 1 });
  assert.equal(w.stats.gameRating("u1", g).calibrating, true);
  for (let i = 0; i < 4; i++) w.game({ winner: i % 2 ? "u2" : "u1" });
  const st = w.stats.rankedState("u1");
  assert.equal(st.placed, true); assert.equal(st.games, 5);
  const lb = w.stats.leaderboard(1);
  assert.equal(lb.ffa.length, 3);
  assert.equal(lb.ffa[0].public_id, "pu1");
  assert.equal(lb.ffa[0].tier, rankedTier(lb.ffa[0].elo));
  assert.deepEqual(lb.ffaSeason, { number: 1, startDate: RANKED.seasonStart, endDate: null });
  assert.equal(w.stats.rankedPosition("u1"), 1);
  const me = w.stats.meRanked("u1");
  assert.ok(me.tier && me.elo > 1000 && me.uncertainty > 0);
  // Game 6 uses K 32.
  const before = w.stats.rankedState("u3").rating;
  const g6 = w.game({ winner: "u3" });
  const r6 = w.stats.gameRating("u3", g6);
  assert.equal(r6.calibrating, false);
  assert.ok(r6.ratingAfter > before && r6.ratingAfter - before <= 32);
  // History: ranked filter and rankedType.
  const h = w.stats.games("u1", { filter: "ranked" });
  assert.equal(h.results.length, 6);
  assert.ok(h.results.every((r) => r.rankedType === "ffa"));
  assert.ok(h.results[0].ffaRating && h.results[0].ffaRating.after !== undefined);
  assert.ok(w.stats.profile({ id: "u1", username: "Alpha", created_at: 1 }).ffaRating.tier);
});

test("ranked: fewer than 2 signed-in players or no winner is unrated, and earns public Caps", () => {
  const w = world();
  const g = w.game({ players: ["u1"] });
  const r = w.db.prepare("SELECT ranked, rk_after, rk_note, caps_json FROM game_players WHERE game_id=?").get(g);
  assert.equal(r.ranked, 1); assert.equal(r.rk_after, null); assert.equal(r.rk_note, "unrated_min_players");
  assert.equal(JSON.parse(r.caps_json).kind, "Public");
  const g2 = w.game({ winner: null });
  assert.equal(w.db.prepare("SELECT rk_note FROM game_players WHERE game_id=? AND user_id='u2'").get(g2).rk_note, "unrated_no_winner");
  assert.equal(w.stats.gameRating("u1", g), null);
  // A rated ranked game earns 1.25x Caps.
  const g3 = w.game();
  assert.equal(JSON.parse(w.db.prepare("SELECT caps_json FROM game_players WHERE game_id=? AND user_id='u2'").get(g3).caps_json).kind, "Ranked");
});

test("ranked: tier boards and the global top 250", () => {
  const w = world();
  for (let i = 0; i < 5; i++) w.game({ winner: "u1" });
  const all = w.stats.rankedBoard("all", 1).players;
  assert.equal(all.length, 3);
  assert.deepEqual(all.map((r) => r.rank), [1, 2, 3]);
  const base = (r) => r.tier.split(" ")[0].toLowerCase();
  for (const r of all) {
    const tierRows = w.stats.rankedBoard(base(r), 1).players;
    assert.ok(tierRows.some((x) => x.public_id === r.public_id && x.rank === r.rank));
  }
  assert.equal(w.stats.rankedBoard("grandmaster", 1).players.length, 0);
  assert.equal(w.stats.rankedBoard("nope", 1), null);
});
