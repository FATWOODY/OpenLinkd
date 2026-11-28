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
    const token = t.mails.at(-1).text.match(/#token-login=(\S+)/)[1];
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
    assert.deepEqual((await t.call("GET", "/friends/requests")).body, { incoming: [], outgoing: [] });
    assert.equal((await t.call("POST", "/matchmaking/checkin", {})).status, 401);
    assert.equal((await t.call("POST", "/matchmaking/checkin", {}, { "x-api-key": "k" })).body.assignment, null);
    assert.deepEqual((await t.call("POST", "/custom_tribes", { players: [] }, { "x-api-key": "k" })).body, { tribes: [] });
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
});
