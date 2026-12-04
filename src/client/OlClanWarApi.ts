// OPENLINKD phase 3 (shop-api clanwars.js): clan treasury and clan wars. The
// server holds every balance and scores wars from verified public game
// records; the client only reads and asks. Fails closed.
import { getApiBase } from "./ApiBase";
import { getAuthHeader } from "./Auth";

export type ClanRoleName = "leader" | "officer" | "member" | null;
export interface TreasuryResponse {
  tag: string;
  balance: number;
  role: ClanRoleName;
  rules: {
    donate: { min: number; max: number; perUserDay: number };
    grant: {
      min: number;
      max: number;
      outPerDay: number;
      memberMinDays: number;
    };
  };
  log?: {
    delta: number;
    kind: string;
    note: string | null;
    username: string | null;
    at: string;
  }[];
}
export interface WarSide {
  tag: string;
  name: string;
  score: number | null;
}
export interface WarView {
  id: number;
  status: string;
  stake: number;
  hours: number;
  a: WarSide;
  b: WarSide;
  createdAt: string;
  startsAt: string | null;
  endsAt: string | null;
  answerBy: string | null;
  finalAt: string | null;
  phase: string;
  winner: string | null;
  forfeit: boolean;
  side?: "a" | "b";
  top?: { username: string; clan: string; points: number; games: number }[];
}
export interface WarRules {
  stakeMax: number;
  hours: number[];
  challengeHours: number;
  minMembers: number;
  rematchDays: number;
  perAhead: number;
  winBonus: number;
  gamesPerPlayer: number;
  minGameSeconds: number;
  finalHours: number;
}
export interface ClanWarsResponse {
  tag: string;
  role: ClanRoleName;
  rules: WarRules;
  current: WarView | null;
  record: { wins: number };
  history: WarView[];
}
export interface WarBoard {
  rules: WarRules;
  active: WarView[];
  recent: WarView[];
}

type Result<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; message?: string };
async function call<T>(
  path: string,
  opts: {
    auth: "yes" | "if-signed-in" | "no";
    method?: string;
    body?: unknown;
  },
): Promise<Result<T>> {
  try {
    const authorization = opts.auth === "no" ? "" : await getAuthHeader();
    if (opts.auth === "yes" && !authorization)
      return { ok: false, error: "signed_out" };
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
    if (!res.ok) {
      return {
        ok: false,
        error: String(j?.error ?? "failed"),
        message: typeof j?.message === "string" ? j.message : undefined,
      };
    }
    return { ok: true, data: j as T };
  } catch {
    return { ok: false, error: "failed" };
  }
}
const tagPath = (tag: string) => `clans/${encodeURIComponent(tag)}`;

export const fetchTreasury = (tag: string) =>
  call<TreasuryResponse>(`${tagPath(tag)}/treasury`, { auth: "if-signed-in" });
export const donate = (tag: string, amount: number) =>
  call<TreasuryResponse>(`${tagPath(tag)}/treasury/donate`, {
    auth: "yes",
    method: "POST",
    body: { amount },
  });
export const grant = (tag: string, username: string, amount: number) =>
  call<TreasuryResponse>(`${tagPath(tag)}/treasury/grant`, {
    auth: "yes",
    method: "POST",
    body: { username, amount },
  });
export const fetchClanWars = (tag: string) =>
  call<ClanWarsResponse>(`${tagPath(tag)}/wars`, { auth: "if-signed-in" });
export const declareWar = (
  tag: string,
  opponentTag: string,
  stake: number,
  hours: number,
) =>
  call<WarView>(`${tagPath(tag)}/wars`, {
    auth: "yes",
    method: "POST",
    body: { opponentTag, stake, hours },
  });
export const answerWar = (
  tag: string,
  id: number,
  action: "accept" | "decline" | "cancel",
) =>
  call<WarView>(`${tagPath(tag)}/wars/${id}/${action}`, {
    auth: "yes",
    method: "POST",
  });
export const fetchWarBoard = () =>
  call<WarBoard>("public/clan_wars", { auth: "no" });

const ERRORS: Record<string, string> = {
  signed_out: "Sign in first.",
  forbidden: "Your clan role can't do that.",
  insufficient_balance: "Not enough Caps.",
  insufficient_treasury: "The treasury doesn't have enough Caps.",
  expired: "That challenge expired.",
};
export const errorText = (r: { error: string; message?: string }) =>
  r.message ?? ERRORS[r.error] ?? "Something went wrong.";
