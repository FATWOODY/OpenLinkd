// OPENLINKD phase 2 (shop-api tournaments.js and bounties.js): the weekly
// Saturday Showdown and bounties. The server scores and pays everything from
// verified game records; the client only reads and asks. Fails closed.
import { getApiBase } from "./ApiBase";
import { getAuthHeader } from "./Auth";

export interface TournamentRow {
  rank: number;
  publicId: string | null;
  username: string;
  points: number;
  wins: number;
  played: number;
  counted: number;
}
export interface TournamentResponse {
  name: string;
  id: string;
  startsAt: number;
  endsAt: number;
  finalAt: number;
  phase: "signup" | "live" | "finishing";
  entrants: number;
  scorers: number;
  prizePool: number;
  rules: {
    bestOf: number;
    pointsPerAhead: number;
    winBonus: number;
    elimCap: number;
    minScorers: number;
    pool: { base: number; perScorer: number; max: number };
    split: number[];
  };
  standings: TournamentRow[];
  me: { signedUp: boolean; rank: number | null; points: number } | null;
  champion: { publicId: string; username: string; tid: string } | null;
  previous: {
    id: string;
    pool: number;
    scorers: number;
    results: {
      place: number;
      publicId: string | null;
      username: string;
      points: number;
      prize: number;
    }[];
  } | null;
}
export interface WantedRow {
  rank: number;
  publicId: string | null;
  username: string;
  wins: number | null;
  champion: boolean;
  bounty: number;
  bounties: number;
  you: boolean;
  canTarget: boolean;
}
export interface BountyBoard {
  rules: {
    min: number;
    max: number;
    maxActivePerStaker: number;
    days: number;
    wantedSize: number;
    wantedWindowDays: number;
  };
  wanted: WantedRow[];
  recent: { amount: number; collector: string; target: string; at: number }[];
  mine:
    | {
        id: number;
        amount: number;
        status: string;
        target: string;
        expiresAt: number;
        collector: string | null;
      }[]
    | null;
  collected: number;
}

async function call<T>(
  path: string,
  opts: { auth: boolean; method?: string; body?: unknown },
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const authorization = opts.auth ? await getAuthHeader() : "";
    if (opts.auth && !authorization) return { ok: false, error: "signed_out" };
    const res = await fetch(`${getApiBase()}/${path}`, {
      method: opts.method ?? "GET",
      headers: {
        Accept: "application/json",
        ...(opts.body ? { "Content-Type": "application/json" } : {}),
        ...(authorization ? { Authorization: authorization } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
    const j = await res.json().catch(() => null);
    if (!res.ok) return { ok: false, error: String(j?.error ?? "failed") };
    return { ok: true, data: j as T };
  } catch {
    return { ok: false, error: "failed" };
  }
}

/** Signed in: with your entry; otherwise the public view. */
export async function fetchTournament(): Promise<{
  data: TournamentResponse;
  signedIn: boolean;
} | null> {
  const mine = await call<TournamentResponse>("users/@me/tournament", {
    auth: true,
  });
  if (mine.ok) return { data: mine.data, signedIn: true };
  const pub = await call<TournamentResponse>("public/tournament", {
    auth: false,
  });
  return pub.ok ? { data: pub.data, signedIn: false } : null;
}
export function tournamentEntry(join: boolean) {
  return call<TournamentResponse>(
    `users/@me/tournament/${join ? "signup" : "withdraw"}`,
    { auth: true, method: "POST" },
  );
}
export async function fetchBounties(): Promise<{
  data: BountyBoard;
  signedIn: boolean;
} | null> {
  const mine = await call<BountyBoard>("users/@me/bounties", { auth: true });
  if (mine.ok) return { data: mine.data, signedIn: true };
  const pub = await call<BountyBoard>("public/bounties", { auth: false });
  return pub.ok ? { data: pub.data, signedIn: false } : null;
}
export function placeBounty(targetPublicId: string, amount: number) {
  return call<{ id: number; amount: number; expiresAt: number }>(
    "users/@me/bounties",
    { auth: true, method: "POST", body: { targetPublicId, amount } },
  );
}

const ERRORS: Record<string, string> = {
  signed_out: "Sign in first.",
  email_unverified: "Verify your email first.",
  signups_closed: "Signups for this week are closed.",
  already_started: "It has started, so you can't withdraw now.",
  bad_amount: "Pick an amount in the allowed range.",
  self_bounty: "You can't put a bounty on yourself.",
  not_wanted: "That player is not on the Most Wanted list.",
  related: "No bounties on friends or clanmates.",
  too_many: "You already have the most active bounties allowed.",
  already_on_target: "You already have a bounty on that player.",
  insufficient_balance: "Not enough Caps.",
};
export const errorText = (e: string) => ERRORS[e] ?? "Something went wrong.";
