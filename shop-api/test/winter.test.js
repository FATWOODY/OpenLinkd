// OPENLINKD winter batch: achievements (achievements.js) and the Winter 2026
// event (events.js), both driven only by verified public game results.
import { test } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { openDb } from "../src/db.js";
import { createStats, factsOf } from "../src/stats.js";
import { ACHIEVEMENTS } from "../src/achievements.js";
import { WINTER_2026 } from "../src/events.js";
import { itemInfo } from "../src/mastery.js";

const quiet = { info() {}, warn() {}, error() {} };
const DEC3 = Date.parse("2026-12-03T18:00:00Z");

function world(startMs = DEC3) {
  const db = openDb(":memory:");
  let t = startMs;
  const stats = createStats(db, { now: () => t, log: quiet });
  db.prepare(`INSERT INTO users(id,public_id,username,username_lc,discriminator,email,email_lc,email_verified_at,pw_hash,created_at)
    VALUES ('u1','pu1','Alpha','alpha','0001','a@x.test','a@x.test',1,'x',1)`).run();
  let n = 0;
  const record = ({ type = "Public", dur = 900, win = false, cls, st, humans = 2, start = t } = {}) => {
    const id = `g${String(++n).padStart(5, "0")}`;
    const p = { clientID: "c1", username: "Alpha", persistentID: "u1", ...(cls ? { playerClass: cls } : {}), ...(st ? { stats: st } : {}) };
    const others = Array.from({ length: humans - 1 }, (_, i) => ({ clientID: `o${i}`, username: `O${i}` }));
    return { info: { gameID: id, start, duration: dur, config: { gameType: type, gameMode: "Free For All", gameMap: "Europe" },
      players: [p, ...others], winner: ["player", win ? "c1" : "o0"] } };
  };
  const game = (o) => { const r = record(o); stats.processRecord(r); return r.info.gameID; };
  const earned = () => db.prepare("SELECT achievement FROM achievements WHERE user_id='u1' ORDER BY achievement").all().map((r) => r.achievement);
  const soft = () => db.prepare("SELECT soft FROM users WHERE id='u1'").get().soft;
  const flares = () => db.prepare("SELECT flare FROM flares WHERE user_id='u1' ORDER BY flare").all().map((r) => r.flare);
  return { db, stats, game, record, earned, soft, flares, at: (ms) => (t = ms) };
}

test("facts from a record player", () => {
  const f = factsOf({ stats: { conquests: ["1", "4", "30"], bombs: { abomb: ["2", "1"], hbomb: ["1"], mirvw: ["40"] }, tiles: ["900", "800", "150"] } });
  assert.deepEqual(f, { elims: 5, nukes: 3, landPeak: 900, ddp: 800, ddt: 150 });
  assert.deepEqual(factsOf({}), { elims: 0, nukes: 0, landPeak: 0, ddp: 0, ddt: null });
});

test("achievements come from verified public games only and record the game that earned them", () => {
  const w = world();
  w.game({ type: "Private", win: true });
  w.game({ type: "Public", win: true, dur: 59 });
  assert.deepEqual(w.earned(), []);
  const g = w.game({ win: true, cls: "warlord", st: { conquests: ["0", "1"], tiles: ["500", "400", "50"] } });
  assert.deepEqual(w.earned(), ["comeback", "first_win", "no_nukes", "win_warlord"]);
  const row = w.db.prepare("SELECT game_id FROM achievements WHERE achievement='first_win'").get();
  assert.equal(row.game_id, g);
  // Titles unlock with them; mastery lists them.
  const ids = w.stats.mastery.identity("u1").items.map((i) => i.id);
  assert.ok(ids.includes("title:ach:first_win"));
  assert.equal(w.stats.mastery.select("u1", { title: "title:ach:comeback" }).selected.title, "title:ach:comeback");
  assert.equal(itemInfo("title:ach:nope"), null);
});

test("a nuke in the game blocks Clean Hands; unknown nukes are not 'none'", () => {
  const w = world();
  w.game({ win: true, st: { bombs: { abomb: ["1"] } } });
  assert.ok(!w.earned().includes("no_nukes"));
  // A pruned record leaves facts NULL: the scan must not award it.
  w.db.prepare("UPDATE game_players SET nukes=NULL").run();
  w.db.prepare("DELETE FROM achievements").run();
  w.stats.achievements.scan("u1");
  assert.ok(!w.earned().includes("no_nukes"));
  assert.ok(w.earned().includes("first_win"));
});

test("counters: 10 games, eliminations, crowd win", () => {
  const w = world();
  for (let i = 0; i < 9; i++) w.game({ st: { conquests: ["1", "0"] } });
  assert.ok(!w.earned().includes("games_10"));
  w.game({ win: true, humans: 5, st: { conquests: ["0", "1"], bombs: { hbomb: ["2"] } } });
  assert.deepEqual(w.earned(), ["crowd_win", "elim_10", "first_win", "games_10", "win_commander"]);
});

