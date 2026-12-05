import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "../src/db.js";
import { createStats } from "../src/stats.js";
import { CAPS_RULES, capToday, capsDay, computeGameCaps, levelRewards } from "../src/caps.js";
import { loadCatalog, purchaseSingle } from "../src/shop.js";

const catalog = loadCatalog(new URL("./cosmetics.fixture.json", import.meta.url));
const quiet = { info() {}, warn() {}, error() {} };

function world(startMs = Date.parse("2026-11-28T16:00:00Z")) {
  const db = openDb(":memory:");
  let t = startMs;
  const stats = createStats(db, { now: () => t, log: quiet });
  const mk = (id, name) => db.prepare(`INSERT INTO users(id,public_id,username,username_lc,discriminator,email,email_lc,email_verified_at,pw_hash,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(id, `p${id}`, name, name.toLowerCase(), "0001", `${name}@x.test`, `${name}@x.test`, 1, "x", 1);
  mk("u1", "Alpha"); mk("u2", "Bravo");
  // Caps from games only: challenge payouts (challenges.test.js) are left out.
  const soft = (id) => db.prepare("SELECT soft FROM users WHERE id=?").get(id).soft
    - db.prepare("SELECT COALESCE(SUM(delta),0) AS c FROM ledger WHERE user_id=? AND ref LIKE 'chal:%'").get(id).c;
  let n = 0;
  const game = ({ type = "Public", dur = 900, winner = "c1", ranked, sp = null } = {}) => {
    const id = `g${String(++n).padStart(5, "0")}`;
    stats.processRecord({ info: { gameID: id, start: t, duration: dur,
      config: { gameType: type, gameMode: "Free For All", gameMap: "Europe", ...(ranked ? { rankedType: "ffa" } : {}) },
      players: sp ? [{ clientID: "c1", username: "Alpha" }] : [
        { clientID: "c1", username: "Alpha", persistentID: "u1" }, { clientID: "c2", username: "Bravo", persistentID: "u2" }],
      winner: winner ? ["player", winner] : undefined } }, { singleplayerUserId: sp });
    return id;
  };
  return { db, stats, soft, game, advance: (ms) => (t += ms) };
}

test("caps rules: per game numbers, multipliers, short games", () => {
  assert.deepEqual(computeGameCaps({ kind: "Public", durationSec: 900, result: "victory" }).total, 100 + 15 * 20 + 300);
  assert.equal(computeGameCaps({ kind: "Public", durationSec: 900, result: "defeat" }).total, 400);
  assert.equal(computeGameCaps({ kind: "Public", durationSec: 3 * 3600, result: "defeat" }).total, 700); // time capped at 30 min
  assert.equal(computeGameCaps({ kind: "Ranked", durationSec: 900, result: "victory" }).total, 875);
  assert.equal(computeGameCaps({ kind: "Private", durationSec: 900, result: "victory" }).total, 350);
  assert.equal(computeGameCaps({ kind: "Singleplayer", durationSec: 900, result: "victory" }).total, 175);
  assert.equal(computeGameCaps({ kind: "Public", durationSec: 59, result: "victory" }).eligible, false);
  assert.deepEqual(levelRewards(8, 11).map((l) => l.amount), [150, 1150, 150]);
  assert.deepEqual(capToday({ total: 700, kind: "Public", usedToday: 2600, soloUsedToday: 0 }), { paid: 400, capped: true });
  assert.deepEqual(capToday({ total: 175, kind: "Singleplayer", usedToday: 0, soloUsedToday: 500 }), { paid: 100, capped: true });
  // Central-time day boundary: 05:59 UTC on Nov 29 is still Nov 28 in Chicago.
  assert.equal(capsDay(Date.parse("2026-11-29T05:59:00Z")), "2026-11-28");
  assert.equal(capsDay(Date.parse("2026-11-29T06:00:00Z")), "2026-11-29");
});

test("caps: credited once per game, first win of the day, level rewards, daily cap", () => {
  const w = world();
  const g1 = w.game(); // 15 min public, Alpha wins
  // Alpha: 700 game + 500 first win + level rewards (XP 25+75+100=200: level 1 -> 2 at 100 XP, 3 at 220 -> level 2 only)
  assert.equal(w.soft("u1"), 700 + 500 + 150);
  assert.equal(w.soft("u2"), 400 + 150); // 100 XP: exactly level 2
  // Re-processing the same game is a no-op.
  w.stats.processRecord({ info: { gameID: g1, start: 0, duration: 900, config: { gameType: "Public" }, players: [] } });
  assert.equal(w.soft("u1"), 1350);
  const xp = w.stats.gameXp("u1", g1);
  assert.deepEqual(xp.rewards.map((r) => [r.reason, r.amount, r.claimed]), [["game", "700", true], ["first_win", "500", true], ["level_up", "150", true]]);
  assert.equal(xp.caps.total, 1350);
  // Second win the same day: no first win bonus.
  const before = w.soft("u1");
  w.game();
  const c2 = w.stats.gameXp("u1", "g00002").caps;
  assert.equal(c2.firstWin, 0); assert.equal(c2.game, 700);
  assert.equal(w.soft("u1"), before + c2.total);
  // Daily cap: 3000 game Caps per Central day.
  for (let i = 0; i < 6; i++) w.game();
  const today = w.stats.capsToday("u1");
  assert.equal(today.today, CAPS_RULES.dailyCap);
  assert.equal(today.firstWinAvailable, false);
  const last = w.stats.gameXp("u1", "g00008").caps;
  assert.equal(last.game, 0); assert.equal(last.capped, true);
  // Next Central day: allowance and first win reset.
  w.advance(24 * 3600_000);
  assert.equal(w.stats.capsToday("u1").today, 0);
  w.game();
  assert.equal(w.stats.gameXp("u1", "g00009").caps.firstWin, 500);
});

test("caps: short games pay nothing, singleplayer is 0.25x with its own 600/day cap and no first-win bonus", () => {
  const w = world();
  w.game({ dur: 45 });
  assert.equal(w.soft("u1"), 0);
  // A forged single-player upload claiming to be a public game is still scored as singleplayer.
  w.game({ type: "Public", sp: "u1" });
  const c = w.stats.gameXp("u1", "g00002").caps;
  assert.equal(c.kind, "Singleplayer"); assert.equal(c.game, 175); assert.equal(c.firstWin, 0);
  for (let i = 0; i < 5; i++) w.game({ sp: "u1" });
  assert.equal(w.stats.capsToday("u1").soloToday, 600);
  // Multiplayer still has room after the solo cap.
  w.game();
  assert.equal(w.stats.gameXp("u1", "g00008").caps.game, 700);
});

test("caps: private games 0.5x, ranked 1.25x; Caps buy a cosmetic end to end", () => {
  const w = world();
  w.game({ type: "Private", winner: "c2" });
  assert.equal(w.stats.gameXp("u2", "g00001").caps.game, 350);
  w.game({ ranked: true, winner: "c2" });
  assert.equal(w.stats.gameXp("u2", "g00002").caps.game, 875);
  // Buy the cheapest Caps-priced item with earned Caps.
  const items = [];
  for (const [type, key] of [["pattern", "patterns"], ["flag", "flags"], ["skin", "skins"], ["crown", "crowns"]]) {
    for (const [name, it] of Object.entries(catalog[key] ?? {})) if (it.priceSoft > 0) items.push({ type, name, price: it.priceSoft });
  }
  items.sort((a, b) => a.price - b.price);
  const it = items[0];
  w.db.prepare("UPDATE users SET soft=? WHERE id='u2'").run(it.price);
  const r = purchaseSingle(w.db, catalog, "u2", { cosmeticType: it.type, cosmeticName: it.name, currencyType: "soft" });
  assert.equal(r.status, 200);
  assert.equal(w.soft("u2"), 0);
  assert.equal(purchaseSingle(w.db, catalog, "u2", { cosmeticType: it.type, cosmeticName: items[1].name, currencyType: "soft" }).status, 400);
});

test("team war scenario games earn nothing and are not recorded", () => {
  const db = openDb(":memory:");
  const stats = createStats(db, { now: () => Date.parse("2026-12-04T16:00:00Z"), log: quiet });
  db.prepare(`INSERT INTO users(id,public_id,username,username_lc,discriminator,email,email_lc,email_verified_at,pw_hash,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run("u1", "pu1", "Alpha", "alpha", "0001", "a@x.test", "a@x.test", 1, "x", 1);
  const n = stats.processRecord({ info: { gameID: "gWar00001", start: 0, duration: 900,
    config: { gameType: "Private", gameMode: "Free For All", gameMap: "Europe", olScenario: { id: "olteam1914" } },
    players: [{ clientID: "c1", username: "Alpha", persistentID: "u1" }], winner: ["player", "c1"] } });
  assert.equal(n, 0);
  assert.equal(db.prepare("SELECT soft FROM users WHERE id='u1'").get().soft, 0);
});
