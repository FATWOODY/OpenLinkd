// OPENLINKD winter batch (shop-api achievements.js and events.js):
// achievements and the Winter 2026 event. The server decides everything from
// verified public game results; the client only reads it. Fails closed: any
// error returns null and the UI shows a short "could not load" line.
import { getApiBase } from "./ApiBase";
import { getAuthHeader } from "./Auth";

export interface Achievement {
  id: string;
  name: string;
  desc: string;
  tier: "bronze" | "silver" | "gold" | "event";
  icon: string;
  color: string;
  event?: string;
  playerClass?: string;
  earned: boolean;
  gameId: string | null;
  achievedAt: number | null;
}
export interface AchievementsResponse {
  earned: number;
  total: number;
  gameTypes: string[];
  achievements: Achievement[];
}
export interface EventChallenge {
  id: string;
  title: string;
  metric: string;
  target: number;
  reward: number;
  flare?: string;
  flareName?: string;
  progress: number;
  completed: boolean;
  paid: boolean;
}
export interface EventResponse {
  id: string;
  name: string;
  startsAt: number;
  endsAt: number;
  live: boolean;
  freeReward: { flare: string; name: string; claimed: boolean };
  badge: { name: string; color: string } | null;
  badgeEarned: boolean;
  challenges: EventChallenge[];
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

const okAch = (j: unknown) =>
  Array.isArray((j as AchievementsResponse)?.achievements);
const okEv = (j: unknown) => Array.isArray((j as EventResponse)?.challenges);

/** Your achievements (signed in), or a player's public ones. */
export function fetchAchievements(
  publicId?: string,
): Promise<AchievementsResponse | null> {
  return publicId
    ? getJson(
        `public/player/${encodeURIComponent(publicId)}/achievements`,
        false,
        okAch,
      )
    : getJson("users/@me/achievements", true, okAch);
}

/** The event with your progress when signed in, else the public view. */
export async function fetchEvent(): Promise<{
  data: EventResponse;
  signedIn: boolean;
} | null> {
  const signedIn = (await getAuthHeader().catch(() => "")) !== "";
  const mine = signedIn
    ? await getJson<EventResponse>("users/@me/event", true, okEv)
    : null;
  if (mine) return { data: mine, signedIn: true };
  const pub = await getJson<EventResponse>("public/event", false, okEv);
  return pub ? { data: pub, signedIn: false } : null;
}

export async function claimEventReward(): Promise<
  { ok: true } | { error: string }
> {
  try {
    const authorization = await getAuthHeader();
    if (!authorization) return { error: "Sign in first." };
    const res = await fetch(`${getApiBase()}/users/@me/event/claim`, {
      method: "POST",
      headers: { Accept: "application/json", Authorization: authorization },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return { ok: true };
    const j = await res.json().catch(() => null);
    const e = String(j?.error ?? "");
    return {
      error:
        e === "already_owned"
          ? "You already have it."
          : e === "event_over"
            ? "The event is over."
            : "Could not claim.",
    };
  } catch {
    return { error: "Could not claim." };
  }
}
