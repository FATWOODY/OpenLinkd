import { test } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { openDb } from "../src/db.js";
import { createStats } from "../src/stats.js";
import { itemInfo, masteryLevel } from "../src/mastery.js";
import { seasonAt, seasonWindow } from "../src/seasons.js";

const quiet = { info() {}, warn() {}, error() {} };
const iso = (ms) => new Date(ms).toISOString();

function world(startMs = Date.parse("2026-12-03T18:00:00Z")) {
  const db = openDb(":memory:");
  let t = startMs;
  const stats = createStats(db, { now: () => t, log: quiet });
  const users = ["u1", "u2", "u3", "u4", "u5", "u6", "u7", "u8", "u9", "u10", "u11", "u12"];
  for (const [i, u] of users.entries()) db.prepare(`INSERT INTO users(id,public_id,username,username_lc,discriminator,email,email_lc,email_verified_at,pw_hash,created_at)
    VALUES (?,?,?,?,'0001',?,?,1,'x',1)`).run(u, `p${u}`, `User${i + 1}`, `user${i + 1}`, `${u}@x.test`, `${u}@x.test`);
  let n = 0;
  const game = ({ user = "u1", type = "Public", dur = 1200, win = false, cls, death, sp = false } = {}) => {
    const id = `g${String(++n).padStart(5, "0")}`;
    const p = { clientID: "c1", username: "A", ...(sp ? {} : { persistentID: user }), ...(cls ? { playerClass: cls } : {}),
      ...(death ? { stats: { deathPosition: death } } : {}) };
    stats.processRecord({ info: { gameID: id, start: t, duration: dur, config: { gameType: type, gameMode: "Free For All", gameMap: "Europe" },
      players: [p, { clientID: "c2", username: "B" }], winner: ["player", win ? "c1" : "c2"] } }, { singleplayerUserId: sp ? user : null });
    return id;
  };
  return { db, stats, game, at: (ms) => (t = ms), now: () => t };
}

test("seasons: 6 weeks from Monday 2026-11-30 00:00 CT, DST-aware", () => {
  const s1 = seasonWindow(1);
  assert.equal(iso(s1.startsAt), "2026-11-30T06:00:00.000Z");
  assert.equal(iso(s1.endsAt), "2027-01-11T06:00:00.000Z");
  assert.equal(seasonAt(Date.parse("2027-01-11T05:59:59Z")).season, 1);
  assert.equal(seasonAt(Date.parse("2027-01-11T06:00:00Z")).season, 2);
  assert.equal(iso(seasonWindow(3).endsAt), "2027-04-05T05:00:00.000Z"); // CDT
  assert.equal(seasonAt(Date.parse("2026-11-01T00:00:00Z")).season, 1);
  assert.equal(new Date(seasonWindow(5).startsAt).getUTCDay(), 1);
});

test("match history rows carry class, placement, XP and Caps; backfill fills old rows", () => {
  const w = world();
  w.game({ cls: "tycoon", win: true });
  w.game({ cls: "warlord", death: 4 });
  const g = w.stats.games("u1", { type: "public" }).results;
  assert.equal(g[0].playerClass, "warlord"); assert.equal(g[0].placement, 4); assert.equal(g[0].result, "defeat");
  assert.equal(g[1].playerClass, "tycoon"); assert.equal(g[1].placement, 1);
  assert.ok(g[1].xp > 0); assert.ok(g[1].caps > 0);
  // Simulate a row from before the columns existed, with its stored record.
  const rec = { info: { gameID: "old1", start: 1, duration: 600, config: { gameType: "Public", gameMode: "Free For All" },
    players: [{ clientID: "cx", persistentID: "u1", playerClass: "admiral", stats: { deathPosition: 3 } }], winner: ["player", "zz"] } };
  w.db.prepare("INSERT INTO game_records(id,kind,user_id,size,data,created_at) VALUES ('old1','server',NULL,1,?,1)").run(zlib.gzipSync(JSON.stringify(rec)));
  w.db.prepare(`INSERT INTO game_players(game_id,user_id,client_id,username,game_type,game_mode,mode_key,map,result,start,duration,total_players,xp,xp_before,created_at)
    VALUES ('old1','u1','cx','A','Public','Free For All','Free For All','Europe','defeat',1,600,1,10,0,1)`).run();
  assert.equal(w.stats.backfillClasses(), 1);
  const old = w.db.prepare("SELECT player_class, placement FROM game_players WHERE game_id='old1'").get();
  assert.deepEqual({ ...old }, { player_class: "admiral", placement: 3 });
  assert.equal(w.stats.backfillClasses(), 0);
});

