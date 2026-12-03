// All configuration comes from the environment (see ../.env.example).
const env = process.env;
const bool = (v, d = false) => (v === undefined ? d : /^(1|true|yes)$/i.test(v));

export function loadConfig(overrides = {}) {
  const c = {
    port: Number(env.PORT ?? 8080),
    // Public URL of this API. Also the JWT `iss`; the client and game server must use the same string.
    publicBase: env.API_PUBLIC_BASE ?? "http://localhost:8080",
    audience: env.JWT_AUDIENCE ?? "localhost",
    siteOrigin: env.SITE_ORIGIN ?? "http://localhost:9000",
    dbPath: env.DB_PATH ?? "./data/shop.db",
    catalogPath: env.CATALOG_PATH ?? "./cosmetics.json",
    apiKey: env.API_KEY ?? "",
    cookieName: env.COOKIE_NAME ?? "ol_refresh",
    cookiePath: env.COOKIE_PATH ?? "/",
    cookieSecure: bool(env.COOKIE_SECURE, true),
    jwtTtlSec: Number(env.JWT_TTL_SEC ?? 900),
    sessionTtlDays: Number(env.SESSION_TTL_DAYS ?? 30),
    requireEmailVerification: bool(env.REQUIRE_EMAIL_VERIFICATION, true),
    trustProxy: bool(env.TRUST_PROXY, true),
    // mail
    smtpUrl: env.SMTP_URL ?? "",
    mailFrom: env.MAIL_FROM ?? "OPENLINKD <noreply@openlinkd.com>",
    // Testing only: write emails to the log instead of sending. Never enable on the public site.
    mailLogOnly: bool(env.MAIL_LOG_ONLY, false),
    // paypal
    paypalEnv: env.PAYPAL_ENV ?? "sandbox", // "live" | "sandbox"
    paypalClientId: env.PAYPAL_CLIENT_ID ?? "",
    paypalSecret: env.PAYPAL_CLIENT_SECRET ?? "",
    paypalWebhookId: env.PAYPAL_WEBHOOK_ID ?? "",
    supporterPlanId: env.PAYPAL_SUPPORTER_PLAN_ID ?? "",
    supporterMonthlyPlutonium: Number(env.SUPPORTER_MONTHLY_PLUTONIUM ?? 300),
    supporterPriceLabel: env.SUPPORTER_PRICE_LABEL ?? "$4.99/month",
    newsPath: env.NEWS_PATH ?? "./news.json",
    checkinHoldMs: Number(env.CHECKIN_HOLD_MS ?? 15000),
    // Optional. When unset, /join_verify skips Cloudflare siteverify so the
    // always-pass test site key keeps working. Do not require a real widget
    // until a production secret is added.
    turnstileSecret: env.TURNSTILE_SECRET ?? "",
    // Game records (replays): per-record and total caps on stored (gzipped) size.
    gameRecordMaxBodyBytes: Number(env.GAME_RECORD_MAX_BODY_BYTES ?? 32 * 1024 * 1024),
    gameRecordMaxRawBytes: Number(env.GAME_RECORD_MAX_RAW_BYTES ?? 64 * 1024 * 1024),
    gameRecordMaxBytes: Number(env.GAME_RECORD_MAX_BYTES ?? 8 * 1024 * 1024),
    gameRecordsTotalBytes: Number(env.GAME_RECORDS_TOTAL_BYTES ?? 1024 * 1024 * 1024),
    // Plutonium pricing (approved by Michael 2026-11-27)
    customRatePerDollar: 20,
    customMin: 20,
    customMax: 2000,
    ...overrides,
  };
  c.paypalApi = c.paypalEnv === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";
  return c;
}
