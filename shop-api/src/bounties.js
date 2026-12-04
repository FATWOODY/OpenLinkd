// OPENLINKD bounties (revision 1). A signed-in player with a verified email
// stakes Caps on one of the Most Wanted: the top 10 accounts by verified
// public wins in the last 30 days, plus the reigning tournament champion.
// The stake leaves the staker's balance at once and is held in escrow
// (ledger ref bounty:stake:<id>). Whoever eliminates the target in a PUBLIC
// game (60 s or longer, the game started after the bounty was placed) with a
// signed-in account collects every bounty on them that they are allowed to,
// read from the server's archived game record (the target's killedBy).
// Anti-abuse: no bounty on yourself; the staker never collects their own
// bounty; nobody collects from a target or a staker who is their friend or
// in their clan (and a staker cannot target a friend or clanmate). Private,
// single-player and guest kills never pay. Limits: 100 to 5,000 Caps per
// bounty, 3 active bounties per staker, one active bounty per staker per
// target. A bounty nobody collects within 7 days is refunded in full
// (ledger ref bounty:refund:<id>), as is one whose target account is gone.
// Caps only, cosmetic economy: nothing changes how a game plays.
export const BOUNTY_RULES = Object.freeze({
  revision: 1, min: 100, max: 5000, maxActivePerStaker: 3, days: 7, wantedSize: 10, wantedWindowDays: 30, minGameSeconds: 60,
});
const DAY = 86_400_000;

export const BOUNTY_SCHEMA = `
CREATE TABLE IF NOT EXISTS bounties (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  staker_id TEXT NOT NULL, target_id TEXT NOT NULL, amount INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active', -- active | paid | refunded
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  collector_id TEXT, game_id TEXT, closed_at INTEGER
);
CREATE INDEX IF NOT EXISTS bounties_target ON bounties(target_id, status);
CREATE INDEX IF NOT EXISTS bounties_staker ON bounties(staker_id, status);
`;

