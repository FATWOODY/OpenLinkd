// OPENLINKD weekly tournament (revision 1): "Saturday Showdown".
// Every Saturday, 8:00 to 10:00 PM America/Chicago. Signed-in accounts with
// a verified email sign up any time before the window closes. Rounds are the
// Ranked FFA lobbies (trusted-only, standard settings, fixed map pool): every
// RATED Ranked FFA game (2+ signed-in players and a winner) that a signed-up
// player STARTS inside the window, after signing up, scores points:
//   2 per signed-in player you finished ahead of, +5 for the win,
//   +1 per player or nation eliminated (max 3).
// Your best 3 games count. Ties: more wins in those games, then whoever
// reached their total first. Results are final at 11:00 PM CT (games that
// start before 10 PM may still be finishing). With 2 or more scorers the
// system pays a Caps prize pool (not taken from players):
//   pool = min(15000, 3000 + 1000 per scorer), split 50/30/20 to the top 3,
// and the winner gets the "Reigning Champion" title for the week (until the
// next tournament's results) plus the permanent Tournament Champion badge.
// Cosmetic titles and Caps only; nothing changes how a game plays.
import { midnightUtc, periodsAt } from "./challenges.js";

export const TOURNAMENT_RULES = Object.freeze({
  revision: 1, timeZone: "America/Chicago", name: "Saturday Showdown",
  startHour: 20, endHour: 22, finalHour: 23, bestOf: 3, minScorers: 2,
  pointsPerAhead: 2, winBonus: 5, elimCap: 3,
  pool: { base: 3000, perScorer: 1000, max: 15000 }, split: [0.5, 0.3, 0.2],
  reignDays: 7, achievement: "tourney_champion", firstId: "2026-12-05",
});
const DAY = 86_400_000;
const HOUR = 3_600_000;
const iso = (dayUtc) => new Date(dayUtc).toISOString().slice(0, 10);

/** Window of the tournament held on the Saturday `satUtc` (UTC midnight of that date). */
export function tournamentWindow(satUtc) {
  const mid = midnightUtc(satUtc);
  const R = TOURNAMENT_RULES;
  return { id: iso(satUtc), startsAt: mid + R.startHour * HOUR, endsAt: mid + R.endHour * HOUR, finalAt: mid + R.finalHour * HOUR };
}
/** The tournament whose results are not final yet at `ms` (this Saturday's, or next week's). */
export function tournamentAt(ms) {
  const monday = Date.parse(`${periodsAt(ms).weekly.key.slice(2)}T00:00:00Z`);
  let w = tournamentWindow(monday + 5 * DAY);
  if (ms >= w.finalAt) w = tournamentWindow(monday + 12 * DAY);
  return w;
}
export const prevTournament = (w) => tournamentWindow(Date.parse(`${w.id}T00:00:00Z`) - 7 * DAY);
export function prizePool(scorers) {
  const P = TOURNAMENT_RULES.pool;
  return scorers < TOURNAMENT_RULES.minScorers ? 0 : Math.min(P.max, P.base + P.perScorer * scorers);
}

export const TOURNAMENT_SCHEMA = `
CREATE TABLE IF NOT EXISTS tournament_entries (
  tid TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  signed_at INTEGER NOT NULL, PRIMARY KEY (tid, user_id)
);
CREATE TABLE IF NOT EXISTS tournament_settled (
  tid TEXT PRIMARY KEY, settled_at INTEGER NOT NULL, scorers INTEGER NOT NULL, pool INTEGER NOT NULL, champion_id TEXT
);
CREATE TABLE IF NOT EXISTS tournament_results (
  tid TEXT NOT NULL, place INTEGER NOT NULL, user_id TEXT NOT NULL, username TEXT NOT NULL,
  points INTEGER NOT NULL, games INTEGER NOT NULL, wins INTEGER NOT NULL, prize INTEGER NOT NULL,
  PRIMARY KEY (tid, user_id)
);
`;

/** Rank key inside one game: lower is better (win, alive at the end, then later death). */
const rankKey = (r) => (r.result === "victory" ? 0 : r.placement === null || r.placement === undefined ? 1 : 1 + Number(r.placement));

