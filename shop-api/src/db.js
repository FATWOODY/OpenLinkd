import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const SCHEMA = `
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,                 -- uuid (JWT sub = base64url of its bytes)
  public_id TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL,
  username_lc TEXT NOT NULL UNIQUE,    -- case-insensitive uniqueness
  discriminator TEXT NOT NULL,
  email TEXT NOT NULL,
  email_lc TEXT NOT NULL UNIQUE,
  email_verified_at INTEGER,
  pw_hash TEXT NOT NULL,
  role TEXT,
  hard INTEGER NOT NULL DEFAULT 0,     -- Plutonium
  soft INTEGER NOT NULL DEFAULT 0,     -- Caps
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked_at INTEGER
);
CREATE TABLE IF NOT EXISTS email_tokens (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS flares (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, flare TEXT NOT NULL, source TEXT, created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, flare)
);
-- every balance change; ref is unique so a replayed credit/debit is a no-op
CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES users(id),
  currency TEXT NOT NULL, delta INTEGER NOT NULL, reason TEXT NOT NULL, ref TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
  paypal_order_id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL, item TEXT NOT NULL, amount_hard INTEGER NOT NULL, usd_cents INTEGER NOT NULL,
  status TEXT NOT NULL, capture_id TEXT, created_at INTEGER NOT NULL, completed_at INTEGER
);
CREATE TABLE IF NOT EXISTS subscriptions (
  paypal_sub_id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), plan_id TEXT NOT NULL,
  status TEXT NOT NULL, current_period_end INTEGER, cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS game_records (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, user_id TEXT, size INTEGER NOT NULL, data BLOB NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS game_records_created ON game_records(created_at);
CREATE TABLE IF NOT EXISTS webhook_events (id TEXT PRIMARY KEY, type TEXT NOT NULL, received_at INTEGER NOT NULL);
`;

export function openDb(file) {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  return db;
}

export function tx(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const r = fn();
    db.exec("COMMIT");
    return r;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/** Credit/debit a wallet once per `ref`. Returns false if `ref` was already applied. Throws on overdraft. */
export function applyLedger(db, userId, currency, delta, reason, ref) {
  if (db.prepare("SELECT 1 FROM ledger WHERE ref=?").get(ref)) return false;
  const col = currency === "hard" ? "hard" : "soft";
  const u = db.prepare(`SELECT ${col} AS bal FROM users WHERE id=?`).get(userId);
  if (!u) throw new Error("no such user");
  if (delta < 0 && u.bal + delta < 0) {
    const err = new Error("Insufficient balance");
    err.code = "insufficient_balance";
    throw err;
  }
  db.prepare(`UPDATE users SET ${col}=${col}+? WHERE id=?`).run(delta, userId);
  db.prepare("INSERT INTO ledger(user_id,currency,delta,reason,ref,created_at) VALUES (?,?,?,?,?,?)")
    .run(userId, currency, delta, reason, ref, Date.now());
  return true;
}
