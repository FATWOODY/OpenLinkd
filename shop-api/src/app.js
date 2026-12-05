import crypto from "node:crypto";
import http from "node:http";
import fs from "node:fs";
import zlib from "node:zlib";
import { applyLedger, openDb, tx } from "./db.js";
import {
  EMAIL_RE, PASSWORD_MIN, USERNAME_RE, hashPassword, loadSigningKey, newPublicId, newToken, sha256,
  signAccessToken, verifyAccessToken, verifyDummy, verifyPassword,
} from "./auth.js";
import { createMailer } from "./mail.js";
import { PayPal, completedCapture } from "./paypal.js";
import { RateLimiter } from "./ratelimit.js";
import { loadCatalog, ownedFlares, purchasePack, purchaseSingle, quote } from "./shop.js";
import { createStats } from "./stats.js";
import { createSocial } from "./social.js";
import { createClanWars } from "./clanwars.js";
import { createReplays } from "./replays.js";
import { CHAT, createChat, validRoom } from "./chat.js";

const SUPPORTER_FLARES = ["pattern:supporter_sigil:ol_royal", "pattern:supporter_sigil:ol_neon"];
const DAY = 86_400_000;

export async function createApp(cfg, deps = {}) {
  const log = deps.log ?? { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a), error: (...a) => console.error(...a) };
  const db = deps.db ?? openDb(cfg.dbPath);
  const keys = await loadSigningKey(db);
  const catalog = deps.catalog ?? loadCatalog(cfg.catalogPath);
  const mailer = deps.mailer ?? createMailer(cfg, log);
  const paypal = deps.paypal ?? new PayPal(cfg, deps.fetch);
  const rl = deps.rateLimiter ?? new RateLimiter();
  const now = deps.now ?? (() => Date.now());
  const stats = createStats(db, { now, log });
  const chat = createChat(db, { now });
  const social = createSocial(db, { now });
  // OPENLINKD clan treasury and clan wars (clanwars.js).
  const clanWars = createClanWars(db, { now, applyLedger, achievements: stats.achievements, social });
  // OPENLINKD phase 4: public recent replays list (replays.js).
  const replays = createReplays(db, { now });
  try { const n = replays.backfill(); if (n) log.info("replay index backfilled", n); } catch (e) { log.error("replay backfill", e.stack ?? e); }
  try {
    const b = stats.backfill();
    if (b.records) log.info("stats backfill", JSON.stringify(b));
    const c = stats.backfillClasses();
    if (c) log.info("class backfill", c);
    const a = stats.backfillAchievements();
    if (a.facts || a.awarded || a.eventPaid) log.info("achievements backfill", JSON.stringify(a));
  } catch (e) { log.error("stats backfill", e.stack ?? e); }
  // OPENLINKD seasons: award finished seasons' top 10 at startup and hourly
  // (idempotent; GET /public/season also settles first).
  const settleSeasons = () => {
    try { const s = stats.seasons.settle(); if (s.length) log.info("seasons settled", JSON.stringify(s)); } catch (e) { log.error("seasons settle", e.stack ?? e); }
  };
  settleSeasons();
  const seasonTimer = setInterval(settleSeasons, 3_600_000);
  seasonTimer.unref?.();
  // OPENLINKD weekly tournament results (final Saturday 11 PM CT) and bounty
  // expiry refunds: every 5 minutes (idempotent; the GET routes settle too).
  const settleWeekly = () => {
    try { const t = stats.tournaments.settle(); if (t.length) log.info("tournaments settled", JSON.stringify(t)); } catch (e) { log.error("tournament settle", e.stack ?? e); }
    try { const n = stats.bounties.expire(); if (n) log.info("bounties refunded", n); } catch (e) { log.error("bounty expire", e.stack ?? e); }
    try { const w = clanWars.expire(); if (w.length) log.info("clan wars closed", JSON.stringify(w)); } catch (e) { log.error("clan wars", e.stack ?? e); }
  };
  settleWeekly();
  const weeklyTimer = setInterval(settleWeekly, 300_000);
  weeklyTimer.unref?.();

  // ------------------------------------------------------------------ helpers
  const json = (res, status, body, headers = {}) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers });
    res.end(body === undefined ? "" : JSON.stringify(body));
  };
  const clientIp = (req) =>
    (cfg.trustProxy && (req.headers["cf-connecting-ip"] || String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim()))
    || req.socket.remoteAddress || "?";
  const limited = (res, key, limit, windowMs) => {
    if (rl.hit(key, limit, windowMs)) return false;
    json(res, 429, { error: "rate_limited" }, { "Retry-After": String(rl.retryAfter(key)) });
    return true;
  };
  const cookie = (res, value, maxAgeSec) => {
    const parts = [`${cfg.cookieName}=${value}`, `Path=${cfg.cookiePath}`, "HttpOnly", "SameSite=Lax", `Max-Age=${maxAgeSec}`];
    if (cfg.cookieSecure) parts.push("Secure");
    res.setHeader("Set-Cookie", parts.join("; "));
  };
  const readCookie = (req) => {
    for (const p of String(req.headers.cookie ?? "").split(";")) {
      const [k, ...v] = p.trim().split("=");
      if (k === cfg.cookieName) return v.join("=");
    }
    return null;
  };
  const userById = (id) => db.prepare("SELECT * FROM users WHERE id=?").get(id);

  async function startSession(res, user) {
    const token = newToken();
    const exp = now() + cfg.sessionTtlDays * DAY;
    db.prepare("INSERT INTO sessions(id,user_id,token_hash,created_at,expires_at) VALUES (?,?,?,?,?)")
      .run(crypto.randomUUID(), user.id, sha256(token), now(), exp);
    cookie(res, token, cfg.sessionTtlDays * 86400);
    return { jwt: await signAccessToken(keys, cfg, user), expiresIn: cfg.jwtTtlSec };
  }
  function sessionUser(req) {
    const t = readCookie(req);
    if (!t) return null;
    const s = db.prepare("SELECT * FROM sessions WHERE token_hash=?").get(sha256(t));
    if (!s || s.revoked_at || s.expires_at < now()) return null;
    return { session: s, user: userById(s.user_id) };
  }
  async function bearerUser(req) {
    const h = String(req.headers.authorization ?? "");
    if (!h.startsWith("Bearer ")) return null;
    try { return userById(await verifyAccessToken(keys, cfg, h.slice(7))) ?? null; } catch { return null; }
  }
  function issueEmailToken(userId, purpose, ttlMs) {
    const t = newToken();
    db.prepare("INSERT INTO email_tokens(token_hash,user_id,purpose,expires_at,created_at) VALUES (?,?,?,?,?)")
      .run(sha256(t), userId, purpose, now() + ttlMs, now());
    return t;
  }
  function consumeEmailToken(token, purpose) {
    return tx(db, () => {
      const row = db.prepare("SELECT * FROM email_tokens WHERE token_hash=? AND purpose=?").get(sha256(String(token)), purpose);
      if (!row) return { code: "invalid" };
      if (row.used_at) return { code: "consumed" };
      if (row.expires_at < now()) return { code: "expired" };
      db.prepare("UPDATE email_tokens SET used_at=? WHERE token_hash=?").run(now(), row.token_hash);
      return { user: userById(row.user_id) };
    });
  }
  async function sendVerification(user) {
    const t = issueEmailToken(user.id, "verify", 2 * DAY);
    await mailer.send(user.email, "Verify your OPENLINKD account",
      `Hi ${user.username},\n\nConfirm your email to finish creating your OPENLINKD account:\n${cfg.publicBase}/auth/verify?token=${t}\n\nThis link expires in 48 hours. If you didn't sign up, ignore this email.\n`);
  }

  // ------------------------------------------------------------------ subscriptions
  function activeSub(userId) {
    const s = db.prepare("SELECT * FROM subscriptions WHERE user_id=? ORDER BY updated_at DESC LIMIT 1").get(userId);
    if (!s) return null;
    const live = s.status === "ACTIVE" || (s.status === "CANCELLED" && s.current_period_end && s.current_period_end > now());
    return live ? s : null;
  }
  async function syncSubscription(subId, expectUserId = null) {
    const r = await paypal.getSubscription(subId);
    if (!r.ok) return { error: `paypal ${r.status}` };
    const s = r.json;
    if (!cfg.supporterPlanId || s.plan_id !== cfg.supporterPlanId) return { error: "wrong plan" };
    // custom_id is the account's public id (what the browser knows) or, for
    // server-created subscriptions, the internal id.
    const owner = s.custom_id ? (userById(s.custom_id) ?? db.prepare("SELECT * FROM users WHERE public_id=?").get(String(s.custom_id))) : null;
    const userId = owner?.id;
    if (!userId || (expectUserId && userId !== expectUserId)) return { error: "wrong user" };
    const periodEnd = s.billing_info?.next_billing_time ? Date.parse(s.billing_info.next_billing_time) : null;
    const status = String(s.status);
    tx(db, () => {
      db.prepare(`INSERT INTO subscriptions(paypal_sub_id,user_id,plan_id,status,current_period_end,cancel_at_period_end,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(paypal_sub_id) DO UPDATE SET status=excluded.status,
        current_period_end=COALESCE(excluded.current_period_end, subscriptions.current_period_end),
        cancel_at_period_end=excluded.cancel_at_period_end, updated_at=excluded.updated_at`)
        .run(subId, userId, s.plan_id, status, periodEnd, status === "CANCELLED" ? 1 : 0, now(), now());
      // Monthly stipend: one credit per completed billing cycle (idempotent on cycle number).
      const cycles = (s.billing_info?.cycle_executions ?? []).reduce((n, c) => n + (c.tenure_type === "REGULAR" ? Number(c.cycles_completed ?? 0) : 0), 0);
      for (let i = 1; i <= cycles; i++) {
        applyLedger(db, userId, "hard", cfg.supporterMonthlyPlutonium, "supporter stipend", `stipend:${subId}:${i}`);
      }
    });
    return { userId, status };
  }

  // ------------------------------------------------------------------ orders
  function fulfilOrder(orderId, order) {
    const row = db.prepare("SELECT * FROM orders WHERE paypal_order_id=?").get(orderId);
    if (!row) return { error: "unknown order" };
    const cap = completedCapture(order);
    if (!cap) return { error: "not captured", status: order?.status };
    const amt = cap.capture.amount;
    const cents = Math.round(Number(amt?.value) * 100);
    if (amt?.currency_code !== "USD" || cents !== row.usd_cents || (cap.pu.custom_id && cap.pu.custom_id !== row.user_id)) {
      log.error("paypal amount/user mismatch", { orderId, got: amt, want: row.usd_cents });
      return { error: "mismatch" };
    }
    return tx(db, () => {
      const credited = applyLedger(db, row.user_id, "hard", row.amount_hard, `paypal ${row.kind} ${row.item}`, `order:${orderId}`);
      db.prepare("UPDATE orders SET status='COMPLETED', capture_id=?, completed_at=COALESCE(completed_at,?) WHERE paypal_order_id=?")
        .run(cap.capture.id, now(), orderId);
      return { credited, amountHard: row.amount_hard, userId: row.user_id };
    });
  }

  // ------------------------------------------------------------------ /users/@me
  function userMe(u) {
    const sub = activeSub(u.id);
    const flares = ownedFlares(db, u.id);
    if (sub) for (const f of SUPPORTER_FLARES) if (!flares.includes(f)) flares.push(f);
    const subObj = sub ? {
      tier: "supporter", status: sub.status === "ACTIVE" ? "active" : "canceled",
      currentPeriodEnd: sub.current_period_end ? new Date(sub.current_period_end).toISOString() : null,
      cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end), provider: "paypal",
    } : null;
    return {
      user: { email: u.email },
      ban: null,
      player: {
        publicId: u.public_id,
        adfree: true,
        canCreatePublicLobbies: true,
        trustTier: u.email_verified_at ? "trusted" : "untrusted",
        // Supporters hold their bare name ("premium") → the client's verified badge.
        username: sub ? u.username : `${u.username}.${u.discriminator}`,
        usernameBase: u.username,
        usernameDiscriminator: u.discriminator,
        usernameStatus: sub ? "premium" : "unclaimed",
        usernameClaimExpiresAt: null,
        nextUsernameChangeAt: null,
        flares,
        achievements: { singleplayerMap: [], player: stats.achievements.meRows(u.id) },
        progress: stats.progress(u.id),
        currency: { soft: u.soft, hard: u.hard },
        caps: stats.capsToday(u.id),
        leaderboard: { ffa: stats.meRanked(u.id) },
        // OPENLINKD: the title/border the player picked (mastery.js), or null.
        identity: stats.mastery.shown(u.id),
        friends: social.friendIds(u.id),
        // OPENLINKD: one clan per player (social.js).
        ...social.meClans(u.id),
        subscription: subObj,
        subscriptions: subObj ? [subObj] : [],
        pastDueSubscription: null,
        levelHidden: false,
        searchHidden: true,
        ...(u.role ? { role: u.role } : {}),
      },
    };
  }

  // ------------------------------------------------------------------ routes
  const routes = new Map();
  const route = (m, p, fn) => routes.set(`${m} ${p}`, fn);

  route("GET", "/health", async (req, res) => json(res, 200, { ok: true }));
  route("GET", "/.well-known/jwks.json", async (req, res) => json(res, 200, { keys: [keys.publicJwk] }, { "Cache-Control": "public, max-age=300" }));
  route("GET", "/cosmetics.json", async (req, res) => json(res, 200, catalog, { "Cache-Control": "public, max-age=60" }));
  route("GET", "/reserved_clan_tags", async (req, res) => json(res, 200, social.reservedTags()));
  route("GET", "/payments/paypal/config", async (req, res) => json(res, 200, {
    clientId: cfg.paypalClientId || null, env: cfg.paypalEnv, currency: "USD",
    supporterPlanId: cfg.supporterPlanId || null, supporterPriceLabel: cfg.supporterPriceLabel,
    supporterMonthlyPlutonium: cfg.supporterMonthlyPlutonium,
    customRatePerDollar: cfg.customRatePerDollar, customMin: cfg.customMin, customMax: cfg.customMax,
  }));

  route("POST", "/auth/register", async (req, res, body) => {
    const ip = clientIp(req);
    if (limited(res, `reg:${ip}`, 5, 3600_000) || limited(res, `reg-day:${ip}`, 10, DAY) || limited(res, "reg-global", 60, 3600_000)) return;
    // Honeypot: the sign-up form has no "website" field; bots that fill every input do.
    if (body?.website) return json(res, 400, { code: "invalid_email" });
    const email = String(body?.email ?? "").trim();
    const username = String(body?.username ?? "").trim();
    const password = String(body?.password ?? "");
    if (!EMAIL_RE.test(email)) return json(res, 400, { code: "invalid_email" });
    if (!USERNAME_RE.test(username)) return json(res, 400, { code: "invalid_username" });
    if (password.length < PASSWORD_MIN || password.length > 200) return json(res, 400, { code: "weak_password" });
    if (!mailer.enabled && cfg.requireEmailVerification) return json(res, 503, { code: "email_unavailable" });
    const id = crypto.randomUUID();
    const disc = String(crypto.randomInt(0, 10000)).padStart(4, "0");
    try {
      db.prepare(`INSERT INTO users(id,public_id,username,username_lc,discriminator,email,email_lc,pw_hash,created_at)
        VALUES (?,?,?,?,?,?,?,?,?)`).run(id, newPublicId(), username, username.toLowerCase(), disc, email, email.toLowerCase(), hashPassword(password), now());
    } catch (e) {
      if (String(e.message).includes("users.username_lc")) return json(res, 409, { code: "username_taken" });
      if (String(e.message).includes("users.email_lc")) return json(res, 409, { code: "email_exists" });
      throw e;
    }
    const user = userById(id);
    if (!cfg.requireEmailVerification) {
      db.prepare("UPDATE users SET email_verified_at=? WHERE id=?").run(now(), id);
      return json(res, 201, { status: "created", ...(await startSession(res, user)) });
    }
    try {
      await sendVerification(user);
    } catch (e) {
      // Don't claim a mail went out when it didn't. Remove the half-made
      // account so the same email and username can try again later.
      log.error("verification mail failed", e.message);
      db.prepare("DELETE FROM users WHERE id=?").run(id);
      return json(res, 503, { code: "email_failed" });
    }
    return json(res, 201, { status: "verification_sent" });
  });

  route("POST", "/auth/resend-verification", async (req, res, body) => {
    const email = String(body?.email ?? "").trim().toLowerCase();
    if (limited(res, `resend:${clientIp(req)}`, 5, 3600_000) || limited(res, `resend:${email}`, 3, 3600_000)) return;
    const u = db.prepare("SELECT * FROM users WHERE email_lc=?").get(email);
    if (u && !u.email_verified_at && mailer.enabled) { try { await sendVerification(u); } catch (e) { log.error(e.message); } }
    return json(res, 200, { status: "ok" });
  });

  route("GET", "/auth/verify", async (req, res, body, url) => {
    if (limited(res, `verify:${clientIp(req)}`, 30, 3600_000)) return;
    const r = consumeEmailToken(url.searchParams.get("token") ?? "", "verify");
    if (!r.user) { res.writeHead(302, { Location: `${cfg.siteOrigin}/?verified=${r.code}` }); return res.end(); }
    db.prepare("UPDATE users SET email_verified_at=COALESCE(email_verified_at,?) WHERE id=?").run(now(), r.user.id);
    await startSession(res, r.user);
    res.writeHead(302, { Location: `${cfg.siteOrigin}/?verified=1` });
    res.end();
  });

  route("POST", "/auth/password/login", async (req, res, body) => {
    const ip = clientIp(req);
    const login = String(body?.login ?? "").trim().toLowerCase();
    // Keyed by account AND address, so a stranger guessing at your username
    // only locks out their own IP, plus a looser cap per IP across accounts.
    if (limited(res, `login-ip:${ip}`, 40, 900_000) || limited(res, `login:${login}:${ip}`, 8, 900_000)) return;
    const password = String(body?.password ?? "");
    const u = db.prepare("SELECT * FROM users WHERE username_lc=? OR email_lc=?").get(login, login);
    if (!u) { verifyDummy(password); return json(res, 401, { code: "invalid_credentials" }); }
    if (!verifyPassword(password, u.pw_hash)) return json(res, 401, { code: "invalid_credentials" });
    if (cfg.requireEmailVerification && !u.email_verified_at) return json(res, 403, { code: "email_unverified" });
    return json(res, 200, await startSession(res, u));
  });

  // Forgot password: same generic answer whether or not the account exists.
  // Accepts email or username. Reset also verifies the email, because clicking
  // the mailed link proves control of the inbox (same idea as /auth/verify).
  route("POST", "/auth/password/forgot", async (req, res, body) => {
    const ip = clientIp(req);
    if (limited(res, `pwreset:${ip}`, 5, 3600_000) || limited(res, `pwreset-day:${ip}`, 10, DAY) || limited(res, "pwreset-global", 60, 3600_000)) return;
    const login = String(body?.login ?? body?.email ?? "").trim().toLowerCase();
    if (login && mailer.enabled) {
      const u = db.prepare("SELECT * FROM users WHERE username_lc=? OR email_lc=?").get(login, login);
      if (u) {
        db.prepare("UPDATE email_tokens SET used_at=? WHERE user_id=? AND purpose=? AND used_at IS NULL").run(now(), u.id, "reset");
        const t = issueEmailToken(u.id, "reset", 60 * 60_000);
        try {
          await mailer.send(u.email, "Reset your OPENLINKD password",
            `Hi ${u.username},\n\nReset your OPENLINKD password:\n${cfg.siteOrigin}/#reset-password?token=${t}\n\nThis link works once and expires in 1 hour. If you didn't ask for it, ignore this email.\n`);
        } catch (e) { log.error("password reset mail failed", e.message); }
      }
    }
    return json(res, 200, { status: "ok" });
  });

  route("POST", "/auth/password/reset", async (req, res, body) => {
    if (limited(res, `pwreset-set:${clientIp(req)}`, 10, 3600_000)) return;
    const password = String(body?.password ?? "");
    if (password.length < PASSWORD_MIN || password.length > 200) return json(res, 400, { code: "weak_password" });
    const r = consumeEmailToken(String(body?.token ?? ""), "reset");
    if (!r.user) return json(res, 400, { code: r.code });
    db.prepare("UPDATE users SET pw_hash=?, email_verified_at=COALESCE(email_verified_at,?) WHERE id=?").run(hashPassword(password), now(), r.user.id);
    db.prepare("UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL").run(now(), r.user.id);
    return json(res, 200, await startSession(res, userById(r.user.id)));
  });

  route("POST", "/auth/magic-link", async (req, res, body) => {
    const email = String(body?.email ?? "").trim().toLowerCase();
    if (limited(res, `magic-ip:${clientIp(req)}`, 10, 3600_000) || limited(res, `magic:${email}`, 3, 900_000)) return;
    if (!mailer.enabled) return json(res, 503, { code: "email_unavailable" });
    const u = db.prepare("SELECT * FROM users WHERE email_lc=?").get(email);
    // Same answer whether or not the account exists (no enumeration).
    if (u && u.email_verified_at) {
      const t = issueEmailToken(u.id, "magic", 15 * 60_000);
      // Always our own site: redirectDomain from the request is ignored.
      try {
        await mailer.send(u.email, "Your OPENLINKD sign-in link",
          `Hi ${u.username},\n\nSign in to OPENLINKD:\n${cfg.siteOrigin}/#token-login?token-login=${t}\n\nThis link works once and expires in 15 minutes. If you didn't ask for it, ignore this email.\n`);
      } catch (e) { log.error("magic link mail failed", e.message); }
    }
    return json(res, 200, { status: "ok" });
  });

  route("GET", "/auth/login/token", async (req, res, body, url) => {
    if (limited(res, `token:${clientIp(req)}`, 20, 900_000)) return;
    const r = consumeEmailToken(url.searchParams.get("login-token") ?? "", "magic");
    if (!r.user) return json(res, 400, { code: r.code });
    await startSession(res, r.user);
    return json(res, 200, { email: r.user.email });
  });

  route("POST", "/auth/refresh", async (req, res) => {
    if (limited(res, `refresh:${clientIp(req)}`, 120, 60_000)) return;
    const s = sessionUser(req);
    // 200 with no jwt: a signed-out visitor is normal, not an error (the
    // client logs out on a missing jwt exactly as on a 401).
    if (!s?.user) { if (readCookie(req)) cookie(res, "", 0); return json(res, 200, { jwt: null, reason: "no_session" }); }
    return json(res, 200, { jwt: await signAccessToken(keys, cfg, s.user), expiresIn: cfg.jwtTtlSec });
  });
  route("POST", "/auth/logout", async (req, res) => {
    const s = sessionUser(req);
    if (s) db.prepare("UPDATE sessions SET revoked_at=? WHERE id=?").run(now(), s.session.id);
    cookie(res, "", 0);
    return json(res, 200, { ok: true });
  });
  route("POST", "/auth/revoke", async (req, res) => {
    const s = sessionUser(req);
    if (s) db.prepare("UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL").run(now(), s.user.id);
    cookie(res, "", 0);
    return json(res, 200, { ok: true });
  });

  const authed = (fn) => async (req, res, body, url, raw) => {
    const u = await bearerUser(req);
    if (!u) return json(res, 401, { error: "unauthorized" });
    return fn(req, res, body, url, u, raw);
  };
  route("GET", "/users/@me", authed(async (req, res, body, url, u) => json(res, 200, userMe(u))));
  route("POST", "/shop/purchase", authed(async (req, res, body, url, u) => {
    if (limited(res, `buy:${u.id}`, 30, 60_000)) return;
    const r = purchaseSingle(db, catalog, u.id, body); return json(res, r.status, r.body);
  }));
  route("POST", "/shop/purchase/pack", authed(async (req, res, body, url, u) => {
    if (limited(res, `buy:${u.id}`, 30, 60_000)) return;
    const r = purchasePack(db, catalog, u.id, body); return json(res, r.status, r.body);
  }));

  // ---- PayPal Orders v2 (Plutonium)
  route("POST", "/payments/paypal/order", authed(async (req, res, body, url, u) => {
    if (limited(res, `order:${u.id}`, 10, 600_000)) return;
    if (!paypal.configured) return json(res, 501, { reason: "provider_unavailable", provider: "paypal" });
    if (cfg.requireEmailVerification && !u.email_verified_at) return json(res, 403, { reason: "email_unverified" });
    const q = quote(cfg, catalog, body);
    if (q.error) return json(res, 400, { reason: q.error });
    const r = await paypal.createOrder({ usdCents: q.usdCents, description: q.description, customId: u.id, requestId: crypto.randomUUID() });
    if (!r.ok || !r.json?.id) { log.error("paypal create failed", r.status, r.json?.name); return json(res, 502, { reason: "provider_error", provider: "paypal", retryable: true }); }
    db.prepare("INSERT INTO orders(paypal_order_id,user_id,kind,item,amount_hard,usd_cents,status,created_at) VALUES (?,?,?,?,?,?,?,?)")
      .run(r.json.id, u.id, body.kind, q.item, q.amountHard, q.usdCents, "CREATED", now());
    return json(res, 200, { orderId: r.json.id, amountHard: q.amountHard, usdCents: q.usdCents });
  }));
  route("POST", "/payments/paypal/capture", authed(async (req, res, body, url, u) => {
    if (limited(res, `capture:${u.id}`, 20, 600_000)) return;
    const orderId = String(body?.orderId ?? "");
    const row = db.prepare("SELECT * FROM orders WHERE paypal_order_id=?").get(orderId);
    if (!row || row.user_id !== u.id) return json(res, 404, { reason: "unknown_order" });
    if (row.status === "COMPLETED") return json(res, 200, { status: "settled", amountHard: row.amount_hard, balance: userById(u.id).hard });
    let r = await paypal.captureOrder(orderId);
    // Already captured (e.g. by the webhook path): read the order instead.
    if (!r.ok && r.status === 422) r = await paypal.getOrder(orderId);
    if (!r.ok) return json(res, 502, { reason: "provider_error", provider: "paypal", retryable: r.status >= 500 });
    const f = fulfilOrder(orderId, r.json);
    if (f.error) return json(res, 409, { reason: f.error, status: f.status ?? null });
    return json(res, 200, { status: "settled", amountHard: f.amountHard, balance: userById(u.id).hard });
  }));

  // ---- PayPal Subscriptions (OPENLINKD Supporter)
  route("POST", "/payments/paypal/subscription/confirm", authed(async (req, res, body, url, u) => {
    if (limited(res, `sub:${u.id}`, 10, 600_000)) return;
    if (!paypal.configured || !cfg.supporterPlanId) return json(res, 501, { reason: "provider_unavailable", provider: "paypal" });
    const r = await syncSubscription(String(body?.subscriptionId ?? ""), u.id);
    if (r.error) return json(res, 400, { reason: r.error });
    return json(res, 200, { status: r.status });
  }));

  route("POST", "/payments/paypal/webhook", async (req, res, body, url, raw) => {
    if (limited(res, `wh:${clientIp(req)}`, 300, 60_000)) return;
    let ok = false;
    try { ok = await paypal.verifyWebhook(req.headers, raw); } catch (e) { log.error("webhook verify error", e.message); }
    if (!ok) return json(res, 400, { error: "bad signature" });
    const ev = body;
    if (db.prepare("SELECT 1 FROM webhook_events WHERE id=?").get(ev.id)) return json(res, 200, { duplicate: true });
    const r = ev.resource ?? {};
    try {
      switch (ev.event_type) {
        case "CHECKOUT.ORDER.APPROVED": {
          if (db.prepare("SELECT 1 FROM orders WHERE paypal_order_id=? AND status!='COMPLETED'").get(r.id)) {
            let c = await paypal.captureOrder(r.id);
            if (!c.ok && c.status === 422) c = await paypal.getOrder(r.id);
            if (c.ok) fulfilOrder(r.id, c.json);
          }
          break;
        }
        case "PAYMENT.CAPTURE.COMPLETED": {
          const orderId = r.supplementary_data?.related_ids?.order_id;
          // The PayPal app is shared with other sites: only touch our own orders.
          if (orderId && db.prepare("SELECT 1 FROM orders WHERE paypal_order_id=? AND status!='COMPLETED'").get(orderId)) {
            const o = await paypal.getOrder(orderId); if (o.ok) fulfilOrder(orderId, o.json);
          }
          break;
        }
        case "PAYMENT.CAPTURE.REFUNDED":
        case "PAYMENT.CAPTURE.REVERSED": {
          // Claw back the Plutonium; a negative balance is a debt the client already understands.
          const orderId = r.supplementary_data?.related_ids?.order_id;
          const row = orderId && db.prepare("SELECT * FROM orders WHERE paypal_order_id=? AND status='COMPLETED'").get(orderId);
          if (row && !db.prepare("SELECT 1 FROM ledger WHERE ref=?").get(`reversal:${orderId}`)) {
            tx(db, () => {
              db.prepare("UPDATE users SET hard=hard-? WHERE id=?").run(row.amount_hard, row.user_id);
              db.prepare("INSERT INTO ledger(user_id,currency,delta,reason,ref,created_at) VALUES (?,?,?,?,?,?)")
                .run(row.user_id, "hard", -row.amount_hard, ev.event_type, `reversal:${orderId}`, now());
              db.prepare("UPDATE orders SET status=? WHERE paypal_order_id=?").run(ev.event_type.split(".").pop(), orderId);
            });
          }
          break;
        }
        case "BILLING.SUBSCRIPTION.ACTIVATED":
        case "BILLING.SUBSCRIPTION.UPDATED":
        case "BILLING.SUBSCRIPTION.RE-ACTIVATED":
        case "BILLING.SUBSCRIPTION.CANCELLED":
        case "BILLING.SUBSCRIPTION.SUSPENDED":
        case "BILLING.SUBSCRIPTION.EXPIRED":
          await syncSubscription(r.id);
          break;
        case "PAYMENT.SALE.COMPLETED":
          if (r.billing_agreement_id) await syncSubscription(r.billing_agreement_id);
          break;
        default:
          break;
      }
    } catch (e) {
      log.error("webhook handling failed", ev.event_type, e.message);
      return json(res, 500, { error: "retry" }); // PayPal retries; event id not recorded yet
    }
    db.prepare("INSERT OR IGNORE INTO webhook_events(id,type,received_at) VALUES (?,?,?)").run(ev.id, ev.event_type, now());
    return json(res, 200, { ok: true });
  });

  // ---- Stubs and small features the stock client and game server expect.
  const hasApiKey = (req) => Boolean(cfg.apiKey) && req.headers["x-api-key"] === cfg.apiKey;
  // Ranked matchmaking is off on OPENLINKD. Each game worker long-polls this;
  // hold the poll (like the real queue would) and answer "no match".
  route("POST", "/matchmaking/checkin", async (req, res) => {
    if (!hasApiKey(req)) return json(res, 401, { error: "unauthorized" });
    await new Promise((r) => setTimeout(r, cfg.checkinHoldMs));
    return json(res, 200, { assignment: null, disabled: true });
  });
  // One self-hosted server: no multi-server list (the client treats an
  // empty list as "use the server that rendered the page").
  route("GET", "/cluster.json", async (req, res) => json(res, 200, { servers: {} }, { "Cache-Control": "public, max-age=60" }));
  route("GET", "/news.json", async (req, res) => {
    let news = [];
    try { news = JSON.parse(fs.readFileSync(cfg.newsPath, "utf8")); } catch (e) { log.warn("news.json unreadable", e.message); }
    return json(res, 200, news, { "Cache-Control": "public, max-age=60" });
  });
  route("POST", "/custom_tribes", async (req, res) => {
    if (!hasApiKey(req)) return json(res, 401, { error: "unauthorized" });
    return json(res, 200, { tribes: [] });
  });

  // Game-server join gate (Worker.ts verifyJoin). A null/empty token skips
  // siteverify (reconnects). With no TURNSTILE_SECRET, siteverify is skipped
  // so the Cloudflare always-pass test site key is not rejected.
  route("POST", "/join_verify", async (req, res, body) => {
    if (!hasApiKey(req)) return json(res, 401, { error: "unauthorized" });
    const username = String(body?.username ?? "").slice(0, 100);
    const clanTag = body?.clanTag == null || body?.clanTag === "" ? null : String(body.clanTag).slice(0, 8);
    const token = body?.token == null || body?.token === "" ? null : String(body.token);
    const approved = () => json(res, 200, { status: "approved", username, clanTag });
    if (token === null || !cfg.turnstileSecret) return approved();
    try {
      const r = await (deps.fetch ?? fetch)("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          secret: cfg.turnstileSecret,
          response: token,
          ...(body?.ip ? { remoteip: String(body.ip) } : {}),
        }).toString(),
        signal: AbortSignal.timeout(4000),
      });
      const verdict = await r.json().catch(() => null);
      if (!r.ok || !verdict) {
        return json(res, 200, { status: "error", reason: `siteverify ${r.status}`, username, clanTag });
      }
      if (!verdict.success) {
        return json(res, 200, { status: "rejected", reason: "turnstile", errorCodes: Array.isArray(verdict["error-codes"]) ? verdict["error-codes"] : [] });
      }
      return approved();
    } catch (e) {
      return json(res, 200, { status: "error", reason: "siteverify unavailable", username, clanTag });
    }
  });

  // Content-Security-Policy-Report-Only violations (nginx header). Logged,
  // throttled, so the policy can be tightened later without guessing.
  route("POST", "/csp-report", async (req, res, body) => {
    if (rl.hit(`csp:${clientIp(req)}`, 20, 600_000) && rl.hit("csp-global", 300, 3600_000)) {
      const r = body?.["csp-report"] ?? body ?? {};
      log.warn("csp-report", JSON.stringify({ doc: r["document-uri"], dir: r["violated-directive"] ?? r["effective-directive"], blocked: r["blocked-uri"] }).slice(0, 500));
    }
    return json(res, 204);
  });

  // ---- Game records (replays). Stored gzipped, total size capped.
  const GAME_ID_RE = /^[A-Za-z0-9_-]{4,40}$/;
  function storeGame(id, kind, userId, rawJson) {
    const gz = zlib.gzipSync(rawJson);
    if (gz.length > cfg.gameRecordMaxBytes) return "too_large";
    tx(db, () => {
      db.prepare("INSERT OR IGNORE INTO game_records(id,kind,user_id,size,data,created_at) VALUES (?,?,?,?,?,?)")
        .run(id, kind, userId, gz.length, gz, now());
      // Prune oldest records past the total cap.
      let total = db.prepare("SELECT COALESCE(SUM(size),0) AS t FROM game_records").get().t;
      while (total > cfg.gameRecordsTotalBytes) {
        const old = db.prepare("SELECT id,size FROM game_records ORDER BY created_at ASC LIMIT 1").get();
        if (!old || old.id === id) break;
        db.prepare("DELETE FROM game_records WHERE id=?").run(old.id);
        total -= old.size;
      }
    });
    return "ok";
  }
  const gameRoute = async (req, res, body, url, raw) => {
    const id = decodeURIComponent(url.pathname.slice("/game/".length));
    if (!GAME_ID_RE.test(id)) return json(res, 404, { error: "not_found" });
    if (req.method === "GET") {
      if (limited(res, `game:${clientIp(req)}`, 120, 60_000)) return;
      const row = db.prepare("SELECT data FROM game_records WHERE id=?").get(id);
      if (!row) return json(res, 404, { error: "not_found" });
      res.writeHead(200, { "Content-Type": "application/json", "Content-Encoding": "gzip", "Cache-Control": "public, max-age=3600" });
      return res.end(Buffer.from(row.data));
    }
    if (!hasApiKey(req)) return json(res, 401, { error: "unauthorized" });
    let parsed;
    try { parsed = JSON.parse(raw); } catch { return json(res, 400, { error: "bad_json" }); }
    if (parsed?.info?.gameID && parsed.info.gameID !== id) return json(res, 400, { error: "id_mismatch" });
    if (db.prepare("SELECT 1 FROM game_records WHERE id=?").get(id)) return json(res, 409, { error: "exists" });
    const r = storeGame(id, "multiplayer", null, raw);
    attribute(parsed, null);
    if (r === "ok") {
      try { replays.index(parsed); replays.prune(); } catch (e) { log.error("replay index", id, e.stack ?? e); }
    }
    return r === "ok" ? json(res, 204) : json(res, 413, { error: r });
  };
  route("POST", "/archive_singleplayer_game", authed(async (req, res, body, url, u, raw) => {
    if (limited(res, `sp:${u.id}`, 20, 3600_000)) return;
    let parsed;
    try { parsed = JSON.parse(raw); } catch { return json(res, 400, { error: "bad_json" }); }
    const id = String(parsed?.info?.gameID ?? "");
    if (!GAME_ID_RE.test(id)) return json(res, 400, { error: "bad_id" });
    const r = storeGame(id, "singleplayer", u.id, raw);
    attribute(parsed, u.id);
    return r === "ok" ? json(res, 204) : json(res, 413, { error: r });
  }));

  // ---- Stats, history, profiles, leaderboards, levels (see stats.js).
  function attribute(rec, singleplayerUserId) {
    try { stats.processRecord(rec, { singleplayerUserId }); } catch (e) { log.error("stats attribute", rec?.info?.gameID, e.stack ?? e); }
  }
  const proutes = [];
  const proute = (m, re, fn) => proutes.push({ m, re, fn });
  const userByPublicId = (pid) => db.prepare("SELECT * FROM users WHERE public_id=?").get(String(pid));
  const publicLimited = (req, res) => limited(res, `pub:${clientIp(req)}`, 240, 60_000);
  route("GET", "/public/replays", async (req, res) => {
    if (publicLimited(req, res)) return;
    return json(res, 200, replays.list(), { "Cache-Control": "public, max-age=30" });
  });
  route("GET", "/public/caps/rules", async (req, res) => json(res, 200, stats.capsRules(), { "Cache-Control": "public, max-age=300" }));
  // OPENLINKD daily and weekly challenges (see challenges.js).
  route("GET", "/public/challenges", async (req, res) => {
    if (publicLimited(req, res)) return;
    return json(res, 200, stats.challenges.current(null), { "Cache-Control": "public, max-age=60" });
  });
  route("GET", "/users/@me/challenges", authed(async (req, res, body, url, u) => {
    if (limited(res, `chal:${u.id}`, 120, 60_000)) return;
    return json(res, 200, stats.challenges.current(u.id));
  }));
  // OPENLINKD achievements (achievements.js) and the Winter 2026 event (events.js).
  route("GET", "/users/@me/achievements", authed(async (req, res, body, url, u) => {
    if (limited(res, `ach:${u.id}`, 120, 60_000)) return;
    return json(res, 200, stats.achievements.list(u.id));
  }));
  proute("GET", /^\/public\/player\/([A-Za-z0-9_-]{1,40})\/achievements$/, async (req, res, body, url) => {
    if (publicLimited(req, res)) return;
    const u = userByPublicId(url.params[0]);
    return u ? json(res, 200, stats.achievements.list(u.id)) : json(res, 404, { error: "not_found" });
  });
  // OPENLINKD weekly tournament (tournaments.js) and bounties (bounties.js).
  route("GET", "/public/tournament", async (req, res) => {
    if (publicLimited(req, res)) return;
    return json(res, 200, stats.tournaments.current(null), { "Cache-Control": "public, max-age=30" });
  });
  route("GET", "/users/@me/tournament", authed(async (req, res, body, url, u) => {
    if (limited(res, `tour:${u.id}`, 120, 60_000)) return;
    return json(res, 200, stats.tournaments.current(u.id));
  }));
  route("POST", "/users/@me/tournament/signup", authed(async (req, res, body, url, u) => {
    if (limited(res, `tourw:${u.id}`, 20, 60_000)) return;
    const r = stats.tournaments.signup(u); return json(res, r.status, r.body);
  }));
  route("POST", "/users/@me/tournament/withdraw", authed(async (req, res, body, url, u) => {
    if (limited(res, `tourw:${u.id}`, 20, 60_000)) return;
    const r = stats.tournaments.withdraw(u.id); return json(res, r.status, r.body);
  }));
  route("GET", "/public/bounties", async (req, res) => {
    if (publicLimited(req, res)) return;
    return json(res, 200, stats.bounties.board(null), { "Cache-Control": "public, max-age=30" });
  });
  route("GET", "/users/@me/bounties", authed(async (req, res, body, url, u) => {
    if (limited(res, `bnty:${u.id}`, 120, 60_000)) return;
    return json(res, 200, stats.bounties.board(u.id));
  }));
  route("POST", "/users/@me/bounties", authed(async (req, res, body, url, u) => {
    if (limited(res, `bntyw:${u.id}`, 10, 60_000)) return;
    const r = stats.bounties.place(u, { targetPublicId: body?.targetPublicId, amount: body?.amount });
    return json(res, r.status, r.body);
  }));
  route("GET", "/public/event", async (req, res) => {
    if (publicLimited(req, res)) return;
    return json(res, 200, stats.events.current(null), { "Cache-Control": "public, max-age=60" });
  });
  route("GET", "/users/@me/event", authed(async (req, res, body, url, u) => {
    if (limited(res, `ev:${u.id}`, 120, 60_000)) return;
    return json(res, 200, stats.events.current(u.id));
  }));
  route("POST", "/users/@me/event/claim", authed(async (req, res, body, url, u) => {
    if (limited(res, `evc:${u.id}`, 10, 60_000)) return;
    const r = stats.events.claimFree(u.id);
    return json(res, r.status, r.body);
  }));
  // OPENLINKD phase 2: seasons, class mastery, name cosmetics, stats summary.
  route("GET", "/public/season", async (req, res) => {
    if (publicLimited(req, res)) return;
    return json(res, 200, stats.seasons.current(null), { "Cache-Control": "public, max-age=30" });
  });
  route("GET", "/users/@me/season", authed(async (req, res, body, url, u) => {
    if (limited(res, `season:${u.id}`, 120, 60_000)) return;
    return json(res, 200, stats.seasons.current(u.id));
  }));
  route("GET", "/users/@me/identity", authed(async (req, res, body, url, u) => {
    if (limited(res, `ident:${u.id}`, 120, 60_000)) return;
    return json(res, 200, stats.mastery.identity(u.id));
  }));
  route("POST", "/users/@me/identity", authed(async (req, res, body, url, u) => {
    if (limited(res, `identw:${u.id}`, 30, 60_000)) return;
    const pick = (v) => (v === null || v === undefined ? v : typeof v === "string" && v.length <= 40 ? v : false);
    const title = pick(body?.title), border = pick(body?.border);
    if (title === false || border === false) return json(res, 400, { error: "bad_item" });
    const r = stats.mastery.select(u.id, { title, border });
    return r.error ? json(res, 400, { error: r.error }) : json(res, 200, r);
  }));
  route("GET", "/users/@me/summary", authed(async (req, res, body, url, u) => {
    if (limited(res, `summ:${u.id}`, 120, 60_000)) return;
    return json(res, 200, stats.mastery.summary(u.id));
  }));
  proute("GET", /^\/public\/player\/([A-Za-z0-9_-]{1,40})\/summary$/, async (req, res, body, url) => {
    if (publicLimited(req, res)) return;
    const u = userByPublicId(url.params[0]);
    return u ? json(res, 200, stats.mastery.summary(u.id)) : json(res, 404, { error: "not_found" });
  });
  route("GET", "/public/progression/config", async (req, res) => json(res, 200, stats.config(), { "Cache-Control": "public, max-age=60" }));
  proute("GET", /^\/public\/player\/([A-Za-z0-9_-]{1,40})$/, async (req, res, body, url) => {
    if (publicLimited(req, res)) return;
    const u = userByPublicId(url.params[0]);
    return u ? json(res, 200, { ...stats.profile(u), clans: social.meClans(u.id).clans }) : json(res, 404, { error: "not_found" });
  });
  proute("GET", /^\/public\/player\/([A-Za-z0-9_-]{1,40})\/games$/, async (req, res, body, url) => {
    if (publicLimited(req, res)) return;
    const u = userByPublicId(url.params[0]);
    if (!u) return json(res, 404, { error: "not_found" });
    const q = url.searchParams;
    return json(res, 200, stats.games(u.id, { filter: q.get("filter"), type: q.get("type"), cursor: q.get("cursor") }));
  });
  proute("GET", /^\/public\/player\/([A-Za-z0-9_-]{1,40})\/progress$/, async (req, res, body, url) => {
    if (publicLimited(req, res)) return;
    const u = userByPublicId(url.params[0]);
    if (!u) return json(res, 404, { error: "not_found" });
    const p = stats.progress(u.id);
    return json(res, 200, { prestige: p.prestige, level: p.level, lifetimeXp: p.lifetimeXp, legend: p.legend, xpInLevel: p.xpInLevel, xpForNext: p.xpForNext, prestigeHistory: [], milestones: [] });
  });
  proute("GET", /^\/player\/([A-Za-z0-9_-]{1,40})$/, authed(async (req, res, body, url) => {
    const u = userByPublicId(url.params[0]);
    return u ? json(res, 200, { ...stats.profile(u), clans: social.meClans(u.id).clans }) : json(res, 404, { error: "not_found" });
  }));
  proute("GET", /^\/users\/@me\/xp\/([A-Za-z0-9_-]{4,40})$/, authed(async (req, res, body, url, u) => {
    if (limited(res, `xp:${u.id}`, 120, 60_000)) return;
    const r = stats.gameXp(u.id, url.params[0]);
    return r ? json(res, 200, r) : json(res, 404, { error: "not_found" });
  }));
  proute("GET", /^\/users\/@me\/ffa_rating\/([A-Za-z0-9_-]{4,40})$/, authed(async (req, res, body, url, u) => {
    if (limited(res, `xp:${u.id}`, 120, 60_000)) return;
    const r = stats.gameRating(u.id, url.params[0]);
    return r ? json(res, 200, r) : json(res, 404, { error: "not_found" });
  }));
  // Prestige needs level 100 and there is nothing to reset to yet.
  route("POST", "/users/@me/prestige", authed(async (req, res) => json(res, 409, { error: "cannot_prestige" })));
  route("GET", "/users/@me/ffa_rank_position", authed(async (req, res, body, url, u) => {
    const p = stats.rankedPosition(u.id);
    return json(res, 200, { position: p, globalPosition: p });
  }));
  route("GET", "/public/ranked/rules", async (req, res) => json(res, 200, stats.rankedRules(), { "Cache-Control": "public, max-age=300" }));
  route("GET", "/leaderboard/ranked", async (req, res, body, url) => {
    if (publicLimited(req, res)) return;
    const page = Number(url.searchParams.get("page") ?? 1);
    if (!Number.isInteger(page) || page < 1 || page > stats.MAX_PAGES) return json(res, 400, { message: `Page must be between 1 and ${stats.MAX_PAGES}` });
    return json(res, 200, stats.leaderboard(page), { "Cache-Control": "public, max-age=30" });
  });
  // Ranked board split by tier ("/leaderboard/ranked/ffa/silver") and the
  // global top 250 ("/leaderboard/ranked/ffa/all", five pages).
  for (const base of ["all", "iron", "bronze", "silver", "gold", "platinum", "diamond", "master", "grandmaster"]) {
    route("GET", `/leaderboard/ranked/ffa/${base}`, async (req, res, body, url) => {
      if (publicLimited(req, res)) return;
      const max = base === "all" ? 5 : stats.MAX_PAGES;
      const page = Number(url.searchParams.get("page") ?? 1);
      if (!Number.isInteger(page) || page < 1 || page > max) return json(res, 400, { message: `Page must be between 1 and ${max}` });
      return json(res, 200, stats.rankedBoard(base, page), { "Cache-Control": "public, max-age=30" });
    });
  }
  // Game server: is this name a registered account username? Guests may not
  // take one (src/server/Worker.ts suffixes it).
  route("GET", "/internal/username-taken", async (req, res, body, url) => {
    if (!hasApiKey(req)) return json(res, 401, { error: "unauthorized" });
    const name = String(url.searchParams.get("name") ?? "").trim().toLowerCase();
    const taken = Boolean(name) && Boolean(db.prepare("SELECT 1 FROM users WHERE username_lc=?").get(name));
    return json(res, 200, { taken });
  });

  // ---- Chat (chat.js): homepage shoutbox, lobby shoutbox, in-game chat.
  route("GET", "/chat/messages", async (req, res, body, url) => {
    if (limited(res, `chat-read:${clientIp(req)}`, 120, 60_000)) return;
    const room = url.searchParams.get("room");
    if (!validRoom(room)) return json(res, 400, { error: "bad_room" });
    const viewer = await bearerUser(req).catch(() => null);
    return json(res, 200, chat.list(room, Number(url.searchParams.get("after") ?? 0), viewer || null), { "Cache-Control": "no-store" });
  });
  route("POST", "/chat/messages", authed(async (req, res, body, url, u) => {
    const room = body?.room;
    if (!validRoom(room)) return json(res, 400, { error: "bad_room" });
    if (!u.email_verified_at) return json(res, 403, { error: "unverified" });
    if (typeof body?.text !== "string" || body.text.length > 1000) return json(res, 400, { error: "bad_text" });
    if (limited(res, `chat:${u.id}`, 1, CHAT.cooldownMs) || limited(res, `chat-min:${u.id}`, 8, 60_000)) return;
    const r = chat.post(room, u, body.text); return json(res, r.status, r.body);
  }));
  route("POST", "/chat/delete", authed(async (req, res, body, url, u) => {
    const r = chat.remove(body?.id, u); return json(res, r.status, r.body);
  }));

  // OPENLINKD phase 3: friends, presence, lobby invites and clans (social.js).
  function registerSocialRoutes() {
    const send = (res, r) => (r.status === 204 ? json(res, 204) : json(res, r.status, r.body));
    const P = "([A-Za-z0-9_-]{1,40})", TAG = "([A-Za-z0-9]{2,5})";
    const reads = (res, u) => limited(res, `social-read:${u.id}`, 240, 60_000);
    // ---- friends (stock FriendsApi contract; the target may be a username)
    route("GET", "/friends/requests", authed(async (req, res, body, url, u) => { if (reads(res, u)) return; return json(res, 200, social.requests(u)); }));
    route("GET", "/friends", authed(async (req, res, body, url, u) => { if (reads(res, u)) return; return json(res, 200, social.listFriends(u, url.searchParams)); }));
    proute("POST", new RegExp(`^/friends/requests/${P}$`), authed(async (req, res, body, url, u) => {
      if (limited(res, `friend-req-min:${u.id}`, 5, 60_000) || limited(res, `friend-req:${u.id}`, 20, 3_600_000)) return;
      return send(res, social.sendRequest(u, url.params[0]));
    }));
    proute("POST", new RegExp(`^/friends/requests/${P}/accept$`), authed(async (req, res, body, url, u) => send(res, social.acceptRequest(u, url.params[0]))));
    proute("DELETE", new RegExp(`^/friends/requests/${P}$`), authed(async (req, res, body, url, u) => send(res, social.deleteRequest(u, url.params[0]))));
    proute("DELETE", new RegExp(`^/friends/${P}$`), authed(async (req, res, body, url, u) => send(res, social.removeFriend(u, url.params[0]))));
    // ---- presence and lobby invites (OPENLINKD)
    route("POST", "/users/@me/presence", authed(async (req, res, body, url, u) => {
      if (limited(res, `presence:${u.id}`, 6, 60_000)) return;
      return json(res, 200, social.heartbeat(u, body));
    }));
    route("POST", "/users/@me/presence/offline", authed(async (req, res, body, url, u) => { social.goOffline(u); return json(res, 204); }));
    route("POST", "/users/@me/lobby_invites", authed(async (req, res, body, url, u) => {
      if (limited(res, `lobby-invite:${u.id}`, 10, 60_000)) return;
      return send(res, social.invite(u, body));
    }));
    proute("POST", /^\/users\/@me\/lobby_invites\/(\d{1,12})\/dismiss$/, authed(async (req, res, body, url, u) => send(res, social.dismissInvite(u, url.params[0]))));
    // Public stats lookup by username (the profile page then loads by publicId).
    proute("GET", /^\/public\/player\/by-username\/([A-Za-z0-9_]{3,20})$/, async (req, res, body, url) => {
      if (publicLimited(req, res)) return;
      const u = db.prepare("SELECT public_id, username FROM users WHERE username_lc=?").get(url.params[0].toLowerCase());
      return u ? json(res, 200, { publicId: u.public_id, username: u.username }) : json(res, 404, { error: "not_found" });
    });
    // ---- clans (stock ClanApi contract plus create and invites)
    route("GET", "/clans", async (req, res, body, url) => { if (publicLimited(req, res)) return; return json(res, 200, social.browse(url.searchParams)); });
    route("POST", "/clans", authed(async (req, res, body, url, u) => {
      if (limited(res, `clan-create:${u.id}`, 5, 86_400_000)) return;
      return send(res, social.createClan(u, body));
    }));
    route("GET", "/public/clan_leaderboard", async (req, res) => { if (publicLimited(req, res)) return; return json(res, 200, social.leaderboard(), { "Cache-Control": "public, max-age=30" }); });
    route("GET", "/users/@me/clan_invites", authed(async (req, res, body, url, u) => { if (reads(res, u)) return; return json(res, 200, { results: social.myClanInvites(u) }); }));
    proute("POST", new RegExp(`^/users/@me/clan_invites/${TAG}/(accept|decline)$`), authed(async (req, res, body, url, u) =>
      send(res, social.answerClanInvite(u, url.params[0], url.params[1] === "accept"))));
    proute("GET", new RegExp(`^/public/clan/${TAG}/exists$`), async (req, res, body, url) => {
      if (publicLimited(req, res)) return;
      return social.clanByTag(url.params[0]) ? json(res, 200, { exists: true }) : json(res, 404, { error: "not_found" });
    });
    proute("GET", new RegExp(`^/clans/${TAG}$`), async (req, res, body, url) => { if (publicLimited(req, res)) return; return send(res, social.detail(url.params[0])); });
    proute("PATCH", new RegExp(`^/clans/${TAG}$`), authed(async (req, res, body, url, u) => {
      if (limited(res, `clan-edit:${u.id}`, 20, 3_600_000)) return;
      return send(res, social.updateClan(u, url.params[0], body));
    }));
    proute("DELETE", new RegExp(`^/clans/${TAG}$`), authed(async (req, res, body, url, u) => send(res, social.disband(u, url.params[0]))));
    proute("GET", new RegExp(`^/clans/${TAG}/members$`), async (req, res, body, url) => {
      if (publicLimited(req, res)) return;
      return send(res, social.members(await bearerUser(req), url.params[0], url.searchParams));
    });
    proute("GET", new RegExp(`^/clans/${TAG}/games$`), async (req, res, body, url) => { if (publicLimited(req, res)) return; return send(res, social.clanGames(url.params[0], url.searchParams)); });
    proute("POST", new RegExp(`^/clans/${TAG}/join$`), authed(async (req, res, body, url, u) => {
      if (limited(res, `clan-join:${u.id}`, 10, 3_600_000)) return;
      return send(res, social.join(u, url.params[0]));
    }));
    proute("POST", new RegExp(`^/clans/${TAG}/leave$`), authed(async (req, res, body, url, u) => send(res, social.leave(u, url.params[0]))));
    proute("POST", new RegExp(`^/clans/${TAG}/(kick|promote|demote|transfer|ban|unban)$`), authed(async (req, res, body, url, u) => {
      if (limited(res, `clan-mod:${u.id}`, 60, 3_600_000)) return;
      return send(res, social.memberAction(u, url.params[0], url.params[1], body));
    }));
    proute("GET", new RegExp(`^/clans/${TAG}/requests$`), authed(async (req, res, body, url, u) => send(res, social.clanRequests(u, url.params[0], url.searchParams))));
    proute("POST", new RegExp(`^/clans/${TAG}/requests/(approve|deny)$`), authed(async (req, res, body, url, u) =>
      send(res, social.decideRequest(u, url.params[0], body, url.params[1] === "approve"))));
    proute("POST", new RegExp(`^/clans/${TAG}/requests/withdraw$`), authed(async (req, res, body, url, u) => send(res, social.withdraw(u, url.params[0]))));
    proute("GET", new RegExp(`^/clans/${TAG}/bans$`), authed(async (req, res, body, url, u) => send(res, social.bans(u, url.params[0], url.searchParams))));
    proute("POST", new RegExp(`^/clans/${TAG}/invites$`), authed(async (req, res, body, url, u) => {
      if (limited(res, `clan-invite:${u.id}`, 30, 3_600_000)) return;
      return send(res, social.inviteToClan(u, url.params[0], body));
    }));
  }

  registerSocialRoutes();
  // OPENLINKD clan treasury and clan wars (clanwars.js).
  {
    const TAG = "([A-Za-z0-9]{2,5})";
    const send = (res, r) => json(res, r.status, r.body);
    route("GET", "/public/clan_wars", async (req, res) => {
      if (publicLimited(req, res)) return;
      return json(res, 200, clanWars.board(), { "Cache-Control": "public, max-age=30" });
    });
    proute("GET", new RegExp(`^/clans/${TAG}/treasury$`), async (req, res, body, url) => {
      if (publicLimited(req, res)) return;
      return send(res, clanWars.treasury(await bearerUser(req), url.params[0]));
    });
    proute("POST", new RegExp(`^/clans/${TAG}/treasury/donate$`), authed(async (req, res, body, url, u) => {
      if (limited(res, `cdon:${u.id}`, 20, 60_000)) return;
      return send(res, clanWars.donate(u, url.params[0], body));
    }));
    proute("POST", new RegExp(`^/clans/${TAG}/treasury/grant$`), authed(async (req, res, body, url, u) => {
      if (limited(res, `cgrant:${u.id}`, 20, 60_000)) return;
      return send(res, clanWars.grant(u, url.params[0], body));
    }));
    proute("GET", new RegExp(`^/clans/${TAG}/wars$`), async (req, res, body, url) => {
      if (publicLimited(req, res)) return;
      return send(res, clanWars.wars(await bearerUser(req), url.params[0]));
    });
    proute("POST", new RegExp(`^/clans/${TAG}/wars$`), authed(async (req, res, body, url, u) => {
      if (limited(res, `cwar:${u.id}`, 10, 60_000)) return;
      return send(res, clanWars.challenge(u, url.params[0], body));
    }));
    proute("POST", new RegExp(`^/clans/${TAG}/wars/(\\d{1,9})/(accept|decline|cancel)$`), authed(async (req, res, body, url, u) => {
      if (limited(res, `cwar:${u.id}`, 10, 60_000)) return;
      return send(res, clanWars.answer(u, url.params[0], url.params[1], url.params[2]));
    }));
  }


  // Endpoints the stock client calls that have no meaning here: answer quietly.
  for (const p of ["/store/events", "/users/@me/notices", "/users/@me/messages/seen"]) route("POST", p, async (req, res) => json(res, 204));

  // ------------------------------------------------------------------ server
  const handler = async (req, res) => {
    const url = new URL(req.url, "http://x");
    // Same-origin in production (nginx /api-shop/ → here). CORS only for the configured site origin.
    const origin = req.headers.origin;
    if (origin && origin === cfg.siteOrigin) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Vary", "Origin");
      if (req.method === "OPTIONS") {
        res.writeHead(204, { "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS", "Access-Control-Allow-Headers": "Content-Type,Authorization" });
        return res.end();
      }
    }
    const isGame = url.pathname.startsWith("/game/") && (req.method === "GET" || req.method === "POST");
    let fn = isGame ? gameRoute : routes.get(`${req.method} ${url.pathname}`);
    if (!fn) {
      for (const p of proutes) {
        const m = p.m === req.method && p.re.exec(url.pathname);
        if (m) { url.params = m.slice(1).map(decodeURIComponent); fn = p.fn; break; }
      }
    }
    if (!fn) return json(res, 404, { error: "not_found" });
    // Game records are large (and the single-player one arrives gzipped).
    const bigBody = isGame || url.pathname === "/archive_singleplayer_game";
    const maxBytes = bigBody ? cfg.gameRecordMaxBodyBytes : 65536;
    let raw = "";
    if (req.method === "POST" || req.method === "PATCH") {
      const chunks = []; let n = 0;
      for await (const chunk of req) { n += chunk.length; if (n > maxBytes) return json(res, 413, { error: "too_large" }); chunks.push(chunk); }
      let buf = Buffer.concat(chunks);
      if (String(req.headers["content-encoding"] ?? "").toLowerCase() === "gzip") {
        try { buf = zlib.gunzipSync(buf, { maxOutputLength: cfg.gameRecordMaxRawBytes }); } catch { return json(res, 400, { reason: "Bad request" }); }
      }
      raw = buf.toString("utf8");
    }
    let body = null;
    if (raw && !bigBody) { try { body = JSON.parse(raw); } catch { return json(res, 400, { reason: "Bad request" }); } }
    try {
      await fn(req, res, body, url, raw);
    } catch (e) {
      log.error("unhandled", req.method, url.pathname, e.stack ?? e);
      if (!res.headersSent) json(res, 500, { error: "internal" });
    }
  };
  return { handler, server: () => http.createServer(handler), db, keys, catalog, userMe, syncSubscription, fulfilOrder, stats };
}