test("summary and mastery count verified games only", () => {
  const w = world();
  for (let i = 0; i < 3; i++) w.game({ cls: "tycoon", win: i === 0 });
  w.game({ cls: "warlord", type: "Private" });
  w.game({ cls: "aviator", sp: true, type: "Singleplayer", win: true });
  const s = w.stats.mastery.summary("u1");
  assert.equal(s.games, 4); assert.equal(s.wins, 1); assert.equal(s.public.games, 3);
  assert.equal(s.favoriteClass, "tycoon");
  const by = Object.fromEntries(s.classes.map((c) => [c.playerClass, c]));
  assert.equal(by.aviator.games, 0); assert.equal(by.aviator.xp, 0);
  assert.equal(by.tycoon.games, 3); assert.ok(by.tycoon.xp > 0);
  assert.equal(by.warlord.games, 1);
});

test("mastery levels unlock titles/borders; selection is validated; userMe shown", () => {
  assert.deepEqual(masteryLevel(0), { level: 0, xp: 0, next: 500, prev: 0 });
  assert.equal(masteryLevel(1500).level, 2);
  assert.equal(masteryLevel(99999).next, null);
  assert.equal(itemInfo("title:tycoon:2"), null);
  assert.equal(itemInfo("border:nope:2"), null);
  const w = world();
  assert.deepEqual(w.stats.mastery.select("u1", { title: "title:tycoon:1" }), { error: "title is locked" });
  assert.deepEqual(w.stats.mastery.select("u1", { title: "border:tycoon:2" }), { error: "unknown title" });
  w.db.prepare("UPDATE game_players SET xp=0").run();
  // Grant mastery XP directly through verified rows (each game's XP is small).
  w.game({ cls: "tycoon", win: true });
  w.db.prepare("UPDATE game_players SET xp=1600 WHERE user_id='u1'").run();
  const id = w.stats.mastery.identity("u1");
  // Achievement titles (achievements.js) unlock alongside; this checks mastery ones.
  const unlocked = id.items.filter((i) => i.unlocked && i.source === "mastery").map((i) => i.id).sort();
  assert.deepEqual(unlocked, ["border:tycoon:2", "title:tycoon:1"]);
  const r = w.stats.mastery.select("u1", { title: "title:tycoon:1", border: "border:tycoon:2" });
  assert.equal(r.selected.title, "title:tycoon:1");
  assert.deepEqual(w.stats.mastery.shown("u1"), { title: "Trader", titleColor: "#f5b82e", border: "#f5b82e" });
  w.stats.mastery.select("u1", { title: null });
  assert.deepEqual(w.stats.mastery.shown("u1"), { title: null, titleColor: null, border: "#f5b82e" });
  // Losing the unlock (e.g. rows removed) hides it instead of showing a locked item.
  w.db.prepare("UPDATE game_players SET xp=0").run();
  assert.equal(w.stats.mastery.shown("u1"), null);
});

test("season Caps: verified play only, balances untouched; top 10 awarded once at season end", () => {
  const w = world();
  for (let i = 1; i <= 12; i++) for (let k = 0; k < i; k++) w.game({ user: `u${i}`, win: k === 0 });
  w.game({ user: "u1", sp: true, type: "Singleplayer", win: true, dur: 3000 });
  const cur = w.stats.seasons.current("u12");
  assert.equal(cur.season, 1); assert.equal(cur.name, "Season 1");
  for (let i = 1; i < cur.top.length; i++) assert.ok(cur.top[i - 1].caps >= cur.top[i].caps);
  // Ties (daily cap) go to whoever reached the total first.
  assert.equal(cur.me.rank, cur.top.findIndex((r) => r.publicId === "pu12") + 1);
  assert.equal(cur.me.caps, cur.top[cur.me.rank - 1].caps);
  const earned = (u) => w.db.prepare("SELECT caps FROM season_caps WHERE season=1 AND user_id=?").get(u)?.caps ?? 0;
  const ledger = (u) => w.db.prepare("SELECT COALESCE(SUM(delta),0) AS s FROM ledger WHERE user_id=? AND currency='soft'").get(u).s;
  // u2 only played verified public games, so season Caps == ledger Caps.
  assert.equal(earned("u2"), ledger("u2"));
  // u1's single-player Caps do not count toward the season.
  assert.ok(ledger("u1") > earned("u1"));
  const bal = w.db.prepare("SELECT id, soft FROM users ORDER BY id").all().map((r) => ({ ...r }));
  assert.deepEqual(w.stats.seasons.settle(), []);
  w.at(Date.parse("2027-01-11T06:00:01Z"));
  assert.deepEqual(w.stats.seasons.settle(), [1]);
  assert.deepEqual(w.stats.seasons.settle(), []);
  const winners = w.db.prepare("SELECT user_id FROM identity_unlocks WHERE item='border:season:1' ORDER BY user_id").all().map((r) => r.user_id);
  assert.equal(winners.length, 10);
  assert.ok(!winners.includes("u1") && !winners.includes("u2"));
  assert.equal(w.db.prepare("SELECT COUNT(*) AS n FROM identity_unlocks WHERE item LIKE '%:season:%'").get().n, 20);
  assert.deepEqual(w.db.prepare("SELECT id, soft FROM users ORDER BY id").all().map((r) => ({ ...r })), bal);
  const s2 = w.stats.seasons.current("u12");
  assert.equal(s2.season, 2); assert.deepEqual(s2.top, []); assert.equal(s2.me.rank, null);
  assert.equal(s2.previous.winners.length, 10);
  assert.ok(w.stats.mastery.identity("u12").items.some((i) => i.id === "title:season:1" && i.unlocked));
  assert.equal(w.stats.mastery.select("u12", { border: "border:season:1" }).selected.border, "border:season:1");
});

