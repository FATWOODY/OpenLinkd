// OPENLINKD phase 4: the Watch lists. Live public games come from the game
// server's master (GET /api/live_games); recent public replays from the
// shop API (replays.js). Both are public reads that fail closed.
import { getApiBase } from "./ApiBase";

export interface LiveGame {
  gameID: string;
  map: string;
  mode: string;
  teams?: number | string;
  players: number;
  startedAt: number;
}
export interface ReplayRow {
  gameID: string;
  map: string | null;
  mode: string | null;
  teams: string | null;
  players: number;
  winner: string | null;
  start: number;
  duration: number;
  /** The build that recorded it; a replay plays only on that build. */
  gitCommit: string | null;
}

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchLiveGames(): Promise<{
  games: LiveGame[];
  serverTime: number;
} | null> {
  return getJson("/api/live_games");
}

export async function fetchReplays(): Promise<ReplayRow[] | null> {
  const r = await getJson<{ replays: ReplayRow[] }>(
    `${getApiBase()}/public/replays`,
  );
  return r?.replays ?? null;
}

/** "Free For All" or "Teams of 2", as the lobby browser says it. */
export function modeLabel(mode: string | null, teams?: number | string | null) {
  if (mode === "Free For All" || mode === null) return mode ?? "";
  if (teams === undefined || teams === null || teams === "") return mode;
  return typeof teams === "number" || /^\d+$/.test(String(teams))
    ? `${teams} teams`
    : String(teams);
}

export function minutes(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