test("backfill from stored records fills facts and awards history", () => {
  const w = world();
  const r = w.record({ win: true, st: { conquests: ["0", "0"], tiles: ["100", "100", "10"] } });
  w.stats.processRecord(r);
  // Simulate an old database: facts and badges missing, record archived.
  w.db.prepare("UPDATE game_players SET elims=NULL, nukes=NULL, land_peak=NULL, land_ddp=NULL, land_ddt=NULL").run();
  w.db.prepare("DELETE FROM achievements").run();
  w.db.prepare("INSERT INTO game_records(id,kind,user_id,size,data,created_at) VALUES (?,?,?,?,?,?)")
    .run(r.info.gameID, "multiplayer", null, 1, zlib.gzipSync(JSON.stringify(r)), 1);
  const b = w.stats.backfillAchievements();
  assert.equal(b.facts, 1);
  assert.ok(w.earned().includes("comeback"));
  assert.ok(w.earned().includes("no_nukes"));
  assert.deepEqual(w.stats.backfillAchievements(), { facts: 0, awarded: 0, eventPaid: 0 });
});

test("winter event window is December 2026 in Central time", () => {
  assert.equal(new Date(WINTER_2026.startsAt).toISOString(), "2026-12-01T06:00:00.000Z");
  assert.equal(new Date(WINTER_2026.endsAt).toISOString(), "2027-01-01T06:00:00.000Z");
  assert.ok(WINTER_2026.challenges.length >= 3 && WINTER_2026.challenges.length <= 5);
  assert.ok(ACHIEVEMENTS.some((a) => a.id === WINTER_2026.achievement && a.event === "winter2026"));
});

test("event challenges pay once, grant the nuke effect and the badge; nothing after the event", () => {
  const w = world();
  const s0 = w.soft();
  // A November game does not count.
  w.game({ win: true, start: Date.parse("2026-11-30T12:00:00Z"), st: { conquests: ["5", "10"] } });
  let ev = w.stats.events.current("u1");
  assert.equal(ev.challenges.find((c) => c.id === "ev_win1").progress, 0);
  for (let i = 0; i < 9; i++) w.game({ dur: 900, st: { conquests: ["1", "0"] } });
  w.game({ type: "Private", win: true });
  ev = w.stats.events.current("u1");
  assert.equal(ev.challenges.find((c) => c.id === "ev_play10").progress, 9);
  assert.ok(!w.flares().includes("effect:holly_burst"));
  w.game({ win: true, dur: 900, st: { conquests: ["0", "6"] } });
  ev = w.stats.events.current("u1");
  assert.ok(ev.challenges.every((c) => c.completed && c.paid));
  assert.ok(ev.badgeEarned);
  assert.ok(w.flares().includes("effect:holly_burst"));
  assert.ok(w.earned().includes("winter_2026"));
  const evCaps = WINTER_2026.challenges.reduce((a, c) => a + c.reward, 0);
  const refs = w.db.prepare("SELECT ref FROM ledger WHERE ref LIKE 'ev:%'").all();
  assert.equal(refs.length, 4);
  assert.ok(w.soft() - s0 >= evCaps);
  // Settling again pays nothing.
  assert.deepEqual(w.stats.events.settle("u1"), []);
  assert.equal(itemInfo("title:ach:winter_2026").source, "event");
});

test("free Snowfall skin: claim once while live; closed after Dec 31 11:59:59 PM CT", () => {
  const w = world();
  assert.equal(w.stats.events.claimFree("u1").status, 200);
  assert.equal(w.stats.events.claimFree("u1").status, 409);
  assert.ok(w.flares().includes("effect:snowfall_map"));
  const late = world(WINTER_2026.endsAt);
  assert.equal(late.stats.events.claimFree("u1").body.error, "event_over");
  for (let i = 0; i < 10; i++) late.game({ win: true, start: WINTER_2026.endsAt - 3600_000 });
  assert.equal(late.db.prepare("SELECT COUNT(*) n FROM ledger WHERE ref LIKE 'ev:%'").get().n, 0);
  assert.ok(!late.earned().includes("winter_2026"));
  assert.equal(late.stats.events.current("u1").live, false);
});

test("guests (no account) earn nothing", () => {
  const w = world();
  w.stats.processRecord({ info: { gameID: "guest1", start: DEC3, duration: 900, config: { gameType: "Public", gameMode: "Free For All" },
    players: [{ clientID: "c9", username: "Guest", persistentID: "not-an-account" }], winner: ["player", "c9"] } });
  assert.equal(w.db.prepare("SELECT COUNT(*) n FROM achievements").get().n, 0);
});