test("routes: season, summary, identity (locked pick rejected), userMe identity", async () => {
  const { loadConfig } = await import("../src/config.js");
  const { createApp } = await import("../src/app.js");
  const { loadCatalog } = await import("../src/shop.js");
  const mails = [];
  const cfg = loadConfig({ dbPath: ":memory:", publicBase: "http://shop.test/api-shop", audience: "openlinkd.test",
    siteOrigin: "http://site.test", cookieSecure: false, supporterPlanId: "P-TEST", apiKey: "k" });
  const app = await createApp(cfg, { db: openDb(":memory:"), catalog: loadCatalog(new URL("./cosmetics.fixture.json", import.meta.url)),
    paypal: { configured: false }, log: quiet, mailer: { enabled: true, async send(to, subject, text) { mails.push({ text }); } } });
  const srv = app.server().listen(0);
  await new Promise((r) => srv.once("listening", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (method, path, body, headers = {}) => {
    const r = await fetch(base + path, { method, redirect: "manual", headers: { "Content-Type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body) });
    const t = await r.text();
    return { status: r.status, body: t ? JSON.parse(t) : null };
  };
  try {
    assert.equal((await call("POST", "/auth/register", { email: "m@example.test", username: "Mastery_1", password: "correct horse battery" })).status, 201);
    assert.equal((await call("GET", mails.at(-1).text.match(/(\/auth\/verify\?token=\S+)/)[1])).status, 302);
    const jwt = (await call("POST", "/auth/password/login", { login: "mastery_1", password: "correct horse battery" })).body.jwt;
    const auth = { Authorization: `Bearer ${jwt}` };
    const u = app.db.prepare("SELECT id, public_id FROM users WHERE username_lc='mastery_1'").get();
    const rec = { info: { gameID: "gRoute01", start: Date.now() - 1_300_000, duration: 1200, config: { gameMap: "Europe", gameType: "Public", gameMode: "Free For All" },
      players: [{ clientID: "c1", persistentID: u.id, username: "Mastery_1", playerClass: "admiral" }, { clientID: "c2", username: "X" }], winner: ["player", "c1"] }, turns: [] };
    assert.equal((await call("POST", "/game/gRoute01", rec, { "x-api-key": "k" })).status, 204);
    const season = await call("GET", "/public/season");
    assert.equal(season.status, 200); assert.equal(season.body.top[0].publicId, u.public_id);
    assert.equal((await call("GET", "/users/@me/season")).status, 401);
    const mine = await call("GET", "/users/@me/season", undefined, auth);
    assert.equal(mine.body.me.rank, 1);
    const sum = await call("GET", `/public/player/${u.public_id}/summary`);
    assert.equal(sum.body.games, 1); assert.equal(sum.body.favoriteClass, "admiral");
    assert.equal((await call("GET", "/users/@me/summary", undefined, auth)).body.wins, 1);
    const games = await call("GET", `/public/player/${u.public_id}/games?type=public`);
    assert.equal(games.body.results[0].playerClass, "admiral"); assert.equal(games.body.results[0].placement, 1);
    const locked = await call("POST", "/users/@me/identity", { title: "title:admiral:1" }, auth);
    assert.equal(locked.status, 400); assert.equal(locked.body.error, "title is locked");
    app.db.prepare("UPDATE game_players SET xp=600").run();
    const ok = await call("POST", "/users/@me/identity", { title: "title:admiral:1" }, auth);
    assert.equal(ok.status, 200); assert.equal(ok.body.selected.title, "title:admiral:1");
    assert.equal((await call("POST", "/users/@me/identity", { title: 5 }, auth)).status, 400);
    const me = await call("GET", "/users/@me", undefined, auth);
    assert.deepEqual(me.body.player.identity, { title: "Navigator", titleColor: "#3b82f6", border: null });
  } finally { srv.close(); }
});
