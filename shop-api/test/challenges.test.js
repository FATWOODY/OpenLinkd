import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "../src/db.js";
import { createStats } from "../src/stats.js";
import { DAILY_POOL, WEEKLY_POOL, gameFacts, periodsAt, pickChallenges } from "../src/challenges.js";

const quiet = { info() {}, warn() {}, error() {} };

function world(startMs = Date.parse("2026-12-03T05:30:00Z")) { // Wed Dec 2, 23:30 CT
  const db = openDb(":memory:");
  let t = startMs;
  const stats = createStats(db, { now: () => t, log: quiet });
  db.prepare(`INSERT INTO users(id,public_id,username,username_lc,discriminator,email,email_lc,email_verified_at,pw_hash,created_at)
    VALUES ('u1','pu1','Alpha','alpha','0001','a@x.test','a@x.test',1,'x',1)`).run();
  const soft = () => db.prepare("SELECT soft FROM users WHERE id='u1'").get().soft;
  let n = 0;
  const game = ({ type = "Public", dur = 900, win = false, cls, stats: st, sp = false } = {}) => {
    const id = `g${String(++n).padStart(5, "0")}`;
    const p = { clientID: "c1", username: "Alpha", ...(sp ? {} : { persistentID: "u1" }), ...(cls ? { playerClass: cls } : {}), ...(st ? { stats: st } : {}) };
    stats.processRecord({ info: { gameID: id, start: t, duration: dur,
      config: { gameType: type, gameMode: "Free For All", gameMap: "Europe" },
      players: [p, { clientID: "c2", username: "Other" }], winner: ["player", win ? "c1" : "c2"] } },
      { singleplayerUserId: sp ? "u1" : null });
    return id;
  };
  return { db, stats, soft, game, at: (ms) => (t = ms), ledger: () => db.prepare("SELECT reason,delta,ref FROM ledger WHERE ref LIKE 'chal:%'").all() };
}

test("periods roll over on Chicago midnight and Monday 00:00", () => {
  const p = periodsAt(Date.parse("2026-12-03T05:30:00Z"));
  assert.equal(p.daily.key, "d:2026-12-02");
  assert.equal(p.weekly.key, "w:2026-11-30");
  assert.equal(new Date(p.daily.endsAt).toISOString(), "2026-12-03T06:00:00.000Z");
  assert.equal(new Date(p.weekly.endsAt).toISOString(), "2026-12-07T06:00:00.000Z");
  assert.equal(periodsAt(Date.parse("2026-12-03T06:00:00Z")).daily.key, "d:2026-12-03");
  assert.equal(periodsAt(Date.parse("2026-12-07T05:59:59Z")).weekly.key, "w:2026-11-30");
  assert.equal(periodsAt(Date.parse("2026-12-07T06:00:00Z")).weekly.key, "w:2026-12-07");
  // DST: Monday 2027-03-15 starts at 05:00Z (CDT).
  assert.equal(new Date(periodsAt(Date.parse("2027-03-10T12:00:00Z")).weekly.endsAt).toISOString(), "2027-03-15T05:00:00.000Z");
});

test("3 per period, deterministic, at most one class challenge, distinct metrics", () => {
  for (let d = 0; d < 60; d++) {
    const day = new Date(Date.UTC(2026, 11, 1) + d * 86400000).toISOString().slice(0, 10);
    for (const key of [`d:${day}`, `w:${day}`]) {
      const a = pickChallenges(key);
      assert.equal(a.length, 3);
      assert.deepEqual(a, pickChallenges(key));
      assert.ok(a.filter((c) => c.cls).length <= 1);
      assert.equal(new Set(a.map((c) => c.metric.replace("_class", ""))).size, 3);
      for (const c of a) assert.ok((key.startsWith("w:") ? WEEKLY_POOL : DAILY_POOL).includes(c));
    }
  }
});

test("game facts from a record player", () => {
  const f = gameFacts({ playerClass: "warlord", stats: { conquests: ["1", "2", "10"], units: { city: ["3", "0"], wshp: ["2"] } } }, "victory", 905);
  assert.deepEqual(f, { cls: "warlord", won: true, minutes: 15, eliminations: 3, tribes: 10, cities: 3, warships: 2 });
  assert.equal(gameFacts({}, "defeat", 30).cls, "commander");
});

