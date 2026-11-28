import crypto from "node:crypto";
import { SignJWT, exportJWK, generateKeyPair, importJWK, jwtVerify } from "jose";

// ---- passwords: scrypt (Node built-in, memory-hard). Format: scrypt$N$r$p$salt$hash
const N = 16384, R = 8, P = 1, KEYLEN = 64;
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(pw, salt, KEYLEN, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64url")}$${h.toString("base64url")}`;
}
export function verifyPassword(pw, stored) {
  const [alg, n, r, p, salt, hash] = String(stored).split("$");
  if (alg !== "scrypt") return false;
  const expected = Buffer.from(hash, "base64url");
  const got = crypto.scryptSync(pw, Buffer.from(salt, "base64url"), expected.length,
    { N: Number(n), r: Number(r), p: Number(p), maxmem: 64 * 1024 * 1024 });
  return crypto.timingSafeEqual(expected, got);
}
// Equalise timing for unknown accounts.
const DUMMY = hashPassword(crypto.randomBytes(12).toString("hex"));
export function verifyDummy(pw) { verifyPassword(pw, DUMMY); return false; }

// ---- opaque tokens (sessions, email links): only a SHA-256 is stored
export const newToken = () => crypto.randomBytes(32).toString("base64url");
export const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

// ---- ids
export const uuidToB64u = (uuid) => Buffer.from(uuid.replace(/-/g, ""), "hex").toString("base64url");
export const newPublicId = () => crypto.randomBytes(6).toString("base64url");

// ---- validation
export const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
export const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
export const PASSWORD_MIN = 10;

// ---- JWT (EdDSA / Ed25519), the shape the game server's jwt.ts verifies
export async function loadSigningKey(db) {
  const row = db.prepare("SELECT v FROM meta WHERE k='jwk_private'").get();
  let jwk;
  if (row) jwk = JSON.parse(row.v);
  else {
    const { privateKey } = await generateKeyPair("EdDSA", { crv: "Ed25519", extractable: true });
    jwk = await exportJWK(privateKey);
    db.prepare("INSERT INTO meta(k,v) VALUES ('jwk_private',?)").run(JSON.stringify(jwk));
  }
  const kid = sha256(jwk.x).slice(0, 16);
  const privateKey = await importJWK({ ...jwk, alg: "EdDSA" }, "EdDSA");
  const publicJwk = { kty: "OKP", crv: "Ed25519", x: jwk.x, alg: "EdDSA", use: "sig", kid };
  const publicKey = await importJWK(publicJwk, "EdDSA");
  return { privateKey, publicKey, publicJwk, kid };
}

export async function signAccessToken(keys, cfg, user) {
  return new SignJWT({ ...(user.role ? { role: user.role } : {}), provider: "password" })
    .setProtectedHeader({ alg: "EdDSA", kid: keys.kid })
    .setJti(crypto.randomUUID())
    .setSubject(uuidToB64u(user.id))
    .setIssuer(cfg.publicBase)
    .setAudience(cfg.audience)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + cfg.jwtTtlSec)
    .sign(keys.privateKey);
}

export async function verifyAccessToken(keys, cfg, token) {
  const { payload } = await jwtVerify(token, keys.publicKey, {
    algorithms: ["EdDSA"], issuer: cfg.publicBase, audience: cfg.audience,
  });
  const hex = Buffer.from(payload.sub, "base64url").toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
