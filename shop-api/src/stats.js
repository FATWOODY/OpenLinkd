// Player stats, match history, leaderboards, XP levels and a basic FFA Elo,
// all derived from the game records the game servers (and the single-player
// client) archive here. Records are attributed to accounts by persistentID:
// a signed-in player's persistentID is the account id (the JWT `sub`).
//
// XP formula (OPENLINKD, formula revision 1), per attributed game:
//   played  25                   any game of at least 60 s
//   time    5 per full minute    capped at 30 minutes (150)
//   win     100                  victory (FFA, team or Humans vs Nations)
//   subtotal x game multiplier:  public 1x, private 0.75x, singleplayer 0.5x
// Games shorter than 60 s earn nothing (reason "too_short").
// Level curve: level L -> L+1 costs 100 + 20*(L-1) XP, levels 1..100.
// FFA rating: Elo, start 1000, K 32, against the mean rating of the other
// signed-in humans in the game (1000 when there are none). Victory = 1,
// defeat = 0, games with no winner are not rated. Kept in the DB; since the
// ranked release the "ffa" board and the per-game rating answer are Ranked.
import zlib from "node:zlib";
import { applyLedger, tx } from "./db.js";
import { CAPS_RULES, capToday, capsDay, computeGameCaps, levelRewards } from "./caps.js";
import { createAchievements } from "./achievements.js";
import { createChallenges } from "./challenges.js";
import { createBounties } from "./bounties.js";
import { createEvents } from "./events.js";
import { createTournaments } from "./tournaments.js";
import { createMastery } from "./mastery.js";
import { createSeasons } from "./seasons.js";

export const MAX_LEVEL = 100;
export const MAX_PRESTIGE = 10;
const MIN_GAME_SECONDS = 60;
const ELO_START = 1000;
const ELO_K = 32;
const FFA = "Free For All";
// Ranked FFA (OPENLINKD, revision 1). Ranked lobbies are public FFA lobbies the
// game server schedules with rankedType "ffa" and trusted-only entry (signed-in,
// verified accounts). A ranked game is rated when at least 2 signed-in players
// were in it and it has a winner. Pairwise Elo: every pair of players is a
// match, the winner beats everyone, the other players draw with each other.
// Change = K / (N - 1) * sum(score - expected). K 48 during the 5 placement
// games, then 32. Start 1000 each season. Tiers: 50 points each from 700
// (Iron III) up; 1750+ is Grandmaster. Not shown on the board until placed.
export const RANKED = Object.freeze({
  revision: 1, season: 1, seasonStart: "2026-11-28", start: 1000, k: 32, placementK: 48,
  placementGames: 5, minPlayers: 2, tierFloor: 700, tierStep: 50,
});
const TIER_BASES = ["Iron", "Bronze", "Silver", "Gold", "Platinum", "Diamond", "Master"];
export function rankedTier(rating) {
  const idx = Math.max(0, Math.min(21, Math.floor((rating - RANKED.tierFloor) / RANKED.tierStep)));
  if (idx >= 21) return "Grandmaster";
  return `${TIER_BASES[Math.floor(idx / 3)]} ${["III", "II", "I"][idx % 3]}`;
}
/** Display-only confidence band: shrinks with games played. */
export function rankedUncertainty(games) { return Math.max(35, Math.round(200 / Math.sqrt(Math.max(1, games)))); }
const HVN = "Humans Vs Nations";

export const STATS_SCHEMA = `
CREATE TABLE IF NOT EXISTS game_players (
  game_id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id TEXT, username TEXT NOT NULL, clan_tag TEXT,
  game_type TEXT NOT NULL, game_mode TEXT NOT NULL, mode_key TEXT NOT NULL, difficulty TEXT,
  map TEXT, player_teams TEXT, result TEXT NOT NULL,
  start INTEGER NOT NULL, duration INTEGER NOT NULL, total_players INTEGER,
  xp INTEGER NOT NULL DEFAULT 0, xp_before INTEGER NOT NULL DEFAULT 0, xp_json TEXT,
  rating_before REAL, rating_after REAL, rated_index INTEGER, expected REAL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (game_id, user_id)
);
CREATE INDEX IF NOT EXISTS game_players_user ON game_players(user_id, start DESC, game_id DESC);
CREATE TABLE IF NOT EXISTS game_processed (game_id TEXT PRIMARY KEY, processed_at INTEGER NOT NULL, attributed INTEGER NOT NULL);
`;

// ---- level curve
export function xpToNext(level) { return level >= MAX_LEVEL ? 0 : 100 + 20 * (level - 1); }
export function levelCurve() {
  const levels = []; let cum = 0;
  for (let l = 1; l <= MAX_LEVEL; l++) { levels.push({ level: l, xpToNext: xpToNext(l), cumulativeXp: cum }); cum += xpToNext(l); }
  return levels;
}
const CURVE = levelCurve();
export function positionFor(xp) {
  let level = 1;
  while (level < MAX_LEVEL && xp >= CURVE[level].cumulativeXp) level++;
  const xpInLevel = level >= MAX_LEVEL ? 0 : xp - CURVE[level - 1].cumulativeXp;
  return { prestige: 0, level, xpInLevel, xpForNext: xpToNext(level) };
}
export function progressFor(xp) {
  return { ...positionFor(xp), lifetimeXp: xp, legend: false, canPrestige: false };
}

