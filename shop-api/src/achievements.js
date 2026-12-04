// OPENLINKD achievements (revision 1): permanent milestone badges awarded on
// the server from verified game results only. Like challenges, only Public
// games of at least 60 s count (Ranked included): private lobbies can be set
// up to farm and single-player uploads come from the browser. Each badge also
// unlocks a matching name title (identity_unlocks, see mastery.js). Awarding
// walks the player's public games in order, so the same code backfills old
// match history and handles each new game; a badge records the game that
// earned it. Badges are cosmetic only.
//
// Per-game facts come from the archived record (stats.js stores them on
// game_players): elims = players and nations eliminated, nukes = atom, hydrogen
// and MIRV launches, land_ddp / land_ddt = the deepest land drawdown (peak
// then trough tiles). Games whose record was pruned before facts were stored
// have NULL facts and count only for played/win/class badges.

export const ACHIEVEMENT_RULES = Object.freeze({ revision: 1, gameTypes: ["Public"], minGameSeconds: 60 });

const TIER_COLOR = { bronze: "#d08b4c", silver: "#cbd5e1", gold: "#fbbf24", event: "#7dd3fc" };
const CLASS_NAMES = { commander: "Commander", tycoon: "Tycoon", warlord: "Warlord", admiral: "Admiral", aviator: "Aviator" };

// test(t, g): t = running totals after this game, g = this game.
export const ACHIEVEMENTS = Object.freeze([
  { id: "first_win", name: "First Victory", desc: "Win a public game", tier: "bronze", icon: "crown", test: (t) => t.wins >= 1 },
  { id: "games_10", name: "Regular", desc: "Play 10 public games", tier: "bronze", icon: "flag", test: (t) => t.games >= 10 },
  { id: "games_100", name: "Veteran", desc: "Play 100 public games", tier: "gold", icon: "flag", test: (t) => t.games >= 100 },
  { id: "wins_10", name: "Warlord of Ten", desc: "Win 10 public games", tier: "silver", icon: "crown", test: (t) => t.wins >= 10 },
  { id: "no_nukes", name: "Clean Hands", desc: "Win a public game without launching a nuke", tier: "silver", icon: "dove",
    test: (t, g) => g.won && g.nukes === 0 },
  { id: "comeback", name: "Comeback", desc: "Win a public game after losing 75% of your land", tier: "gold", icon: "phoenix",
    test: (t, g) => g.won && g.ddp > 0 && g.ddt !== null && g.ddt <= g.ddp * 0.25 },
  { id: "crowd_win", name: "Last One Standing", desc: "Win a public game with 5 or more people in it", tier: "silver", icon: "crown",
    test: (t, g) => g.won && g.humans >= 5 },
  { id: "elim_10", name: "Hunter", desc: "Eliminate 10 players or nations", tier: "bronze", icon: "skull", test: (t) => t.elims >= 10 },
  { id: "elim_100", name: "Executioner", desc: "Eliminate 100 players or nations", tier: "gold", icon: "skull", test: (t) => t.elims >= 100 },
  ...Object.entries(CLASS_NAMES).map(([c, name]) => ({
    id: `win_${c}`, name: `${name} Victor`, desc: `Win a public game as ${name}`, tier: "silver", icon: "star", playerClass: c,
    test: (t, g) => g.won && g.cls === c,
  })),
  // Awarded by tournaments.js (win a Saturday Showdown), never by the scan.
  { id: "tourney_champion", name: "Tournament Champion", desc: "Win a Saturday Showdown tournament", tier: "gold", icon: "crown", manual: true },
  // Awarded by clanwars.js (score for the winning side of a clan war), never by the scan.
  { id: "clan_war_victor", name: "War Victor", desc: "Score for your clan in a clan war it wins", tier: "silver", icon: "flag", manual: true },
  // Awarded by events.js (finish every Winter 2026 challenge), never by the scan.
  { id: "winter_2026", name: "Winter 2026", desc: "Finish every Winter 2026 event challenge (December 2026 only)", tier: "event", icon: "snowflake",
    event: "winter2026" },
]);
const BY_ID = new Map(ACHIEVEMENTS.map((a) => [a.id, a]));

