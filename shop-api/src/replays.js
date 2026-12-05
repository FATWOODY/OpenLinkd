// OPENLINKD phase 4: a public list of recent multiplayer replays. Filled
// from each archived public game record (app.js storeGame) and pruned with
// the records themselves. Only plain public games are listed: none with
// hidden names, a join allowlist, trusted-only or clan-only joins.
import zlib from "node:zlib";

export const REPLAY_RULES = Object.freeze({ listMax: 30, minDurationSec: 60, backfill: 300 });

export const REPLAYS_SCHEMA = `
CREATE TABLE IF NOT EXISTS replay_index (
  game_id TEXT PRIMARY KEY, map TEXT, mode TEXT, teams TEXT, players INTEGER NOT NULL,
  winner TEXT, start INTEGER NOT NULL, duration INTEGER NOT NULL, created_at INTEGER NOT NULL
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
  };
}

export function createReplays(db, { now = Date.now } = {}) {
  db.exec(REPLAYS_SCHEMA);
  const ins = db.prepare(`INSERT OR IGNORE INTO replay_index(game_id,map,mode,teams,players,winner,start,duration,created_at)
    VALUES (@game_id,@map,@mode,@teams,@players,@winner,@start,@duration,@created_at)`);
  function index(rec) {
    const row = replayRow(rec);
    if (!row) return false;
    return ins.run({ ...row, created_at: now() }).changes > 0;
  }
  /** Drop rows whose record was pruned. */
  function prune() {
    return db.prepare("DELETE FROM replay_index WHERE game_id NOT IN (SELECT id FROM game_records)").run().changes;
  }
  /** One-time fill from the newest stored multiplayer records. */
  function backfill() {
    if (db.prepare("SELECT 1 FROM replay_index LIMIT 1").get()) return 0;
    let n = 0;
    const rows = db.prepare("SELECT id FROM game_records WHERE kind='multiplayer' ORDER BY created_at DESC LIMIT ?").all(REPLAY_RULES.backfill);
    const get = db.prepare("SELECT data FROM game_records WHERE id=?");
    for (const { id } of rows) {
      try {
        const rec = JSON.parse(zlib.gunzipSync(get.get(id).data).toString("utf8"));
        if (String(rec?.info?.gameID) === id && index(rec)) n++;
      } catch { /* an unreadable record is skipped */ }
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
        winner: r.winner, start: r.start, duration: r.duration,
      })),
    };
  }
  return { index, prune, backfill, list };
}