test("progress from verified public games pays once; singleplayer, private and short games do not count", () => {
  const w = world();
  const before = w.stats.challenges.current("u1");
  // Every metric is fed by this one game so any picked challenge moves.
  const big = { conquests: ["3", "3", "200"], units: { city: ["10"], wshp: ["10"] } };
  w.game({ type: "Singleplayer", sp: true, win: true, stats: big });
  w.game({ type: "Private", win: true, stats: big, dur: 4 * 3600 });
  w.game({ type: "Public", win: true, stats: big, dur: 59 });
  assert.deepEqual(w.stats.challenges.current("u1").daily.challenges.map((c) => c.progress), [0, 0, 0]);
  assert.deepEqual(w.ledger(), []);
  const soft0 = w.soft();
  for (let i = 0; i < 15; i++) w.game({ type: "Public", win: true, stats: big, dur: 4 * 3600, cls: "tycoon" });
  const cur = w.stats.challenges.current("u1");
  for (const c of [...cur.daily.challenges, ...cur.weekly.challenges]) {
    if (c.playerClass && c.playerClass !== "tycoon") { assert.equal(c.progress, 0); assert.equal(c.completed, false); continue; }
    assert.equal(c.completed, true, c.id); assert.equal(c.progress, c.target);
  }
  const paid = w.ledger();
  const expected = [...cur.daily.challenges, ...cur.weekly.challenges].filter((c) => c.completed);
  assert.equal(paid.length, expected.length);
  assert.equal(paid.reduce((a, l) => a + l.delta, 0), expected.reduce((a, c) => a + c.reward, 0));
  assert.ok(w.soft() - soft0 >= expected.reduce((a, c) => a + c.reward, 0));
  assert.equal(before.daily.period, "d:2026-12-02");
  // A replayed record is ignored (game_processed), so nothing pays twice.
  w.db.prepare("DELETE FROM game_processed").run();
  const n = w.ledger().length;
  w.game({ type: "Public", win: true, stats: big, dur: 4 * 3600, cls: "tycoon" });
  assert.equal(w.ledger().length, n);
});

test("new day resets daily progress, weekly carries over", () => {
  const w = world();
  w.game({ type: "Public", dur: 600 });
  const d1 = w.stats.challenges.current("u1");
  w.at(Date.parse("2026-12-03T06:00:01Z"));
  const d2 = w.stats.challenges.current("u1");
  assert.equal(d2.daily.period, "d:2026-12-03");
  assert.deepEqual(d2.daily.challenges.map((c) => c.progress), [0, 0, 0]);
  assert.deepEqual(d2.weekly.challenges.map((c) => c.progress), d1.weekly.challenges.map((c) => c.progress));
  const played = d1.weekly.challenges.find((c) => c.metric === "played" || c.metric === "minutes");
  if (played) assert.ok(played.progress > 0);
});

test("guest view has the same list with no progress", () => {
  const w = world();
  const g = w.stats.challenges.current(null);
  assert.equal(g.daily.challenges.length, 3);
  assert.ok(g.daily.challenges.every((c) => c.progress === 0 && !c.completed));
});

test("routes: public list, signed-in list needs a token", async () => {
  const { loadConfig } = await import("../src/config.js");
  const { createApp } = await import("../src/app.js");
  const { loadCatalog } = await import("../src/shop.js");
  const cfg = loadConfig({ dbPath: ":memory:", publicBase: "http://shop.test/api-shop", audience: "openlinkd.test",
    siteOrigin: "http://site.test", cookieSecure: false, supporterPlanId: "P-TEST" });
  const app = await createApp(cfg, { db: openDb(":memory:"), catalog: loadCatalog(new URL("./cosmetics.fixture.json", import.meta.url)),
    paypal: { configured: false }, log: quiet, mailer: { enabled: false, async send() {} } });
  const srv = app.server().listen(0);
  await new Promise((r) => srv.once("listening", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    const pub = await fetch(`${base}/public/challenges`);
    assert.equal(pub.status, 200);
    const j = await pub.json();
    assert.equal(j.daily.challenges.length, 3);
    assert.equal(j.weekly.challenges.length, 3);
    assert.equal(j.timeZone, "America/Chicago");
    assert.equal((await fetch(`${base}/users/@me/challenges`)).status, 401);
  } finally { srv.close(); }
});