/** Public description of an achievement (no test function). */
export function achievementInfo(id) {
  const a = BY_ID.get(id);
  if (!a) return null;
  return { id: a.id, name: a.name, desc: a.desc, tier: a.tier, icon: a.icon, color: TIER_COLOR[a.tier], ...(a.event ? { event: a.event } : {}),
    ...(a.playerClass ? { playerClass: a.playerClass } : {}) };
}

export const ACHIEVEMENTS_SCHEMA = `
CREATE TABLE IF NOT EXISTS achievements (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  achievement TEXT NOT NULL, game_id TEXT, achieved_at INTEGER NOT NULL, created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, achievement)
);
`;

export function createAchievements(db, { now = () => Date.now(), unlock }) {
  db.exec(ACHIEVEMENTS_SCHEMA);
  const types = ACHIEVEMENT_RULES.gameTypes.map((t) => `'${t}'`).join(",");
  const have = (userId) => new Set(db.prepare("SELECT achievement FROM achievements WHERE user_id=?").all(userId).map((r) => r.achievement));

  function award(userId, id, gameId, at) {
    if (!BY_ID.has(id)) return false;
    const r = db.prepare("INSERT OR IGNORE INTO achievements(user_id,achievement,game_id,achieved_at,created_at) VALUES (?,?,?,?,?)")
      .run(userId, id, gameId ?? null, at, now());
    unlock(userId, `title:ach:${id}`, `achievement:${id}`);
    return r.changes > 0;
  }

  /** Walk the player's verified public games in order and award what they reached. Returns new ids. */
  function scan(userId) {
    const got = have(userId);
    const todo = ACHIEVEMENTS.filter((a) => a.test && !got.has(a.id));
    if (!todo.length) return [];
    const rows = db.prepare(`SELECT game_id, result, start, duration, player_class, total_players, elims, nukes, land_ddp, land_ddt
      FROM game_players WHERE user_id=? AND game_type IN (${types}) AND duration >= ? ORDER BY start ASC, game_id ASC`)
      .all(userId, ACHIEVEMENT_RULES.minGameSeconds);
    const t = { games: 0, wins: 0, elims: 0 };
    const fresh = [];
    for (const r of rows) {
      const g = { won: r.result === "victory", cls: r.player_class ?? "commander", humans: Number(r.total_players ?? 0),
        nukes: r.nukes === null ? null : Number(r.nukes), ddp: Number(r.land_ddp ?? 0), ddt: r.land_ddt === null ? null : Number(r.land_ddt) };
      t.games++; if (g.won) t.wins++; t.elims += Number(r.elims ?? 0);
      for (const a of todo) {
        if (got.has(a.id)) continue;
        if (a.id === "no_nukes" && g.nukes === null) continue; // unknown, not "none"
        if (a.test(t, g)) {
          got.add(a.id);
          if (award(userId, a.id, r.game_id, Number(r.start) + Number(r.duration) * 1000)) fresh.push(a.id);
        }
      }
    }
    return fresh;
  }
  /** Scan every account with public games (startup backfill). */
  function backfill() {
    let n = 0;
    for (const { user_id } of db.prepare(`SELECT DISTINCT user_id FROM game_players WHERE game_type IN (${types})`).all()) n += scan(user_id).length;
    return n;
  }
  function list(userId) {
    const rows = new Map(db.prepare("SELECT achievement, game_id, achieved_at FROM achievements WHERE user_id=?").all(userId).map((r) => [r.achievement, r]));
    return {
      revision: ACHIEVEMENT_RULES.revision, gameTypes: ACHIEVEMENT_RULES.gameTypes,
      earned: rows.size, total: ACHIEVEMENTS.length,
      achievements: ACHIEVEMENTS.map((a) => {
        const r = rows.get(a.id);
        return { ...achievementInfo(a.id), earned: Boolean(r), gameId: r?.game_id ?? null, achievedAt: r?.achieved_at ?? null };
      }),
    };
  }
  /** /users/@me player.achievements.player rows (upstream shape). */
  function meRows(userId) {
    return db.prepare("SELECT achievement, game_id, achieved_at FROM achievements WHERE user_id=? ORDER BY achieved_at").all(userId)
      .map((r) => ({ achievement: r.achievement, game: r.game_id, achievedAt: new Date(r.achieved_at).toISOString() }));
  }
  return { scan, backfill, award, list, meRows, info: achievementInfo };
}