export function createBounties(db, { now = () => Date.now(), applyLedger, reigning = () => null }) {
  db.exec(BOUNTY_SCHEMA);
  const R = BOUNTY_RULES;
  const hasTable = (t) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t));
  /** Friends either way, or members of the same clan. */
  function related(a, b) {
    if (!a || !b || a === b) return a === b;
    if (hasTable("friends") && db.prepare("SELECT 1 FROM friends WHERE (user_id=? AND friend_id=?) OR (user_id=? AND friend_id=?)").get(a, b, b, a)) return true;
    if (hasTable("clan_members")) {
      const ca = db.prepare("SELECT clan_id FROM clan_members WHERE user_id=?").get(a);
      const cb = db.prepare("SELECT clan_id FROM clan_members WHERE user_id=?").get(b);
      if (ca && cb && ca.clan_id === cb.clan_id) return true;
    }
    return false;
  }
  const user = (id) => db.prepare("SELECT id, public_id, username FROM users WHERE id=?").get(id);

  /** Most Wanted: user ids, best first. */
  function wantedIds() {
    const since = now() - R.wantedWindowDays * DAY;
    const ids = db.prepare(`SELECT user_id, COUNT(*) AS wins, MAX(start) AS last FROM game_players
      WHERE game_type='Public' AND result='victory' AND duration >= ? AND start >= ? GROUP BY user_id
      ORDER BY wins DESC, last ASC, user_id ASC LIMIT ?`).all(R.minGameSeconds, since, R.wantedSize);
    const out = ids.map((r) => ({ userId: r.user_id, wins: Number(r.wins) }));
    const champ = reigning();
    if (champ && !out.some((o) => o.userId === champ.userId)) out.push({ userId: champ.userId, wins: null, champion: true });
    else if (champ) out.find((o) => o.userId === champ.userId).champion = true;
    return out;
  }
  const activeOn = (targetId) => db.prepare("SELECT * FROM bounties WHERE target_id=? AND status='active' ORDER BY created_at").all(targetId);

  function place(staker, { targetPublicId, amount }) {
    if (!staker.email_verified_at) return { status: 403, body: { error: "email_unverified" } };
    if (!Number.isInteger(amount) || amount < R.min || amount > R.max) return { status: 400, body: { error: "bad_amount" } };
    const target = db.prepare("SELECT id FROM users WHERE public_id=?").get(String(targetPublicId ?? ""));
    if (!target) return { status: 404, body: { error: "unknown_target" } };
    if (target.id === staker.id) return { status: 400, body: { error: "self_bounty" } };
    if (!wantedIds().some((w) => w.userId === target.id)) return { status: 400, body: { error: "not_wanted" } };
    if (related(staker.id, target.id)) return { status: 400, body: { error: "related" } };
    const t = now();
    db.exec("BEGIN IMMEDIATE");
    try {
      const mine = db.prepare("SELECT target_id FROM bounties WHERE staker_id=? AND status='active'").all(staker.id);
      if (mine.length >= R.maxActivePerStaker) { db.exec("ROLLBACK"); return { status: 409, body: { error: "too_many" } }; }
      if (mine.some((m) => m.target_id === target.id)) { db.exec("ROLLBACK"); return { status: 409, body: { error: "already_on_target" } }; }
      const id = Number(db.prepare("INSERT INTO bounties(staker_id,target_id,amount,created_at,expires_at) VALUES (?,?,?,?,?)")
        .run(staker.id, target.id, amount, t, t + R.days * DAY).lastInsertRowid);
      applyLedger(db, staker.id, "soft", -amount, "bounty stake", `bounty:stake:${id}`);
      db.exec("COMMIT");
      return { status: 200, body: { id, amount, expiresAt: t + R.days * DAY } };
    } catch (e) {
      db.exec("ROLLBACK");
      if (e.code === "insufficient_balance") return { status: 400, body: { error: "insufficient_balance" } };
      throw e;
    }
  }

  /**
   * Pay bounties from one verified public game record. Call inside the
   * processRecord transaction. `accounts` maps record clientID -> user id.
   */
  function recordGame({ gameId, gameType, start, durationSec, players, accounts }) {
    if (gameType !== "Public" || !(durationSec >= R.minGameSeconds)) return [];
    const paid = [];
    for (const p of players) {
      const targetId = accounts.get(String(p?.clientID));
      const killer = p?.stats?.killedBy;
      if (!targetId || typeof killer !== "string") continue;
      const collectorId = accounts.get(killer);
      if (!collectorId || collectorId === targetId) continue;
      if (related(collectorId, targetId)) continue;
      for (const b of activeOn(targetId)) {
        if (b.created_at > start || b.expires_at <= start) continue;
        if (b.staker_id === collectorId || related(collectorId, b.staker_id)) continue;
        if (applyLedger(db, collectorId, "soft", b.amount, "bounty collected", `bounty:pay:${b.id}`)) {
          db.prepare("UPDATE bounties SET status='paid', collector_id=?, game_id=?, closed_at=? WHERE id=? AND status='active'").run(collectorId, gameId, now(), b.id);
          paid.push({ id: b.id, collectorId, targetId, amount: b.amount });
        }
      }
    }
    return paid;
  }

  /** Refund expired bounties and ones whose target is gone. Idempotent. */
  function expire() {
    const t = now();
    const rows = db.prepare(`SELECT b.* FROM bounties b LEFT JOIN users u ON u.id=b.target_id
      WHERE b.status='active' AND (b.expires_at <= ? OR u.id IS NULL)`).all(t);
    let n = 0;
    for (const b of rows) {
      db.exec("BEGIN IMMEDIATE");
      try {
        if (user(b.staker_id)) applyLedger(db, b.staker_id, "soft", b.amount, "bounty refund", `bounty:refund:${b.id}`);
        db.prepare("UPDATE bounties SET status='refunded', closed_at=? WHERE id=? AND status='active'").run(t, b.id);
        db.exec("COMMIT"); n++;
      } catch (e) { db.exec("ROLLBACK"); throw e; }
    }
    return n;
  }

  function board(userId = null) {
    expire();
    const wanted = wantedIds().map((w, i) => {
      const u = user(w.userId);
      const act = activeOn(w.userId);
      return { rank: i + 1, publicId: u?.public_id ?? null, username: u?.username ?? "?", wins: w.wins, champion: Boolean(w.champion),
        bounty: act.reduce((a, b) => a + b.amount, 0), bounties: act.length,
        you: userId === w.userId, canTarget: Boolean(userId && userId !== w.userId && !related(userId, w.userId)) };
    });
    const recent = db.prepare("SELECT * FROM bounties WHERE status='paid' ORDER BY closed_at DESC LIMIT 10").all().map((b) => ({
      amount: b.amount, collector: user(b.collector_id)?.username ?? "?", target: user(b.target_id)?.username ?? "?", at: b.closed_at, gameId: b.game_id }));
    const mine = userId ? db.prepare("SELECT * FROM bounties WHERE staker_id=? ORDER BY created_at DESC LIMIT 20").all(userId).map((b) => ({
      id: b.id, amount: b.amount, status: b.status, target: user(b.target_id)?.username ?? "?", createdAt: b.created_at, expiresAt: b.expires_at,
      collector: b.collector_id ? user(b.collector_id)?.username ?? "?" : null })) : null;
    const collected = userId ? Number(db.prepare("SELECT COALESCE(SUM(amount),0) s FROM bounties WHERE collector_id=? AND status='paid'").get(userId).s) : 0;
    return { revision: R.revision, rules: { min: R.min, max: R.max, maxActivePerStaker: R.maxActivePerStaker, days: R.days, wantedSize: R.wantedSize,
      wantedWindowDays: R.wantedWindowDays }, wanted, recent, mine, collected };
  }
  return { place, recordGame, expire, board, wantedIds, related };
}
