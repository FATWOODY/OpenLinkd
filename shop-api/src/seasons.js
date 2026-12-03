// OPENLINKD seasons (revision 1). Each season is 6 weeks and starts on a
// Monday 00:00 America/Chicago. Season 1 is the 6 weeks from Monday
// 2026-11-30, but tracking began with the deploy that added seasons on
// 2026-12-03, so it is shorter in practice. Seasons rank the Caps a player
// EARNED in that season from server-verified play: public and private games
// and challenge payouts. Single-player Caps (browser-reported) and Caps bought
// with Plutonium do not count. Balances are never touched: season Caps are a
// separate tally (season_caps). When a season ends, its top 10 (ties broken by
// who reached the total first) get that season's exclusive border and title,
// once (season_settled + INSERT OR IGNORE into identity_unlocks).
// The client shows the dates the API returns (GET /public/season).
import { midnightUtc } from "./challenges.js";

export const SEASON_RULES = Object.freeze({
  revision: 1,
  timeZone: "America/Chicago",
  weeks: 6,
  firstStart: "2026-11-30", // a Monday
  trackingSince: "2026-12-03",
  topN: 10,
});
const DAY = 86_400_000;
const FIRST = Date.UTC(2026, 10, 30);

/** Start and end (UTC ms) of season n (1-based). */
export function seasonWindow(n) {
  const startDay = FIRST + (n - 1) * SEASON_RULES.weeks * 7 * DAY;
  return { season: n, name: `Season ${n}`, startsAt: midnightUtc(startDay), endsAt: midnightUtc(startDay + SEASON_RULES.weeks * 7 * DAY) };
}
/** The season containing `ms` (season 1 before it began). */
export function seasonAt(ms) {
  let n = Math.max(1, Math.floor((ms - midnightUtc(FIRST)) / (SEASON_RULES.weeks * 7 * DAY)) + 1);
  while (n > 1 && ms < seasonWindow(n).startsAt) n--;
  while (ms >= seasonWindow(n).endsAt) n++;
  return seasonWindow(n);
}

export const SEASONS_SCHEMA = `
CREATE TABLE IF NOT EXISTS season_caps (
  season INTEGER NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  caps INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL,
  PRIMARY KEY (season, user_id)
);
CREATE INDEX IF NOT EXISTS season_caps_board ON season_caps(season, caps DESC, updated_at ASC);
CREATE TABLE IF NOT EXISTS season_settled (season INTEGER PRIMARY KEY, settled_at INTEGER NOT NULL, winners TEXT NOT NULL);
`;

export function createSeasons(db, { now = () => Date.now(), unlock }) {
  db.exec(SEASONS_SCHEMA);
  /** Add Caps earned from verified play to the current season. */
  function addEarned(userId, amount) {
    if (!(amount > 0)) return;
    const s = seasonAt(now()).season;
    db.prepare(`INSERT INTO season_caps(season,user_id,caps,updated_at) VALUES (?,?,?,?)
      ON CONFLICT(season,user_id) DO UPDATE SET caps=caps+excluded.caps, updated_at=excluded.updated_at`).run(s, userId, Math.floor(amount), now());
  }
  const boardRows = (season, limit) => db.prepare(`SELECT sc.user_id, sc.caps, u.public_id, u.username FROM season_caps sc JOIN users u ON u.id=sc.user_id
    WHERE sc.season=? AND sc.caps>0 ORDER BY sc.caps DESC, sc.updated_at ASC, u.username_lc ASC LIMIT ?`).all(season, limit);
  /** Award every finished, unsettled season's top 10. Idempotent. Returns seasons settled now. */
  function settle() {
    const cur = seasonAt(now()).season;
    const done = [];
    for (let s = 1; s < cur; s++) {
      if (db.prepare("SELECT 1 FROM season_settled WHERE season=?").get(s)) continue;
      db.exec("BEGIN IMMEDIATE");
      try {
        if (!db.prepare("SELECT 1 FROM season_settled WHERE season=?").get(s)) {
          const top = boardRows(s, SEASON_RULES.topN);
          for (const r of top) {
            unlock(r.user_id, `border:season:${s}`, `season ${s} top ${SEASON_RULES.topN}`);
            unlock(r.user_id, `title:season:${s}`, `season ${s} top ${SEASON_RULES.topN}`);
          }
          db.prepare("INSERT INTO season_settled(season,settled_at,winners) VALUES (?,?,?)")
            .run(s, now(), JSON.stringify(top.map((r, i) => ({ rank: i + 1, publicId: r.public_id, username: r.username, caps: r.caps }))));
          done.push(s);
        }
        db.exec("COMMIT");
      } catch (e) { db.exec("ROLLBACK"); throw e; }
    }
    return done;
  }
  /** The current season and its board; `userId` adds the caller's standing. */
  function current(userId = null, limit = 50) {
    settle();
    const w = seasonAt(now());
    const top = boardRows(w.season, limit).map((r, i) => ({ rank: i + 1, publicId: r.public_id, username: r.username, caps: r.caps }));
    let me = null;
    if (userId) {
      const row = db.prepare("SELECT caps, updated_at FROM season_caps WHERE season=? AND user_id=?").get(w.season, userId);
      const caps = row?.caps ?? 0;
      const lc = db.prepare("SELECT username_lc FROM users WHERE id=?").get(userId)?.username_lc ?? "";
      // Same order as the board: caps, then who got there first, then name.
      const rank = caps > 0 ? Number(db.prepare(`SELECT COUNT(*) AS n FROM season_caps sc JOIN users u ON u.id=sc.user_id WHERE sc.season=? AND sc.caps>0
        AND (sc.caps>? OR (sc.caps=? AND (sc.updated_at<? OR (sc.updated_at=? AND u.username_lc<?))))`)
        .get(w.season, caps, caps, row.updated_at, row.updated_at, lc).n) + 1 : null;
      me = { caps, rank };
    }
    const prev = w.season > 1 ? db.prepare("SELECT winners FROM season_settled WHERE season=?").get(w.season - 1) : null;
    return { revision: SEASON_RULES.revision, ...w, trackingSince: SEASON_RULES.trackingSince, topN: SEASON_RULES.topN,
      reward: `${w.name} Top ${SEASON_RULES.topN} border and title`, top, me,
      previous: prev ? { season: w.season - 1, winners: JSON.parse(prev.winners) } : null };
  }
  return { addEarned, settle, current };
}