export function createTournaments(db, { now = () => Date.now(), applyLedger, achievements }) {
  db.exec(TOURNAMENT_SCHEMA);
  const R = TOURNAMENT_RULES;

  /** Live standings for a tournament window from verified ranked games. */
  function standings(w) {
    const rows = db.prepare(`SELECT gp.game_id, gp.user_id, gp.username, gp.result, gp.placement, gp.elims, gp.start
      FROM game_players gp JOIN tournament_entries e ON e.user_id=gp.user_id AND e.tid=?
      WHERE gp.game_type='Public' AND gp.ranked=1 AND gp.rk_after IS NOT NULL AND gp.duration >= 60
        AND gp.start >= ? AND gp.start < ? AND gp.start >= e.signed_at`).all(w.id, w.startsAt, w.endsAt);
    const field = new Map();
    const fieldOf = (gameId) => {
      if (!field.has(gameId)) field.set(gameId, db.prepare("SELECT user_id, result, placement FROM game_players WHERE game_id=?").all(gameId));
      return field.get(gameId);
    };
    const per = new Map();
    for (const r of rows) {
      const mine = rankKey(r);
      const ahead = fieldOf(r.game_id).filter((o) => o.user_id !== r.user_id && rankKey(o) > mine).length;
      const won = r.result === "victory";
      const points = R.pointsPerAhead * ahead + (won ? R.winBonus : 0) + Math.min(R.elimCap, Number(r.elims ?? 0));
      if (!per.has(r.user_id)) per.set(r.user_id, { userId: r.user_id, username: r.username, games: [] });
      per.get(r.user_id).games.push({ gameId: r.game_id, points, won, ahead, start: Number(r.start) });
    }
    const out = [...per.values()].map((p) => {
      const best = [...p.games].sort((a, b) => b.points - a.points || a.start - b.start).slice(0, R.bestOf);
      return { userId: p.userId, username: p.username, points: best.reduce((a, g) => a + g.points, 0), wins: best.filter((g) => g.won).length,
        played: p.games.length, counted: best.length, reachedAt: Math.max(...best.map((g) => g.start)), best };
    });
    out.sort((a, b) => b.points - a.points || b.wins - a.wins || a.reachedAt - b.reachedAt || (a.userId < b.userId ? -1 : 1));
    return out;
  }

  /** Pay out every finished tournament not settled yet. Idempotent. Returns settled ids. */
  function settle() {
    const t = now();
    const done = [];
    // Only the last few weeks can be unsettled (the API settles hourly).
    let w = prevTournament(tournamentAt(t));
    for (let i = 0; i < 4 && w.finalAt <= t; i++, w = prevTournament(w)) {
      if (w.id < R.firstId) break;
      if (db.prepare("SELECT 1 FROM tournament_settled WHERE tid=?").get(w.id)) continue;
      const entrants = db.prepare("SELECT COUNT(*) n FROM tournament_entries WHERE tid=?").get(w.id).n;
      if (!entrants && w.finalAt < t - 14 * DAY) continue;
      const st = standings(w);
      const pool = prizePool(st.length);
      const champion = pool > 0 ? st[0].userId : null;
      db.exec("BEGIN IMMEDIATE");
      try {
        st.forEach((s, i) => {
          const prize = pool > 0 && i < R.split.length ? Math.floor(pool * R.split[i]) : 0;
          if (prize > 0) applyLedger(db, s.userId, "soft", prize, `tournament ${w.id} place ${i + 1}`, `tourney:${w.id}:${i + 1}:${s.userId}`);
          db.prepare("INSERT OR IGNORE INTO tournament_results(tid,place,user_id,username,points,games,wins,prize) VALUES (?,?,?,?,?,?,?,?)")
            .run(w.id, i + 1, s.userId, s.username, s.points, s.counted, s.wins, prize);
        });
        if (champion) achievements.award(champion, R.achievement, null, t);
        db.prepare("INSERT INTO tournament_settled(tid,settled_at,scorers,pool,champion_id) VALUES (?,?,?,?,?)").run(w.id, t, st.length, pool, champion);
        db.exec("COMMIT");
      } catch (e) { db.exec("ROLLBACK"); throw e; }
      done.push(w.id);
    }
    return done;
  }

  /** The reigning champion's user id (results of the last week), or null. */
  function reigning() {
    const t = now();
    const row = db.prepare("SELECT tid, champion_id FROM tournament_settled WHERE champion_id IS NOT NULL ORDER BY tid DESC LIMIT 1").get();
    if (!row) return null;
    const w = tournamentWindow(Date.parse(`${row.tid}T00:00:00Z`));
    return t < w.finalAt + R.reignDays * DAY ? { userId: row.champion_id, tid: row.tid } : null;
  }
  const championTitle = (userId) => {
    const r = reigning();
    return r && r.userId === userId ? [`title:champion:${r.tid.replaceAll("-", "")}`] : [];
  };

  function signup(user) {
    const w = tournamentAt(now());
    if (now() >= w.endsAt) return { status: 409, body: { error: "signups_closed" } };
    if (!user.email_verified_at) return { status: 403, body: { error: "email_unverified" } };
    db.prepare("INSERT OR IGNORE INTO tournament_entries(tid,user_id,signed_at) VALUES (?,?,?)").run(w.id, user.id, now());
    return { status: 200, body: current(user.id) };
  }
  function withdraw(userId) {
    const w = tournamentAt(now());
    if (now() >= w.startsAt) return { status: 409, body: { error: "already_started" } };
    db.prepare("DELETE FROM tournament_entries WHERE tid=? AND user_id=?").run(w.id, userId);
    return { status: 200, body: current(userId) };
  }

  const pub = (userId) => db.prepare("SELECT public_id, username FROM users WHERE id=?").get(userId);
  function current(userId = null) {
    settle();
    const t = now();
    const w = tournamentAt(t);
    const entrants = db.prepare("SELECT COUNT(*) n FROM tournament_entries WHERE tid=?").get(w.id).n;
    const st = t >= w.startsAt ? standings(w) : [];
    const row = (s, i) => ({ rank: i + 1, publicId: pub(s.userId)?.public_id ?? null, username: s.username, points: s.points,
      wins: s.wins, played: s.played, counted: s.counted });
    const prev = prevTournament(w);
    const settled = db.prepare("SELECT * FROM tournament_settled WHERE tid=?").get(prev.id);
    const results = db.prepare("SELECT * FROM tournament_results WHERE tid=? ORDER BY place LIMIT 10").all(prev.id);
    const reign = reigning();
    const champ = reign ? pub(reign.userId) : null;
    const meIdx = userId ? st.findIndex((s) => s.userId === userId) : -1;
    return {
      revision: R.revision, name: R.name, timeZone: R.timeZone,
      rules: { bestOf: R.bestOf, pointsPerAhead: R.pointsPerAhead, winBonus: R.winBonus, elimCap: R.elimCap, minScorers: R.minScorers,
        pool: R.pool, split: R.split, rounds: "Ranked FFA" },
      id: w.id, startsAt: w.startsAt, endsAt: w.endsAt, finalAt: w.finalAt,
      phase: t < w.startsAt ? "signup" : t < w.endsAt ? "live" : "finishing",
      entrants, scorers: st.length, prizePool: prizePool(st.length),
      standings: st.slice(0, 25).map(row),
      me: userId ? { signedUp: Boolean(db.prepare("SELECT 1 FROM tournament_entries WHERE tid=? AND user_id=?").get(w.id, userId)),
        rank: meIdx >= 0 ? meIdx + 1 : null, points: meIdx >= 0 ? st[meIdx].points : 0, best: meIdx >= 0 ? st[meIdx].best : [] } : null,
      champion: champ ? { publicId: champ.public_id, username: champ.username, tid: reign.tid } : null,
      previous: settled ? { id: prev.id, pool: settled.pool, scorers: settled.scorers,
        results: results.map((r) => ({ place: r.place, publicId: pub(r.user_id)?.public_id ?? null, username: r.username, points: r.points, prize: r.prize })) } : null,
    };
  }
  return { standings, settle, reigning, championTitle, signup, withdraw, current, rules: R };
}