export function computeXp({ gameType, durationSec, result }) {
  if (durationSec < MIN_GAME_SECONDS) return { eligible: false, reason: "too_short" };
  const played = 25;
  const time = Math.min(30, Math.floor(durationSec / 60)) * 5;
  const win = result === "victory" ? 100 : 0;
  const subtotal = played + time + win;
  const gamePermille = gameType === "Singleplayer" ? 500 : gameType === "Private" ? 750 : 1000;
  const total = Math.floor((subtotal * gamePermille) / 1000);
  return { eligible: true, breakdown: { leftEarly: false, played, time, placement: 0, win, firstGame: 0, feats: 0, subtotal, gamePermille, subscriberPermille: 1000, total } };
}

// ---- result of one record player
export function resultFor(player, winner) {
  if (!Array.isArray(winner) || winner.length < 2) return "incomplete";
  const ids = winner.slice(1).map(String);
  if (winner[0] === "player") return ids.includes(String(player.clientID)) ? "victory" : "defeat";
  if (winner[0] === "team") {
    if (player.team !== undefined && player.team === winner[1]) return "victory";
    return ids.slice(1).includes(String(player.clientID)) ? "victory" : "defeat";
  }
  return "defeat"; // a nation won
}
export function modeKey(config) {
  if (config?.gameMode === FFA) return FFA;
  if (config?.playerTeams === HVN) return HVN;
  return "Team";
}

// Columns added after the first release (ALTER is idempotent via table_info).
const STATS_COLUMNS = [
  ["caps_game", "INTEGER NOT NULL DEFAULT 0"], ["caps_total", "INTEGER NOT NULL DEFAULT 0"],
  ["caps_day", "TEXT"], ["caps_json", "TEXT"],
  // Ranked FFA (see RANKED below): separate from the casual FFA Elo.
  ["ranked", "INTEGER NOT NULL DEFAULT 0"], ["rk_season", "INTEGER"], ["rk_before", "REAL"], ["rk_after", "REAL"],
  ["rk_index", "INTEGER"], ["rk_expected", "REAL"], ["rk_note", "TEXT"],
  // OPENLINKD phase 2: class played and finishing place (1 = won).
  ["player_class", "TEXT"], ["placement", "INTEGER"],
  // OPENLINKD winter batch: per-game facts for achievements and events
  // (see factsOf). NULL when the record was pruned before they were stored.
  ["elims", "INTEGER"], ["nukes", "INTEGER"], ["land_peak", "INTEGER"], ["land_ddp", "INTEGER"], ["land_ddt", "INTEGER"],
];
/** Class a record player used (absent means Commander). */
export function classOf(p) {
  return typeof p?.playerClass === "string" && /^[a-z]{3,16}$/.test(p.playerClass) ? p.playerClass : "commander";
}
/** Finishing place: 1 on a win, else the engine's deathPosition (players left + 1), else null. */
export function placementOf(p, result) {
  if (result === "victory") return 1;
  const d = Number(p?.stats?.deathPosition);
  return Number.isInteger(d) && d > 1 ? d : null;
}
const num = (v) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? Math.floor(x) : 0; };
/** Facts from one record player: eliminations (players + nations), nukes launched, land peak and deepest drawdown. */
export function factsOf(p) {
  const st = p?.stats ?? {};
  const conq = Array.isArray(st.conquests) ? st.conquests : [st.conquests];
  const b = st.bombs ?? {};
  const launched = (k) => num(Array.isArray(b[k]) ? b[k][0] : 0);
  const tiles = Array.isArray(st.tiles) ? st.tiles : [];
  return { elims: num(conq[0]) + num(conq[1]), nukes: launched("abomb") + launched("hbomb") + launched("mirv"),
    landPeak: num(tiles[0]), ddp: num(tiles[1]), ddt: tiles.length > 2 ? num(tiles[2]) : null };
}
function migrate(db) {
  const have = new Set(db.prepare("PRAGMA table_info(game_players)").all().map((c) => c.name));
  for (const [name, type] of STATS_COLUMNS) if (!have.has(name)) db.exec(`ALTER TABLE game_players ADD COLUMN ${name} ${type}`);
  db.exec("CREATE INDEX IF NOT EXISTS game_players_caps_day ON game_players(user_id, caps_day)");
  db.exec("CREATE INDEX IF NOT EXISTS game_players_ranked ON game_players(rk_season, user_id, rk_index)");
}

