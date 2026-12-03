// OPENLINKD daily and weekly challenges (shop-api challenges.js). Progress is
// counted on the server from verified public game results only; the client
// just reads it. Fails closed: any error hides the UI.
import { getApiBase } from "./ApiBase";
import { getAuthHeader } from "./Auth";

export interface Challenge {
  id: string;
  title: string;
  metric: string;
  playerClass?: string;
  target: number;
  reward: number;
  progress: number;
  completed: boolean;
  completedAt: number | null;
}
export interface ChallengePeriod {
  period: string;
  startsAt: number;
  endsAt: number;
  challenges: Challenge[];
}
export interface ChallengesResponse {
  revision: number;
  timeZone: string;
  gameTypes: string[];
  daily: ChallengePeriod;
  weekly: ChallengePeriod;
}

function valid(j: unknown): j is ChallengesResponse {
  const r = j as ChallengesResponse;
  return (
    !!r &&
    Array.isArray(r.daily?.challenges) &&
    Array.isArray(r.weekly?.challenges)
  );
}

/** The signed-in player's challenges, or the public list when signed out. */
export async function fetchChallenges(): Promise<{
  data: ChallengesResponse;
  signedIn: boolean;
} | null> {
  try {
    const authorization = await getAuthHeader();
    const signedIn = authorization !== "";
    const res = await fetch(
      `${getApiBase()}/${signedIn ? "users/@me/challenges" : "public/challenges"}`,
      {
        headers: {
          Accept: "application/json",
          ...(signedIn ? { Authorization: authorization } : {}),
        },
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!res.ok) return null;
    const j = await res.json();
    return valid(j) ? { data: j, signedIn } : null;
  } catch {
    return null;
  }
}

const SEEN_KEY = "openlinkd.challengesToasted";

/** Completed challenges not toasted yet on this device; marks them toasted. */
export function takeNewlyCompleted(data: ChallengesResponse): Challenge[] {
  let seen: string[] = [];
  try {
    seen = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]");
    if (!Array.isArray(seen)) seen = [];
  } catch {
    seen = [];
  }
  const keyOf = (p: ChallengePeriod, c: Challenge) => `${p.period}:${c.id}`;
  const fresh: Challenge[] = [];
  const current: string[] = [];
  for (const p of [data.daily, data.weekly]) {
    for (const c of p.challenges) {
      if (!c.completed) continue;
      const k = keyOf(p, c);
      current.push(k);
      if (!seen.includes(k)) fresh.push(c);
    }
  }
  try {
    // Keep only the current periods' keys so the list stays small.
    localStorage.setItem(SEEN_KEY, JSON.stringify(current));
  } catch {
    // Private mode: toasts may repeat, harmless.
  }
  return fresh;
}
