// OPENLINKD phase 4: a public list of recent multiplayer replays. Filled
// from each archived public game record (app.js storeGame) and pruned with
// the records themselves. Only plain public games are listed: none with
// hidden names, a join allowlist, trusted-only or clan-only joins.
import zlib from "node:zlib";

export const REPLAY_RULES = Object.freeze({ listMax: 30, minDurationSec: 60, backfill: 300 });

export const REPLAYS_SCHEMA = `
CREATE TABLE IF NOT EXISTS replay_index (
  game_id TEXT PRIMARY KEY, map TEXT, mode TEXT, teams TEXT, players INTEGER NOT NULL,
  winner TEXT, start INTEGER NOT NULL, duration INTEGER NOT NULL, created_at INTEGER NOT NULL,
  git_commit TEXT
);
CREATE INDEX IF NOT EXISTS replay_index_start ON replay_index(start DESC);
`;

const clean = (v, max = 40) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, max) : null);

/** The list row for one parsed record, or null when it shouldn't be listed. */
export function replayRow(rec) {
  const info = rec?.info;
  const id = String(info?.gameID ?? "");
  if (!/^[A-Za-z0-9]{8,10}$/.test(id)) return null;
  const cfg = info.config ?? {};
  if (cfg.gameType !== "Public") return null;
  if (cfg.anonymizeNames || cfg.trusted || cfg.clanOnly) return null;
  // A scenario game replays only from its snapshot, which no record keeps.
  if (cfg.olScenario || info.scenario) return null;
  if (Array.isArray(cfg.allowedPublicIds) && cfg.allowedPublicIds.length > 0) return null;
  const players = Array.isArray(info.players) ? info.players : [];
  if (players.length === 0) return null;
  const start = Number(info.start) || 0;
  const duration = Math.max(0, Math.round(Number(info.duration) || ((Number(info.end) - start) / 1000) || 0));
  if (!start || duration < REPLAY_RULES.minDurationSec) return null;
  let winner = null;
  const w = info.winner;
  if (Array.isArray(w) && w.length >= 2) {
    if (w[0] === "player") winner = clean(players.find((p) => String(p?.clientID) === String(w[1]))?.username);
    else if (w[0] === "team") winner = clean(`Team ${w[1]}`);
    else if (w[0] === "nation") winner = clean(w[1]);
  }
  return {
    game_id: id, map: clean(cfg.gameMap), mode: clean(cfg.gameMode),
    teams: cfg.playerTeams === undefined || cfg.playerTeams === null ? null : clean(String(cfg.playerTeams)),
    players: players.length, winner, start, duration,
    // A replay plays only on the build that recorded it (deterministic engine).
    git_commit: typeof rec.gitCommit === "string" && /^[0-9a-f]{7,40}$/.test(rec.gitCommit) ? rec.gitCommit : null,
  };
}

export function createReplays(db, { now = Date.now } = {}) {
  db.exec(REPLAYS_SCHEMA);
  const cols = new Set(db.prepare("PRAGMA table_info(replay_index)").all().map((c) => c.name));
  if (!cols.has("git_commit")) db.exec("ALTER TABLE replay_index ADD COLUMN git_commit TEXT");
  const ins = db.prepare(`INSERT OR IGNORE INTO replay_index(game_id,map,mode,teams,players,winner,start,duration,created_at,git_commit)
    VALUES (@game_id,@map,@mode,@teams,@players,@winner,@start,@duration,@created_at,@git_commit)`);
  const readRecord = (id) => {
    const row = db.prepare("SELECT data FROM game_records WHERE id=?").get(id);
    if (!row) return null;
    const rec = JSON.parse(zlib.gunzipSync(row.data).toString("utf8"));
    return String(rec?.info?.gameID) === id ? rec : null;
  };
  function index(rec) {
    const row = replayRow(rec);
    if (!row) return false;
    return ins.run({ ...row, created_at: now() }).changes > 0;
  }
  /** Drop rows whose record was pruned. */
  function prune() {
    return db.prepare("DELETE FROM replay_index WHERE game_id NOT IN (SELECT id FROM game_records)").run().changes;
  }
  /**
   * One-time fill from the newest stored multiplayer records, and the build
   * of rows indexed before the index kept it.
   */
  function backfill() {
    let n = 0;
    if (!db.prepare("SELECT 1 FROM replay_index LIMIT 1").get()) {
      const rows = db.prepare("SELECT id FROM game_records WHERE kind='multiplayer' ORDER BY created_at DESC LIMIT ?").all(REPLAY_RULES.backfill);
      for (const { id } of rows) {
        try { const rec = readRecord(id); if (rec && index(rec)) n++; } catch { /* an unreadable record is skipped */ }
      }
    }
    const setCommit = db.prepare("UPDATE replay_index SET git_commit=? WHERE game_id=?");
    for (const { game_id } of db.prepare("SELECT game_id FROM replay_index WHERE git_commit IS NULL LIMIT ?").all(REPLAY_RULES.backfill)) {
      try { const rec = readRecord(game_id); const c = rec && replayRow(rec)?.git_commit; if (c) setCommit.run(c, game_id); } catch { /* skipped */ }
    }
    return n;
  }
  function list(limit = REPLAY_RULES.listMax) {
    const n = Math.max(1, Math.min(REPLAY_RULES.listMax, Number(limit) || REPLAY_RULES.listMax));
    const rows = db.prepare(`SELECT r.* FROM replay_index r JOIN game_records g ON g.id=r.game_id
      ORDER BY r.start DESC LIMIT ?`).all(n);
    return {
      replays: rows.map((r) => ({
        gameID: r.game_id, map: r.map, mode: r.mode, teams: r.teams, players: r.players,
        winner: r.winner, start: r.start, duration: r.duration, gitCommit: r.git_commit ?? null,
      })),
    };
  }
  return { index, prune, backfill, list };
}
