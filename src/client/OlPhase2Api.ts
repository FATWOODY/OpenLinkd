// OPENLINKD phase 2 (shop-api mastery.js and seasons.js): stats summary,
// class mastery, name cosmetics and seasons. The server computes everything
// from verified game results; the client only reads it. Fails closed: any
// error returns null and the UI shows a short "could not load" line.
import { getApiBase } from "./ApiBase";
import { getAuthHeader } from "./Auth";

export interface MasteryLevel {
  level: number;
  xp: number;
  next: number | null;
  prev: number;
}
export interface ClassSummary {
  playerClass: string;
  name: string;
  color: string;
  games: number;
  wins: number;
  xp: number;
  winRate: number | null;
  mastery: MasteryLevel;
}
export interface StatsSummary {
  gameTypes: string[];
  games: number;
  wins: number;
  winRate: number | null;
  public: {
    games: number;
    wins: number;
    winRate: number | null;
    xp: number;
    caps: number;
    avgPlacement: number | null;
  };
  favoriteClass: string | null;
  classes: ClassSummary[];
}
export interface IdentityItem {
  id: string;
  kind: "title" | "border";
  source: "mastery" | "season" | "achievement" | "event" | "tournament";
  achievement?: string;
  playerClass?: string;
  level?: number;
  season?: number;
  label: string;
  color: string;
  unlocked: boolean;
}
export interface IdentityResponse {
  thresholds: number[];
  classes: ClassSummary[];
  items: IdentityItem[];
  selected: { title: string | null; border: string | null };
  shown: {
    title: string | null;
    titleColor: string | null;
    border: string | null;
  } | null;
}
export interface SeasonRow {
  rank: number;
  publicId: string;
  username: string;
  caps: number;
}
export interface SeasonResponse {
  season: number;
  name: string;
  startsAt: number;
  endsAt: number;
  trackingSince: string;
  topN: number;
  reward: string;
  top: SeasonRow[];
  me: { caps: number; rank: number | null } | null;
  previous: { season: number; winners: SeasonRow[] } | null;
}

async function getJson<T>(
  path: string,
  auth: boolean,
  ok: (j: unknown) => boolean,
): Promise<T | null> {
  try {
    const authorization = auth ? await getAuthHeader() : "";
    if (auth && !authorization) return null;
    const res = await fetch(`${getApiBase()}/${path}`, {
      headers: {
        Accept: "application/json",
        ...(authorization ? { Authorization: authorization } : {}),
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const j = await res.json();
    return ok(j) ? (j as T) : null;
  } catch {
    return null;
  }
}

export function fetchSummary(publicId: string): Promise<StatsSummary | null> {
  return getJson<StatsSummary>(
    `public/player/${encodeURIComponent(publicId)}/summary`,
    false,
    (j) => Array.isArray((j as StatsSummary)?.classes),
  );
}

export function fetchIdentity(): Promise<IdentityResponse | null> {
  return getJson<IdentityResponse>("users/@me/identity", true, (j) =>
    Array.isArray((j as IdentityResponse)?.items),
  );
}

/** Signed in: the season with your standing; otherwise the public board. */
export async function fetchSeason(): Promise<SeasonResponse | null> {
  const ok = (j: unknown) => Array.isArray((j as SeasonResponse)?.top);
  const signedIn = (await getAuthHeader().catch(() => "")) !== "";
  return (
    (signedIn
      ? await getJson<SeasonResponse>("users/@me/season", true, ok)
      : null) ?? getJson<SeasonResponse>("public/season", false, ok)
  );
}

export async function saveIdentity(pick: {
  title?: string | null;
  border?: string | null;
}): Promise<IdentityResponse | { error: string }> {
  try {
    const authorization = await getAuthHeader();
    if (!authorization) return { error: "Sign in first." };
    const res = await fetch(`${getApiBase()}/users/@me/identity`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: authorization,
      },
      body: JSON.stringify(pick),
      signal: AbortSignal.timeout(10_000),
    });
    const j = await res.json().catch(() => null);
    if (!res.ok) return { error: String(j?.error ?? "Could not save.") };
    return j as IdentityResponse;
  } catch {
    return { error: "Could not save." };
  }
}

export function pct(r: number | null): string {
  return r === null ? "-" : `${Math.round(r * 100)}%`;
}
