import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";
import { createApp } from "../src/app.js";
import { openDb } from "../src/db.js";
import { loadCatalog } from "../src/shop.js";

const catalog = loadCatalog(new URL("./cosmetics.fixture.json", import.meta.url));
const quiet = { info() {}, warn() {}, error() {} };

function mockPayPal() {
  const orders = new Map(); const subs = new Map(); let n = 0;
  const pp = {
    configured: true, verifyOk: true, calls: [],
    async createOrder({ usdCents, customId }) {
      const id = `ORDER${++n}`;
      orders.set(id, { id, status: "CREATED", purchase_units: [{ custom_id: customId, amount: { currency_code: "USD", value: (usdCents / 100).toFixed(2) } }] });
      return { ok: true, status: 201, json: { id } };
    },
    async captureOrder(id) {
      pp.calls.push(["capture", id]);
      const o = orders.get(id); if (!o) return { ok: false, status: 404 };
      if (o.status === "COMPLETED") return { ok: false, status: 422, json: { name: "UNPROCESSABLE_ENTITY" } };
      o.status = "COMPLETED";
      o.purchase_units[0].payments = { captures: [{ id: `CAP-${id}`, status: "COMPLETED", amount: o.purchase_units[0].amount }] };
      return { ok: true, status: 201, json: o };
    },
    async getOrder(id) { const o = orders.get(id); return o ? { ok: true, status: 200, json: o } : { ok: false, status: 404 }; },
    async getSubscription(id) { const s = subs.get(id); return s ? { ok: true, status: 200, json: s } : { ok: false, status: 404 }; },
    async verifyWebhook() { return pp.verifyOk; },
    orders, subs,
  };
  return pp;
}