export function createStats(db, { now = () => Date.now(), log = console } = {}) {
  db.exec(STATS_SCHEMA);
  migrate(db);
  const challenges = createChallenges(db, { now, applyLedger });
  const mastery = createMastery(db, { now });
  const seasons = createSeasons(db, { now, unlock: mastery.unlock });
  const achievements = createAchievements(db, { now, unlock: mastery.unlock });
  const events = createEvents(db, { now, applyLedger, achievements, addEarned: (u, n) => seasons.addEarned(u, n) });
  const tournaments = createTournaments(db, { now, applyLedger, achievements });
  mastery.addUnlockSource(tournaments.championTitle);
  const bounties = createBounties(db, { now, applyLedger, reigning: tournaments.reigning });
  const setFacts = (gameId, userId, p) => {
    const f = factsOf(p);
    db.prepare("UPDATE game_players SET elims=?, nukes=?, land_peak=?, land_ddp=?, land_ddt=? WHERE game_id=? AND user_id=?")
      .run(f.elims, f.nukes, f.landPeak, f.ddp, f.ddt, gameId, userId);
  };
  const userXp = (userId) => db.prepare("SELECT COALESCE(SUM(xp),0) AS x FROM game_players WHERE user_id=?").get(userId).x;
  const ffaState = (userId) => db.prepare(
    "SELECT rating_after AS r, rated_index AS n FROM game_players WHERE user_id=? AND rating_after IS NOT NULL ORDER BY rated_index DESC LIMIT 1").get(userId);
  const ratingOf = (userId) => ffaState(userId)?.r ?? ELO_START;
  const rankedStateRow = (userId, season = RANKED.season) => db.prepare(
    "SELECT rk_after AS r, rk_index AS n FROM game_players WHERE user_id=? AND rk_season=? AND rk_after IS NOT NULL ORDER BY rk_index DESC LIMIT 1").get(userId, season);
  /** A player's ranked standing this season. */
  function rankedState(userId) {
    const last = rankedStateRow(userId);
    const agg = db.prepare(`SELECT COUNT(*) AS games, COALESCE(SUM(result='victory'),0) AS wins, MAX(rk_after) AS peak
      FROM game_players WHERE user_id=? AND rk_season=? AND rk_after IS NOT NULL`).get(userId, RANKED.season);
    const games = Number(agg.games);
    const rating = last?.r ?? RANKED.start;
    const placed = games >= RANKED.placementGames;
    return { season: RANKED.season, rating: Math.round(rating), games, wins: Number(agg.wins), peak: Math.round(agg.peak ?? rating),
      placed, placementGames: RANKED.placementGames, tier: placed ? rankedTier(rating) : null, uncertainty: rankedUncertainty(games) };
  }
  /** /users/@me leaderboard.ffa: the ranked standing in the shape the client knows. */
  function meRanked(userId) {
    const s = rankedState(userId);
    if (!s.placed) return { calibrationGames: s.games, games: s.games, wins: s.wins };
    return { elo: s.rating, uncertainty: s.uncertainty, tier: s.tier, games: s.games, wins: s.wins, peak: s.peak };
  }
  /** Public profile ffaRating (null until placed). */
  function publicRanked(userId) {
    const s = rankedState(userId);
    return s.placed ? { rating: s.rating, uncertainty: s.uncertainty, tier: s.tier, games: s.games, wins: s.wins, peak: s.peak } : null;
  }

  /** Attribute one archived record (parsed JSON) to accounts. Idempotent per game id. */
  function processRecord(rec, { singleplayerUserId = null } = {}) {
    const info = rec?.info;
    const gameId = String(info?.gameID ?? "");
    if (!gameId) return 0;
    if (db.prepare("SELECT 1 FROM game_processed WHERE game_id=?").get(gameId)) return 0;
    const cfg = info.config ?? {};
    // OPENLINKD team wars: a scenario game starts players as whole powers, so
    // it earns nothing (as with single player scenarios) and is not rated.
    if (cfg.olScenario || info.scenario) return 0;
    // A single-player upload comes from the browser: never trust its gameType.
    const gameType = singleplayerUserId ? "Singleplayer" : String(cfg.gameType ?? "Public");
    const players = Array.isArray(info.players) ? info.players : [];
    const start = Number(info.start) || now();
    const durationSec = Math.max(0, Math.round(Number(info.duration) || ((Number(info.end) - start) / 1000) || 0));
    const mk = modeKey(cfg);
    const rows = [];
    for (const p of players) {
      let userId = null;
      if (singleplayerUserId) userId = singleplayerUserId;
      else if (p?.persistentID) userId = db.prepare("SELECT id FROM users WHERE id=?").get(String(p.persistentID))?.id ?? null;
      if (!userId || rows.some((r) => r.userId === userId)) continue;
      rows.push({ userId, p, result: resultFor(p, info.winner) });
      if (singleplayerUserId) break; // one human in a single-player game
    }
    const isRanked = gameType === "Public" && mk === FFA && cfg.rankedType === "ffa";
    const winnerKnown = rows.some((r) => r.result === "victory");
    const rankedRated = isRanked && rows.length >= RANKED.minPlayers && winnerKnown;
    return tx(db, () => {
      // Ranked FFA rating (pairwise Elo, season-scoped).
      const rk = new Map();
      if (isRanked) {
        const st = new Map(rows.map((r) => [r.userId, rankedStateRow(r.userId)]));
        for (const r of rows) {
          if (!rankedRated) { rk.set(r.userId, { note: rows.length < RANKED.minPlayers ? "unrated_min_players" : "unrated_no_winner" }); continue; }
          const me = st.get(r.userId); const Ri = me?.r ?? RANKED.start; const n = me?.n ?? 0;
          let sum = 0, esum = 0;
          for (const o of rows) {
            if (o.userId === r.userId) continue;
            const Rj = st.get(o.userId)?.r ?? RANKED.start;
            const S = r.result === "victory" ? 1 : o.result === "victory" ? 0 : 0.5;
            const E = 1 / (1 + 10 ** ((Rj - Ri) / 400));
            sum += S - E; esum += E;
          }
          const K = n < RANKED.placementGames ? RANKED.placementK : RANKED.k;
          rk.set(r.userId, { before: Ri, after: Ri + (K / (rows.length - 1)) * sum, index: n + 1, expected: esum / (rows.length - 1) });
        }
      }
      // FFA Elo: expected score against the mean of the other rated humans.
      // Ranked games move the ranked rating only.
      const ratedFfa = mk === FFA && gameType !== "Singleplayer" && !isRanked;
      const before = new Map(rows.map((r) => [r.userId, ratingOf(r.userId)]));
      for (const r of rows) {
        const xpBefore = userXp(r.userId);
        const xp = computeXp({ gameType, durationSec, result: r.result });
        let ratingBefore = null, ratingAfter = null, ratedIndex = null, expected = null;
        if (ratedFfa && r.result !== "incomplete") {
          const others = rows.filter((o) => o.userId !== r.userId).map((o) => before.get(o.userId));
          const opp = others.length ? others.reduce((a, b) => a + b, 0) / others.length : ELO_START;
          ratingBefore = before.get(r.userId);
          expected = 1 / (1 + 10 ** ((opp - ratingBefore) / 400));
          ratingAfter = ratingBefore + ELO_K * ((r.result === "victory" ? 1 : 0) - expected);
          ratedIndex = (ffaState(r.userId)?.n ?? 0) + 1;
        }
        db.prepare(`INSERT OR IGNORE INTO game_players(game_id,user_id,client_id,username,clan_tag,game_type,game_mode,mode_key,difficulty,map,
          player_teams,result,start,duration,total_players,xp,xp_before,xp_json,rating_before,rating_after,rated_index,expected,created_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
          gameId, r.userId, r.p.clientID ?? null, String(r.p.username ?? "").slice(0, 40), r.p.clanTag ?? null,
          gameType, String(cfg.gameMode ?? ""), mk, cfg.difficulty ?? null, String(cfg.gameMap ?? "").trim(),
          cfg.playerTeams === undefined || cfg.playerTeams === null ? null : String(cfg.playerTeams),
          r.result, start, durationSec, players.length,
          xp.eligible ? xp.breakdown.total : 0, xpBefore, JSON.stringify(xp), ratingBefore, ratingAfter, ratedIndex, expected, now());
        db.prepare("UPDATE game_players SET player_class=?, placement=? WHERE game_id=? AND user_id=?")
          .run(classOf(r.p), placementOf(r.p, r.result), gameId, r.userId);
        setFacts(gameId, r.userId, r.p);
        if (isRanked) {
          const k = rk.get(r.userId) ?? {};
          db.prepare("UPDATE game_players SET ranked=1, rk_season=?, rk_before=?, rk_after=?, rk_index=?, rk_expected=?, rk_note=? WHERE game_id=? AND user_id=?")
            .run(RANKED.season, k.before ?? null, k.after ?? null, k.index ?? null, k.expected ?? null, k.note ?? null, gameId, r.userId);
        }
        const paid = grantCaps({ gameId, userId: r.userId, kind: capsKind(gameType, rankedRated), durationSec, result: r.result,
          xpBefore, xpAfter: xpBefore + (xp.eligible ? xp.breakdown.total : 0) });
        // OPENLINKD challenges: same verified record, same transaction.
        const done = challenges.recordGame({ gameId, userId: r.userId, gameType, durationSec, result: r.result, player: r.p });
        // Season Caps: verified play only (never single-player uploads).
        if (gameType !== "Singleplayer") seasons.addEarned(r.userId, paid.total + done.reduce((a, d) => a + d.reward, 0));
      }
      // OPENLINKD achievements and the Winter 2026 event: verified public games only.
      if (gameType === "Public") for (const r of rows) { achievements.scan(r.userId); events.settle(r.userId); }
      // OPENLINKD bounties: paid from the target's killedBy in this verified public record.
      if (gameType === "Public") {
        const accounts = new Map(rows.filter((r) => r.p.clientID !== undefined).map((r) => [String(r.p.clientID), r.userId]));
        bounties.recordGame({ gameId, gameType, start, durationSec, players, accounts });
      }
      db.prepare("INSERT OR IGNORE INTO game_processed(game_id,processed_at,attributed) VALUES (?,?,?)").run(gameId, now(), rows.length);
      return rows.length;
    });
  }

  // ---- Caps (see caps.js for the rules)
  // Ranked's 1.25x only for a rated ranked game (2+ signed-in players).
  function capsKind(gameType, rankedRated) {
    if (gameType === "Singleplayer") return "Singleplayer";
    if (gameType === "Private") return "Private";
    return rankedRated ? "Ranked" : "Public";
  }
  function capsUsed(userId, day) {
    return db.prepare(`SELECT COALESCE(SUM(caps_game),0) AS t, COALESCE(SUM(CASE WHEN game_type='Singleplayer' THEN caps_game ELSE 0 END),0) AS s
      FROM game_players WHERE user_id=? AND caps_day=?`).get(userId, day);
  }
  function grantCaps({ gameId, userId, kind, durationSec, result, xpBefore, xpAfter }) {
    const day = capsDay(now());
    const g = computeGameCaps({ kind, durationSec, result });
    const out = { revision: CAPS_RULES.revision, kind, day, eligible: g.eligible, reason: g.reason ?? null, breakdown: g.eligible ? g : null,
      game: 0, capped: false, firstWin: 0, levels: [], total: 0 };
    if (g.eligible) {
      const used = capsUsed(userId, day);
      const { paid, capped } = capToday({ total: g.total, kind, usedToday: used.t, soloUsedToday: used.s });
      out.capped = capped;
      if (paid > 0 && applyLedger(db, userId, "soft", paid, "caps game", `caps:game:${gameId}:${userId}`)) out.game = paid;
      if (result === "victory" && kind !== "Singleplayer"
          && applyLedger(db, userId, "soft", CAPS_RULES.firstWinBonus, "caps first win", `caps:fwotd:${userId}:${day}`)) out.firstWin = CAPS_RULES.firstWinBonus;
    }
    for (const lr of levelRewards(positionFor(xpBefore).level, positionFor(xpAfter).level)) {
      if (applyLedger(db, userId, "soft", lr.amount, `caps level ${lr.level}`, `caps:level:${userId}:${lr.level}`)) out.levels.push(lr);
    }
    out.total = out.game + out.firstWin + out.levels.reduce((a, l) => a + l.amount, 0);
    db.prepare("UPDATE game_players SET caps_game=?, caps_total=?, caps_day=?, caps_json=? WHERE game_id=? AND user_id=?")
      .run(out.game, out.total, day, JSON.stringify(out), gameId, userId);
    return out;
  }
  /** Today's Caps allowance for /users/@me and the account page. */
  function capsToday(userId) {
    const day = capsDay(now());
    const used = capsUsed(userId, day);
    const fw = db.prepare("SELECT 1 FROM ledger WHERE ref=?").get(`caps:fwotd:${userId}:${day}`);
    return { day, today: used.t, dailyCap: CAPS_RULES.dailyCap, soloToday: used.s, soloDailyCap: CAPS_RULES.soloDailyCap,
      firstWinAvailable: !fw, firstWinBonus: CAPS_RULES.firstWinBonus };
  }
  /** The Caps one game paid, as end-screen reward lines (already credited). */
  function gameCaps(r, afterLevel) {
    const c = r.caps_json ? JSON.parse(r.caps_json) : null;
    if (!c) return { caps: null, rewards: [] };
    const line = (id, amount, reason, level) => ({ id, currencyType: "soft", amount: String(amount), reason, note: null, prestige: 0, level, claimed: true });
    const rewards = [];
    if (c.game > 0) rewards.push(line(`caps:game:${r.game_id}`, c.game, "game", afterLevel));
    if (c.firstWin > 0) rewards.push(line(`caps:fwotd:${c.day}`, c.firstWin, "first_win", afterLevel));
    for (const l of c.levels) rewards.push(line(`caps:level:${l.level}`, l.amount, l.level % CAPS_RULES.milestoneEvery === 0 ? "level_milestone" : "level_up", l.level));
    return { caps: c, rewards };
  }

  /** Attribute every stored record not processed yet (startup backfill). */
  function backfill() {
    const ids = db.prepare(`SELECT g.id, g.kind, g.user_id FROM game_records g LEFT JOIN game_processed p ON p.game_id=g.id
      WHERE p.game_id IS NULL ORDER BY g.created_at ASC`).all();
    let n = 0;
    for (const { id, kind, user_id } of ids) {
      try {
        const row = db.prepare("SELECT data FROM game_records WHERE id=?").get(id);
        const rec = JSON.parse(zlib.gunzipSync(Buffer.from(row.data)).toString("utf8"));
        n += processRecord(rec, { singleplayerUserId: kind === "singleplayer" ? user_id : null });
      } catch (e) { log.warn("stats backfill failed", id, e.message); }
    }
    return { records: ids.length, attributed: n };
  }
  /** Fill player_class/placement on rows recorded before those columns existed. */
  function backfillClasses() {
    const ids = db.prepare(`SELECT DISTINCT gp.game_id FROM game_players gp JOIN game_records g ON g.id=gp.game_id WHERE gp.player_class IS NULL`).all();
    let n = 0;
    for (const { game_id } of ids) {
      try {
        const row = db.prepare("SELECT data FROM game_records WHERE id=?").get(game_id);
        const rec = JSON.parse(zlib.gunzipSync(Buffer.from(row.data)).toString("utf8"));
        const players = Array.isArray(rec?.info?.players) ? rec.info.players : [];
        for (const r of db.prepare("SELECT user_id, client_id, result FROM game_players WHERE game_id=? AND player_class IS NULL").all(game_id)) {
          const p = players.find((x) => String(x?.clientID) === String(r.client_id)) ?? players.find((x) => String(x?.persistentID) === r.user_id) ?? null;
          db.prepare("UPDATE game_players SET player_class=?, placement=? WHERE game_id=? AND user_id=?").run(classOf(p), placementOf(p, r.result), game_id, r.user_id);
          n++;
        }
      } catch (e) { log.warn("class backfill failed", game_id, e.message); }
    }
    return n;
  }

  /** Fill per-game facts on rows stored before those columns existed (records still archived). */
  function backfillFacts() {
    const ids = db.prepare(`SELECT DISTINCT gp.game_id FROM game_players gp JOIN game_records g ON g.id=gp.game_id WHERE gp.elims IS NULL`).all();
    let n = 0;
    for (const { game_id } of ids) {
      try {
        const row = db.prepare("SELECT data FROM game_records WHERE id=?").get(game_id);
        const rec = JSON.parse(zlib.gunzipSync(Buffer.from(row.data)).toString("utf8"));
        const players = Array.isArray(rec?.info?.players) ? rec.info.players : [];
        tx(db, () => {
          for (const r of db.prepare("SELECT user_id, client_id FROM game_players WHERE game_id=? AND elims IS NULL").all(game_id)) {
            const p = players.find((x) => String(x?.clientID) === String(r.client_id)) ?? players.find((x) => String(x?.persistentID) === r.user_id) ?? null;
            setFacts(game_id, r.user_id, p);
            n++;
          }
        });
      } catch (e) { log.warn("facts backfill failed", game_id, e.message); }
    }
    return n;
  }
  /** Startup: facts, then achievements from all match history, then the live event. */
  function backfillAchievements() {
    const facts = backfillFacts();
    const awarded = tx(db, () => achievements.backfill());
    const eventPaid = tx(db, () => events.backfill());
    return { facts, awarded, eventPaid };
  }

  // ---- read side
  const leafOf = (rows) => {
    const wins = rows.filter((r) => r.result === "victory").length;
    const losses = rows.filter((r) => r.result === "defeat").length;
    return { wins: String(wins), losses: String(losses), total: String(rows.length), stats: {} };
  };
  const recentOf = (rows) => ({ games: Math.min(100, rows.length), wins: Math.min(100, rows.filter((r) => r.result === "victory").length) });

  function statsTree(userId) {
    const rows = db.prepare("SELECT game_type, mode_key, difficulty, result, start FROM game_players WHERE user_id=? ORDER BY start DESC").all(userId);
    const tree = {};
    for (const type of ["Singleplayer", "Public", "Private"]) {
      const t = rows.filter((r) => r.game_type === type);
      if (!t.length) continue;
      tree[type] = {};
      for (const mode of [FFA, "Team", HVN]) {
        const m = t.filter((r) => r.mode_key === mode);
        if (!m.length) continue;
        tree[type][mode] = {};
        for (const d of ["Easy", "Medium", "Hard", "Impossible"]) {
          const dd = m.filter((r) => (r.difficulty ?? "Medium") === d);
          if (dd.length) tree[type][mode][d] = leafOf(dd);
        }
      }
    }
    const recent = rows.slice(0, 100);
    tree.recent = { all: recentOf(recent) };
    for (const type of ["Singleplayer", "Public", "Private"]) {
      const t = recent.filter((r) => r.game_type === type);
      if (t.length) tree.recent[type] = { all: recentOf(t) };
    }
    return tree;
  }

  function profile(user) {
    return {
      createdAt: new Date(user.created_at).toISOString(),
      username: user.username,
      stats: statsTree(user.id),
      clans: [],
      displayClanTag: null,
      ffaRating: publicRanked(user.id),
      ranked: rankedState(user.id),
    };
  }

  const encCursor = (start, id) => Buffer.from(`${start}:${id}`).toString("base64url");
  const decCursor = (c) => {
    try { const s = Buffer.from(String(c), "base64url").toString("utf8"); const i = s.indexOf(":"); const start = Number(s.slice(0, i)); return Number.isFinite(start) ? { start, id: s.slice(i + 1) } : null; } catch { return null; }
  };
  function games(userId, { filter, type, cursor, limit = 20 } = {}) {
    const where = ["user_id=?"]; const args = [userId];
    if (filter === "ffa") where.push(`mode_key='${FFA}'`);
    else if (filter === "team") where.push("mode_key='Team'");
    else if (filter === "hvn") where.push(`mode_key='${HVN}'`);
    else if (filter === "ranked") where.push("ranked=1");
    const typeMap = { public: "Public", private: "Private", singleplayer: "Singleplayer" };
    if (type && typeMap[type]) { where.push("game_type=?"); args.push(typeMap[type]); }
    const c = cursor ? decCursor(cursor) : null;
    if (c) { where.push("(start < ? OR (start = ? AND game_id < ?))"); args.push(c.start, c.start, c.id); }
    const rows = db.prepare(`SELECT * FROM game_players WHERE ${where.join(" AND ")} ORDER BY start DESC, game_id DESC LIMIT ?`).all(...args, limit + 1);
    const page = rows.slice(0, limit);
    return {
      results: page.map((r) => ({
        gameId: r.game_id, start: new Date(r.start).toISOString(), durationSeconds: r.duration,
        map: r.map || "Unknown", mode: r.game_mode || r.mode_key, type: r.game_type, playerTeams: r.player_teams,
        rankedType: r.ranked ? "ffa" : "unranked", result: r.result, caps: r.caps_total ?? 0,
        playerClass: r.player_class ?? null, placement: r.placement ?? null, xp: r.xp ?? 0,
        ffaRating: r.ranked && r.rk_after !== null && r.rk_index > RANKED.placementGames ? { before: Math.round(r.rk_before), after: Math.round(r.rk_after),
          expected: r.rk_expected, deltaResult: r.rk_after - r.rk_before, deltaPlace: 0 } : null, totalPlayers: r.total_players, username: r.username || "?", clanTag: r.clan_tag,
      })),
      nextCursor: rows.length > limit ? encCursor(page.at(-1).start, page.at(-1).game_id) : null,
    };
  }

  const PAGE = 50, MAX_PAGES = 20;
  /** Wins board (public + private multiplayer games) in the "1v1" slot, FFA Elo in "ffa". */
  function leaderboard(page) {
    const off = (page - 1) * PAGE;
    const wins = db.prepare(`SELECT u.public_id, u.username, COUNT(*) AS games, SUM(gp.result='victory') AS wins, SUM(gp.result='defeat') AS losses
      FROM game_players gp JOIN users u ON u.id=gp.user_id WHERE gp.game_type IN ('Public','Private')
      GROUP BY gp.user_id ORDER BY wins DESC, CAST(wins AS REAL)/games DESC, games DESC, u.username_lc ASC LIMIT ? OFFSET ?`).all(PAGE, off);
    // Ranked board (season-scoped, placed players only) in the "ffa" slot.
    const ffa = db.prepare(`SELECT u.public_id, u.username, gp.rk_after AS elo,
        (SELECT MAX(rk_after) FROM game_players WHERE user_id=gp.user_id AND rk_season=gp.rk_season) AS peak,
        (SELECT COUNT(*) FROM game_players WHERE user_id=gp.user_id AND rk_season=gp.rk_season AND rk_after IS NOT NULL) AS games,
        (SELECT COUNT(*) FROM game_players WHERE user_id=gp.user_id AND rk_season=gp.rk_season AND rk_after IS NOT NULL AND result='victory') AS wins
      FROM game_players gp JOIN users u ON u.id=gp.user_id
      WHERE gp.rk_season=? AND gp.rk_index >= ? AND gp.rk_index = (SELECT MAX(rk_index) FROM game_players WHERE user_id=gp.user_id AND rk_season=gp.rk_season)
      ORDER BY elo DESC, u.username_lc ASC LIMIT ? OFFSET ?`).all(RANKED.season, RANKED.placementGames, PAGE, off);
    const levelOf = (publicId) => {
      const u = db.prepare("SELECT id FROM users WHERE public_id=?").get(publicId);
      const p = positionFor(u ? userXp(u.id) : 0);
      return { level: p.level, prestige: 0 };
    };
    return {
      "1v1": wins.map((r, i) => ({ rank: off + i + 1, elo: Number(r.wins), peakElo: null, wins: Number(r.wins), losses: Number(r.losses),
        total: Number(r.games), public_id: r.public_id, accountUsername: r.username, ...levelOf(r.public_id) })),
      "2v2": [],
      ffa: ffa.map((r, i) => ({ rank: off + i + 1, elo: Math.round(r.elo), peakElo: Math.round(r.peak), wins: Number(r.wins),
        losses: Number(r.games) - Number(r.wins), total: Number(r.games), public_id: r.public_id, accountUsername: r.username,
        tier: rankedTier(r.elo), uncertainty: rankedUncertainty(Number(r.games)), ...levelOf(r.public_id) })),
      ffaSeason: { number: RANKED.season, startDate: RANKED.seasonStart, endDate: null },
    };
  }

  // Ranked board pages the client asks for by tier base ("silver", ...) or
  // "all" (global top 250, five pages). Rank is the global board position.
  const RANK_BASES = ["iron", "bronze", "silver", "gold", "platinum", "diamond", "master", "grandmaster"];
  function rankedBoard(base, page) {
    if (base !== "all" && !RANK_BASES.includes(base)) return null;
    const rows = db.prepare(`SELECT u.public_id, u.username, gp.rk_after AS elo,
        (SELECT MAX(rk_after) FROM game_players WHERE user_id=gp.user_id AND rk_season=gp.rk_season) AS peak,
        (SELECT COUNT(*) FROM game_players WHERE user_id=gp.user_id AND rk_season=gp.rk_season AND rk_after IS NOT NULL) AS games,
        (SELECT COUNT(*) FROM game_players WHERE user_id=gp.user_id AND rk_season=gp.rk_season AND rk_after IS NOT NULL AND result='victory') AS wins
      FROM game_players gp JOIN users u ON u.id=gp.user_id
      WHERE gp.rk_season=? AND gp.rk_index >= ? AND gp.rk_index = (SELECT MAX(rk_index) FROM game_players WHERE user_id=gp.user_id AND rk_season=gp.rk_season)
      ORDER BY elo DESC, u.username_lc ASC LIMIT 5000`).all(RANKED.season, RANKED.placementGames);
    const all = rows.map((r, i) => ({ rank: i + 1, elo: Math.round(r.elo), peakElo: Math.round(r.peak), wins: Number(r.wins),
      losses: Number(r.games) - Number(r.wins), total: Number(r.games), public_id: r.public_id, accountUsername: r.username,
      tier: rankedTier(r.elo), uncertainty: rankedUncertainty(Number(r.games)) }));
    const list = base === "all" ? all.slice(0, 250) : all.filter((r) => r.tier.split(" ")[0].toLowerCase() === base);
    const players = list.slice((page - 1) * PAGE, page * PAGE).map((r) => {
      const u = db.prepare("SELECT id FROM users WHERE public_id=?").get(r.public_id);
      return { ...r, level: positionFor(u ? userXp(u.id) : 0).level, prestige: 0 };
    });
    return { players };
  }

  function gameXp(userId, gameId) {
    const r = db.prepare("SELECT * FROM game_players WHERE user_id=? AND game_id=?").get(userId, gameId);
    if (!r) return null;
    const xp = r.xp_json ? JSON.parse(r.xp_json) : { eligible: false, reason: "not_scored" };
    if (!xp.eligible) return { gameId, eligible: false, reason: xp.reason ?? "not_scored", caps: gameCaps(r, 1).caps };
    const before = positionFor(r.xp_before);
    const afterXp = r.xp_before + r.xp;
    const after = progressFor(afterXp);
    const levelsReached = [];
    for (let l = before.level + 1; l <= after.level; l++) levelsReached.push({ prestige: 0, level: l });
    const { caps, rewards } = gameCaps(r, after.level);
    return { gameId, eligible: true, breakdown: xp.breakdown, before, after, levelsReached, rewards, flares: [], caps };
  }

  // What one ranked game did to the caller's ranked rating (the end screen's
  // rating panel). 404 for casual games and unrated ranked games.
  function gameRating(userId, gameId) {
    const r = db.prepare("SELECT * FROM game_players WHERE user_id=? AND game_id=?").get(userId, gameId);
    if (!r || !r.ranked || r.rk_after === null) return null;
    if (r.rk_index < RANKED.placementGames) return { gameId, calibrating: true, calibrationGames: r.rk_index };
    const deltaResult = r.rk_after - r.rk_before;
    return { gameId, calibrating: false, revealed: r.rk_index === RANKED.placementGames, calibrationGames: RANKED.placementGames,
      ratingBefore: Math.round(r.rk_before), ratingAfter: Math.round(r.rk_after), uncertaintyAfter: rankedUncertainty(r.rk_index),
      tierBefore: rankedTier(r.rk_before), tierAfter: rankedTier(r.rk_after), expected: r.rk_expected, deltaResult, deltaPlace: 0 };
  }
  /** Position on the ranked board (1-based), null until placed. */
  function rankedPosition(userId) {
    const s = rankedState(userId);
    if (!s.placed) return null;
    const above = db.prepare(`SELECT COUNT(*) AS n FROM game_players gp WHERE gp.rk_season=? AND gp.rk_index >= ?
      AND gp.rk_index = (SELECT MAX(rk_index) FROM game_players WHERE user_id=gp.user_id AND rk_season=gp.rk_season) AND gp.rk_after > ?`)
      .get(RANKED.season, RANKED.placementGames, rankedStateRow(userId).r).n;
    return Number(above) + 1;
  }

  const config = () => ({ version: 1, maxLevel: MAX_LEVEL, maxPrestige: MAX_PRESTIGE, levels: CURVE, requireStatsAgreed: false, scoresSingleplayer: true });

  return { processRecord, backfill, backfillClasses, backfillAchievements, achievements, events, tournaments, bounties, challenges, mastery, seasons, capsToday, capsRules: () => CAPS_RULES, rankedState, meRanked, rankedPosition, rankedRules: () => RANKED, rankedBoard, statsTree, profile, games, leaderboard, gameXp, gameRating, config, progress: (userId) => progressFor(userXp(userId)), PAGE, MAX_PAGES };
}