async function setup(over = {}) {
  const mails = [];
  const cfg = loadConfig({ dbPath: ":memory:", publicBase: "http://shop.test/api-shop", audience: "openlinkd.test",
    siteOrigin: "http://site.test", cookieSecure: false, supporterPlanId: "P-TEST", ...over });
  const paypal = mockPayPal();
  const app = await createApp(cfg, { db: openDb(":memory:"), catalog, paypal, log: quiet,
    mailer: { enabled: true, async send(to, subject, text) { mails.push({ to, subject, text }); } } });
  const srv = app.server().listen(0);
  await new Promise((r) => srv.once("listening", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  let cookie = "";
  const call = async (method, path, body, headers = {}) => {
    const r = await fetch(base + path, { method, redirect: "manual",
      headers: { "Content-Type": "application/json", ...(cookie ? { cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = r.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
    const t = await r.text();
    return { status: r.status, body: t ? JSON.parse(t) : null, headers: r.headers };
  };
  return { app, srv, call, mails, paypal, cfg, setCookie: (c) => (cookie = c) };
}

async function registerAndVerify(t, email = "pilot@example.test", username = "Pilot_One") {
  const r = await t.call("POST", "/auth/register", { email, username, password: "correct horse battery" });
  assert.equal(r.status, 201);
  const link = t.mails.at(-1).text.match(/(\/auth\/verify\?token=\S+)/)[1];
  const v = await t.call("GET", link);
  assert.equal(v.status, 302);
  const login = await t.call("POST", "/auth/password/login", { login: username.toLowerCase(), password: "correct horse battery" });
  assert.equal(login.status, 200);
  return login.body.jwt;
}

test("registration: unique case-insensitive username/email, verification required, login", async () => {
  const t = await setup();
  try {
    const r1 = await t.call("POST", "/auth/register", { email: "a@example.test", username: "Ace", password: "longenough1" });
    assert.equal(r1.status, 201); assert.equal(r1.body.status, "verification_sent");
    assert.equal((await t.call("POST", "/auth/register", { email: "b@example.test", username: "ACE", password: "longenough1" })).body.code, "username_taken");
    assert.equal((await t.call("POST", "/auth/register", { email: "A@Example.test", username: "Bee", password: "longenough1" })).body.code, "email_exists");
    assert.equal((await t.call("POST", "/auth/register", { email: "c@example.test", username: "x", password: "longenough1" })).body.code, "invalid_username");
    assert.equal((await t.call("POST", "/auth/register", { email: "c@example.test", username: "Cee", password: "short" })).body.code, "weak_password");
    assert.equal((await t.call("POST", "/auth/password/login", { login: "ace", password: "longenough1" })).body.code, "email_unverified");
    assert.equal((await t.call("POST", "/auth/password/login", { login: "ace", password: "wrong-password" })).status, 401);
  } finally { t.srv.close(); }
});

test("JWT works with JWKS and /users/@me matches expected shape", async () => {
  const t = await setup();
  try {
    const jwt = await registerAndVerify(t);
    const jwks = await t.call("GET", "/.well-known/jwks.json");
    assert.equal(jwks.body.keys[0].crv, "Ed25519");
    const me = await t.call("GET", "/users/@me", undefined, { authorization: `Bearer ${jwt}` });
    assert.equal(me.status, 200);
    assert.equal(me.body.player.usernameBase, "Pilot_One");
    assert.match(me.body.player.username, /^Pilot_One\.\d{4}$/);
    assert.equal(me.body.player.usernameStatus, "unclaimed");
    assert.deepEqual(me.body.player.currency, { soft: 0, hard: 0 });
    assert.equal((await t.call("GET", "/users/@me", undefined, { authorization: "Bearer junk" })).status, 401);
    // refresh via cookie
    const rf = await t.call("POST", "/auth/refresh");
    assert.equal(rf.status, 200); assert.ok(rf.body.jwt);
    await t.call("POST", "/auth/logout");
    { const r = await t.call("POST", "/auth/refresh"); assert.equal(r.status, 200); assert.equal(r.body.jwt, null); }
  } finally { t.srv.close(); }
});

test("magic link: single use, no enumeration, rate limited", async () => {
  const t = await setup();
  try {
    await registerAndVerify(t, "m@example.test", "Magic");
    t.setCookie("");
    const before = t.mails.length;
    assert.equal((await t.call("POST", "/auth/magic-link", { email: "nobody@example.test" })).status, 200);
    assert.equal(t.mails.length, before);
    assert.equal((await t.call("POST", "/auth/magic-link", { email: "M@example.test" })).status, 200);
    const token = t.mails.at(-1).text.match(/#token-login\?token-login=(\S+)/)[1];
    const ok = await t.call("GET", `/auth/login/token?login-token=${token}`);
    assert.equal(ok.status, 200); assert.equal(ok.body.email, "m@example.test");
    assert.equal((await t.call("GET", `/auth/login/token?login-token=${token}`)).body.code, "consumed");
    await t.call("POST", "/auth/magic-link", { email: "m@example.test" });
    await t.call("POST", "/auth/magic-link", { email: "m@example.test" });
    assert.equal((await t.call("POST", "/auth/magic-link", { email: "m@example.test" })).status, 429);
  } finally { t.srv.close(); }
});

test("login brute force is rate limited", async () => {
  const t = await setup();
  try {
    let last;
    for (let i = 0; i < 9; i++) last = await t.call("POST", "/auth/password/login", { login: "victim", password: "nope-nope-nope" });
    assert.equal(last.status, 429);
  } finally { t.srv.close(); }
});

test("PayPal order → capture credits Plutonium exactly once; buy cosmetic and pack", async () => {
  const t = await setup();
  try {
    const jwt = await registerAndVerify(t);
    const H = { authorization: `Bearer ${jwt}` };
    const o = await t.call("POST", "/payments/paypal/order", { kind: "currency_pack", packName: "surge" }, H);
    assert.equal(o.status, 200); assert.equal(o.body.amountHard, 800); assert.equal(o.body.usdCents, 1999);
    const c1 = await t.call("POST", "/payments/paypal/capture", { orderId: o.body.orderId }, H);
    assert.equal(c1.body.status, "settled"); assert.equal(c1.body.balance, 800);
    const c2 = await t.call("POST", "/payments/paypal/capture", { orderId: o.body.orderId }, H);
    assert.equal(c2.body.balance, 800, "replayed capture must not double-credit");
    // webhook for the same capture is also a no-op
    const wh = await t.call("POST", "/payments/paypal/webhook", { id: "WH-1", event_type: "PAYMENT.CAPTURE.COMPLETED",
      resource: { supplementary_data: { related_ids: { order_id: o.body.orderId } } } });
    assert.equal(wh.status, 200);
    let me = await t.call("GET", "/users/@me", undefined, H);
    assert.equal(me.body.player.currency.hard, 800);
    // custom amount: 20 Pu per $1
    const oc = await t.call("POST", "/payments/paypal/order", { kind: "custom_currency", hardAmount: 140 }, H);
    assert.equal(oc.body.usdCents, 700);
    assert.equal((await t.call("POST", "/payments/paypal/order", { kind: "custom_currency", hardAmount: 5000 }, H)).status, 400);
    // spend
    const buy = await t.call("POST", "/shop/purchase", { cosmeticType: "pattern", cosmeticName: "argyle", currencyType: "hard", colorPaletteName: catalog.patterns.argyle.colorPalettes[0].name }, H);
    assert.equal(buy.status, 200); assert.equal(buy.body.amount, String(catalog.patterns.argyle.priceHard));
    assert.equal((await t.call("POST", "/shop/purchase", { cosmeticType: "pattern", cosmeticName: "argyle", currencyType: "hard", colorPaletteName: catalog.patterns.argyle.colorPalettes[0].name }, H)).status, 409);
    assert.equal((await t.call("POST", "/shop/purchase", { cosmeticType: "pattern", cosmeticName: "supporter_sigil", currencyType: "hard" }, H)).body.reason, "Item not for sale");
    const pk = await t.call("POST", "/shop/purchase/pack", { packName: "starter_kit" }, H);
    assert.equal(pk.status, 200); assert.ok(pk.body.flareNames.includes("flag:sea_lords"));
    me = await t.call("GET", "/users/@me", undefined, H);
    assert.equal(me.body.player.currency.hard, 800 - catalog.patterns.argyle.priceHard - catalog.packs.starter_kit.priceHard);
    const big = await t.call("POST", "/shop/purchase/pack", { packName: "golden_empire" }, H);
    assert.equal(big.status, 400); assert.equal(big.body.reason, "Insufficient balance");
  } finally { t.srv.close(); }
});

test("webhook with a bad signature is rejected; amount mismatch is not credited", async () => {
  const t = await setup();
  try {
    const jwt = await registerAndVerify(t);
    const H = { authorization: `Bearer ${jwt}` };
    t.paypal.verifyOk = false;
    assert.equal((await t.call("POST", "/payments/paypal/webhook", { id: "X", event_type: "PAYMENT.CAPTURE.COMPLETED", resource: {} })).status, 400);
    const o = await t.call("POST", "/payments/paypal/order", { kind: "currency_pack", packName: "spark" }, H);
    t.paypal.orders.get(o.body.orderId).purchase_units[0].amount.value = "0.01";
    const c = await t.call("POST", "/payments/paypal/capture", { orderId: o.body.orderId }, H);
    assert.equal(c.status, 409);
    const me = await t.call("GET", "/users/@me", undefined, H);
    assert.equal(me.body.player.currency.hard, 0);
  } finally { t.srv.close(); }
});

test("supporter subscription: verified name, exclusive flares, monthly stipend once per cycle", async () => {
  const t = await setup();
  try {
    const jwt = await registerAndVerify(t);
    const H = { authorization: `Bearer ${jwt}` };
    const userId = t.app.db.prepare("SELECT public_id FROM users").get().public_id; // browser sends the public id
    const sub = { id: "I-SUB1", plan_id: "P-TEST", custom_id: userId, status: "ACTIVE",
      billing_info: { next_billing_time: new Date(Date.now() + 30 * 86400e3).toISOString(),
        cycle_executions: [{ tenure_type: "REGULAR", cycles_completed: 1 }] } };
    t.paypal.subs.set(sub.id, sub);
    assert.equal((await t.call("POST", "/payments/paypal/subscription/confirm", { subscriptionId: "I-SUB1" }, H)).status, 200);
    await t.call("POST", "/payments/paypal/subscription/confirm", { subscriptionId: "I-SUB1" }, H);
    let me = await t.call("GET", "/users/@me", undefined, H);
    assert.equal(me.body.player.usernameStatus, "premium");
    assert.equal(me.body.player.username, "Pilot_One");
    assert.ok(me.body.player.flares.includes("pattern:supporter_sigil:ol_royal"));
    assert.equal(me.body.player.currency.hard, 300);
    sub.billing_info.cycle_executions[0].cycles_completed = 2;
    await t.call("POST", "/payments/paypal/webhook", { id: "WH-S2", event_type: "PAYMENT.SALE.COMPLETED", resource: { billing_agreement_id: "I-SUB1" } });
    me = await t.call("GET", "/users/@me", undefined, H);
    assert.equal(me.body.player.currency.hard, 600);
    sub.status = "EXPIRED";
    await t.call("POST", "/payments/paypal/webhook", { id: "WH-S3", event_type: "BILLING.SUBSCRIPTION.EXPIRED", resource: { id: "I-SUB1" } });
    me = await t.call("GET", "/users/@me", undefined, H);
    assert.equal(me.body.player.usernameStatus, "unclaimed");
    assert.ok(!me.body.player.flares.includes("pattern:supporter_sigil:ol_royal"));
    // someone else's subscription id cannot be claimed
    t.paypal.subs.set("I-OTHER", { ...sub, id: "I-OTHER", custom_id: "someone-else", status: "ACTIVE" });
    assert.equal((await t.call("POST", "/payments/paypal/subscription/confirm", { subscriptionId: "I-OTHER" }, H)).status, 400);
  } finally { t.srv.close(); }
});

test("login lockout is per IP: another address can still sign in", async () => {
  const t = await setup();
  try {
    await registerAndVerify(t, "v@example.test", "Victim");
    for (let i = 0; i < 9; i++) await t.call("POST", "/auth/password/login", { login: "victim", password: "nope-nope-nope" }, { "cf-connecting-ip": "203.0.113.9" });
    const ok = await t.call("POST", "/auth/password/login", { login: "victim", password: "correct horse battery" }, { "cf-connecting-ip": "198.51.100.7" });
    assert.equal(ok.status, 200);
  } finally { t.srv.close(); }
});

test("register reports a failed verification email and frees the name", async () => {
  const cfg = loadConfig({ dbPath: ":memory:", publicBase: "http://shop.test/api-shop", audience: "openlinkd.test", siteOrigin: "http://site.test", cookieSecure: false });
  let fail = true;
  const app = await createApp(cfg, { db: openDb(":memory:"), catalog, paypal: mockPayPal(), log: quiet,
    mailer: { enabled: true, async send() { if (fail) throw new Error("smtp down"); } } });
  const srv = app.server().listen(0); await new Promise((r) => srv.once("listening", r));
  const post = (b) => fetch(`http://127.0.0.1:${srv.address().port}/auth/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
  try {
    const r = await post({ email: "m@example.test", username: "Mailless", password: "longenough1" });
    assert.equal(r.status, 503); assert.equal((await r.json()).code, "email_failed");
    fail = false;
    const r2 = await post({ email: "m@example.test", username: "Mailless", password: "longenough1" });
    assert.equal(r2.status, 201);
  } finally { srv.close(); }
});

test("stub routes and game records", async () => {
  const t = await setup({ apiKey: "k", checkinHoldMs: 1, newsPath: new URL("../../resources/news.json", import.meta.url).pathname });
  try {
    assert.deepEqual((await t.call("GET", "/cluster.json")).body, { servers: {} });
    assert.ok(Array.isArray((await t.call("GET", "/news.json")).body));
    assert.equal((await t.call("GET", "/friends/requests")).status, 401); // real since phase 3 (social.test.js)
    assert.equal((await t.call("POST", "/matchmaking/checkin", {})).status, 401);
    assert.equal((await t.call("POST", "/matchmaking/checkin", {}, { "x-api-key": "k" })).body.assignment, null);
    assert.deepEqual((await t.call("POST", "/custom_tribes", { players: [] }, { "x-api-key": "k" })).body, { tribes: [] });
    assert.equal((await t.call("POST", "/join_verify", { username: "Ada", clanTag: "OK" })).status, 401);
    assert.deepEqual((await t.call("POST", "/join_verify", { username: "Ada", clanTag: "OK", token: "tok" }, { "x-api-key": "k" })).body,
      { status: "approved", username: "Ada", clanTag: "OK" });
    assert.deepEqual((await t.call("POST", "/join_verify", { username: "Ada", token: null }, { "x-api-key": "k" })).body,
      { status: "approved", username: "Ada", clanTag: null });
    assert.equal((await t.call("GET", "/game/abcdEFGH")).status, 404);
    const rec = { info: { gameID: "abcdEFGH" }, turns: [] };
    assert.equal((await t.call("POST", "/game/abcdEFGH", rec)).status, 401);
    assert.equal((await t.call("POST", "/game/abcdEFGH", rec, { "x-api-key": "k" })).status, 204);
    assert.equal((await t.call("POST", "/game/abcdEFGH", rec, { "x-api-key": "k" })).status, 409);
    assert.deepEqual((await t.call("GET", "/game/abcdEFGH")).body, rec);
    const jwt = await registerAndVerify(t);
    const sp = await t.call("POST", "/archive_singleplayer_game", { info: { gameID: "spGame01" }, turns: [] }, { Authorization: `Bearer ${jwt}` });
    assert.equal(sp.status, 204);
    assert.equal((await t.call("GET", "/game/spGame01")).status, 200);
  } finally { t.srv.close(); }

test("join_verify siteverify uses the secret when configured", async () => {
  const calls = [];
  const fetchFn = async (url, opts) => {
    calls.push({ url, body: String(opts.body) });
    if (String(opts.body).includes("badtok")) {
      return { ok: true, status: 200, json: async () => ({ success: false, "error-codes": ["invalid-input-response"] }) };
    }
    if (String(opts.body).includes("boom")) throw new Error("network");
    return { ok: true, status: 200, json: async () => ({ success: true }) };
  };
  const cfg = loadConfig({ dbPath: ":memory:", publicBase: "http://shop.test/api-shop", audience: "openlinkd.test",
    siteOrigin: "http://site.test", cookieSecure: false, apiKey: "k", turnstileSecret: "sec" });
  const app = await createApp(cfg, { db: openDb(":memory:"), catalog, log: quiet, fetch: fetchFn,
    mailer: { enabled: false, async send() {} } });
  const srv = app.server().listen(0);
  await new Promise((r) => srv.once("listening", r));
  const call = (token) => fetch(`http://127.0.0.1:${srv.address().port}/join_verify`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-api-key": "k" },
    body: JSON.stringify({ username: "Ada", token, ip: "1.2.3.4" }),
  }).then(async (r) => ({ status: r.status, body: await r.json() }));
  try {
    assert.deepEqual((await call("oktok")).body, { status: "approved", username: "Ada", clanTag: null });
    const rej = await call("badtok");
    assert.equal(rej.body.status, "rejected");
    assert.deepEqual(rej.body.errorCodes, ["invalid-input-response"]);
    assert.equal((await call("boom")).body.status, "error");
    assert.deepEqual((await call(null)).body, { status: "approved", username: "Ada", clanTag: null });
    assert.equal(calls.length, 3);
    assert.ok(calls.every((c) => c.url.includes("challenges.cloudflare.com/turnstile/v0/siteverify")));
  } finally { srv.close(); }
});
});

test("stats: game records attribute to accounts; profile, history, leaderboard, XP, rating", async () => {
  const t = await setup({ apiKey: "k" });
  try {
    const jwt = await registerAndVerify(t);
    const jwt2 = await registerAndVerify(t, "two@example.test", "Second_Pl");
    const uid = t.app.db.prepare("SELECT id, public_id FROM users WHERE username_lc='pilot_one'").get();
    const uid2 = t.app.db.prepare("SELECT id, public_id FROM users WHERE username_lc='second_pl'").get();
    const auth = { Authorization: `Bearer ${jwt}` };
    const start = Date.parse("2026-11-27T20:00:00Z");
    const ffa = (id, winnerClient, offset) => ({
      info: {
        gameID: id, start: start + offset, end: start + offset + 600_000, duration: 600, num_turns: 100,
        config: { gameMap: "Europe", gameType: "Public", gameMode: "Free For All", difficulty: "Medium" },
        players: [
          { clientID: "c1", username: "Pilot_One", clanTag: null, persistentID: uid.id, stats: {} },
          { clientID: "c2", username: "Second_Pl", clanTag: null, persistentID: uid2.id, stats: {} },
          { clientID: "c3", username: "AnonGuest", clanTag: null, persistentID: "4199839e-67ad-4760-b8cb-e4948fe4c02d", stats: {} },
        ],
        winner: winnerClient ? ["player", winnerClient] : undefined,
      }, version: "v0.0.2", turns: [],
    });
    const ffaGames = [["gFfa0001", "c1"], ["gFfa0002", "c1"], ["gFfa0003", "c2"], ["gFfa0004", "c1"], ["gFfa0005", null]];
    for (const [i, [id, w]] of ffaGames.entries()) {
      assert.equal((await t.call("POST", `/game/${id}`, ffa(id, w, i * 1_000_000), { "x-api-key": "k" })).status, 204);
    }
    // A team game the second player's team won.
    const team = { info: { gameID: "gTeam001", start: start + 9e6, end: start + 9e6 + 300_000, duration: 300, num_turns: 50,
      config: { gameMap: "Mars", gameType: "Public", gameMode: "Team", playerTeams: 2, difficulty: "Medium" },
      players: [
        { clientID: "c1", username: "Pilot_One", persistentID: uid.id, team: "Red", stats: {} },
        { clientID: "c2", username: "Second_Pl", persistentID: uid2.id, team: "Blue", stats: {} },
      ], winner: ["team", "Blue", "c2"] }, version: "v0.0.2", turns: [] };
    assert.equal((await t.call("POST", "/game/gTeam001", team, { "x-api-key": "k" })).status, 204);
    // Single-player: attributed to the uploader.
    const sp = { info: { gameID: "gSolo001", start: start + 1e7, end: start + 1e7 + 120_000, duration: 120,
      config: { gameMap: "Asia", gameType: "Singleplayer", gameMode: "Free For All", difficulty: "Hard" },
      players: [{ clientID: "s1", username: "Pilot_One", persistentID: null, stats: {} }], winner: ["player", "s1"] }, version: "v0.0.2", turns: [] };
    assert.equal((await t.call("POST", "/archive_singleplayer_game", sp, auth)).status, 204);

    const prof = await t.call("GET", `/public/player/${uid.public_id}`);
    assert.equal(prof.status, 200);
    assert.equal(prof.body.username, "Pilot_One");
    assert.deepEqual(prof.body.stats.Public["Free For All"].Medium, { wins: "3", losses: "1", total: "5", stats: {} });
    assert.deepEqual(prof.body.stats.Public.Team.Medium, { wins: "0", losses: "1", total: "1", stats: {} });
    assert.deepEqual(prof.body.stats.Singleplayer["Free For All"].Hard, { wins: "1", losses: "0", total: "1", stats: {} });
    assert.equal(prof.body.stats.recent.all.games, 7);
    assert.equal((await t.call("GET", "/public/player/nobody00")).status, 404);
    assert.equal((await t.call("GET", `/player/${uid.public_id}`)).status, 401);
    assert.equal((await t.call("GET", `/player/${uid.public_id}`, undefined, auth)).body.stats.recent.all.wins, 4);

    const h1 = await t.call("GET", `/public/player/${uid.public_id}/games`);
    assert.equal(h1.body.results.length, 7);
    assert.equal(h1.body.results[0].gameId, "gSolo001");
    assert.equal(h1.body.results[0].result, "victory");
    assert.equal(h1.body.results.find((g) => g.gameId === "gFfa0005").result, "incomplete");
    assert.equal(h1.body.nextCursor, null);
    const team1 = await t.call("GET", `/public/player/${uid.public_id}/games?filter=team`);
    assert.deepEqual(team1.body.results.map((g) => [g.gameId, g.playerTeams, g.result]), [["gTeam001", "2", "defeat"]]);
    assert.equal((await t.call("GET", `/public/player/${uid.public_id}/games?type=singleplayer`)).body.results.length, 1);

    const lb = await t.call("GET", "/leaderboard/ranked?page=1");
    assert.equal(lb.status, 200);
    assert.deepEqual(lb.body["1v1"].map((r) => [r.public_id, r.wins, r.total]), [[uid.public_id, 3, 6], [uid2.public_id, 2, 6]]);
    // The "ffa" slot is the Ranked board now: casual games never reach it.
    assert.deepEqual(lb.body.ffa, []);
    assert.equal(lb.body.ffaSeason.number, 1);
    assert.deepEqual(lb.body["2v2"], []);
    assert.match((await t.call("GET", "/leaderboard/ranked?page=99")).body.message, /^Page must be between \d+ and \d+$/);

    // XP: 10 min public FFA win = 25 + 50 + 100.
    const xp = await t.call("GET", "/users/@me/xp/gFfa0001", undefined, auth);
    assert.equal(xp.status, 200);
    assert.equal(xp.body.eligible, true);
    assert.equal(xp.body.breakdown.total, 175);
    assert.deepEqual(xp.body.before, { prestige: 0, level: 1, xpInLevel: 0, xpForNext: 100 });
    assert.equal(xp.body.after.level, 2);
    assert.equal((await t.call("GET", "/users/@me/xp/unknown01", undefined, auth)).status, 404);
    const me = await t.call("GET", "/users/@me", undefined, auth);
    // 3 wins 175, 1 loss 75, 1 incomplete 75, team loss 25+25=50, solo win (25+10+100)/2=67
    assert.equal(me.body.player.progress.lifetimeXp, 175 * 3 + 75 + 75 + 50 + 67);
    const pp = await t.call("GET", `/public/player/${uid.public_id}/progress`);
    assert.equal(pp.body.lifetimeXp, me.body.player.progress.lifetimeXp);
    assert.equal((await t.call("GET", "/public/progression/config")).body.levels.length, 100);
    assert.equal((await t.call("POST", "/users/@me/prestige", undefined, auth)).status, 409);

    // Casual FFA games still keep their Elo in the DB, but the per-game rating answer is Ranked only.
    assert.equal((await t.call("GET", "/users/@me/ffa_rating/gFfa0001", undefined, auth)).status, 404);
    assert.ok(t.app.db.prepare("SELECT rating_after FROM game_players WHERE game_id='gFfa0004' AND user_id=?").get(uid.id).rating_after > 1000);

    // Guests may not take a registered name (asked by the game server).
    assert.equal((await t.call("GET", "/internal/username-taken?name=PILOT_ONE")).status, 401);
    assert.equal((await t.call("GET", "/internal/username-taken?name=PILOT_ONE", undefined, { "x-api-key": "k" })).body.taken, true);
    assert.equal((await t.call("GET", "/internal/username-taken?name=AnonOtter3", undefined, { "x-api-key": "k" })).body.taken, false);
    void jwt2;
  } finally { t.srv.close(); }
});

test("stats: backfill attributes stored records on startup", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  void DatabaseSync;
  const zlib = await import("node:zlib");
  const db = openDb(":memory:");
  const cfg = loadConfig({ dbPath: ":memory:", publicBase: "http://shop.test/api-shop", audience: "openlinkd.test", cookieSecure: false });
  db.prepare("INSERT INTO users(id,public_id,username,username_lc,discriminator,email,email_lc,email_verified_at,pw_hash,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .run("11111111-2222-3333-4444-555555555555", "pubAAAA1", "Old_Timer", "old_timer", "0001", "o@example.test", "o@example.test", 1, "x", 1);
  const rec = { info: { gameID: "gOld0001", start: 1, end: 400_001, duration: 400, config: { gameType: "Public", gameMode: "Team", playerTeams: "Humans Vs Nations" },
    players: [{ clientID: "a", username: "Old_Timer", persistentID: "11111111-2222-3333-4444-555555555555", team: "Humans" }], winner: ["team", "Humans", "a"] } };
  const gz = zlib.gzipSync(JSON.stringify(rec));
  db.prepare("INSERT INTO game_records(id,kind,user_id,size,data,created_at) VALUES (?,?,?,?,?,?)").run("gOld0001", "multiplayer", null, gz.length, gz, 1);
  const app = await createApp(cfg, { db, catalog, log: quiet, paypal: mockPayPal(), mailer: { enabled: true, async send() {} } });
  const tree = app.stats.statsTree("11111111-2222-3333-4444-555555555555");
  assert.deepEqual(tree.Public["Humans Vs Nations"].Medium, { wins: "1", losses: "0", total: "1", stats: {} });
  assert.deepEqual(app.stats.backfill(), { records: 0, attributed: 0 });
});

test("password reset: generic response, single use, verifies email, new password works", async () => {
  const t = await setup();
  try {
    const r1 = await t.call("POST", "/auth/register", { email: "reset@example.test", username: "ResetMe", password: "old-password-1" });
    assert.equal(r1.status, 201);
    assert.equal(r1.body.status, "verification_sent");
    assert.equal((await t.call("POST", "/auth/password/login", { login: "resetme", password: "old-password-1" })).body.code, "email_unverified");

    const before = t.mails.length;
    const unknown = await t.call("POST", "/auth/password/forgot", { login: "nobody@example.test" });
    assert.equal(unknown.status, 200);
    assert.equal(unknown.body.status, "ok");
    assert.equal(t.mails.length, before, "unknown addresses must not send mail");

    assert.equal((await t.call("POST", "/auth/password/forgot", { login: "ResetMe" })).status, 200);
    assert.equal(t.mails.length, before + 1);
    const firstToken = t.mails.at(-1).text.match(/#reset-password\?token=(\S+)/)[1];
    assert.equal(t.mails.at(-1).subject, "Reset your OPENLINKD password");
    assert.match(t.mails.at(-1).text, /expires in 1 hour/);

    // A later request invalidates earlier unused reset tokens. Email lookup is case-insensitive.
    assert.equal((await t.call("POST", "/auth/password/forgot", { login: "RESET@example.test" })).status, 200);
    assert.equal(t.mails.length, before + 2);
    const token = t.mails.at(-1).text.match(/#reset-password\?token=(\S+)/)[1];
    assert.equal((await t.call("POST", "/auth/password/reset", { token: firstToken, password: "brand-new-password" })).body.code, "consumed");

    assert.equal((await t.call("POST", "/auth/password/reset", { token, password: "short" })).body.code, "weak_password");
    const ok = await t.call("POST", "/auth/password/reset", { token, password: "brand-new-password" });
    assert.equal(ok.status, 200);
    assert.ok(ok.body.jwt);

    assert.equal((await t.call("POST", "/auth/password/reset", { token, password: "another-password1" })).body.code, "consumed");

    t.setCookie("");
    assert.equal((await t.call("POST", "/auth/password/login", { login: "resetme", password: "old-password-1" })).status, 401);
    const login = await t.call("POST", "/auth/password/login", { login: "reset@example.test", password: "brand-new-password" });
    assert.equal(login.status, 200);
    assert.ok(login.body.jwt);
  } finally { t.srv.close(); }
});

test("password reset revokes existing sessions and is rate limited like register", async () => {
  const t = await setup();
  try {
    await registerAndVerify(t, "sess@example.test", "SessUser");
    const login = await t.call("POST", "/auth/password/login", { login: "sessuser", password: "correct horse battery" });
    assert.equal(login.status, 200);
    const oldCookie = (login.headers.get("set-cookie") ?? "").split(";")[0];
    assert.ok(oldCookie);
    assert.ok((await t.call("POST", "/auth/refresh")).body.jwt);

    t.setCookie("");
    assert.equal((await t.call("POST", "/auth/password/forgot", { login: "sess@example.test" })).status, 200);
    const token = t.mails.at(-1).text.match(/#reset-password\?token=(\S+)/)[1];
    const reset = await t.call("POST", "/auth/password/reset", { token, password: "brand-new-password" });
    assert.equal(reset.status, 200);
    assert.ok(reset.body.jwt);

    t.setCookie(oldCookie);
    const stale = await t.call("POST", "/auth/refresh");
    assert.equal(stale.status, 200);
    assert.equal(stale.body.jwt, null);

    t.setCookie("");
    assert.equal((await t.call("POST", "/auth/password/login", { login: "sessuser", password: "correct horse battery" })).status, 401);
    const again = await t.call("POST", "/auth/password/login", { login: "sessuser", password: "brand-new-password" });
    assert.equal(again.status, 200);

    // Rate limit matches register: 5 per IP per hour (unknown addresses still count).
    let last;
    for (let i = 0; i < 6; i++) last = await t.call("POST", "/auth/password/forgot", { login: "rate@example.test" }, { "cf-connecting-ip": "203.0.113.40" });
    assert.equal(last.status, 429);
  } finally { t.srv.close(); }
});
