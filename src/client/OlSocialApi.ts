// OPENLINKD phase 3 (shop-api social.js): presence, lobby invites, clan
// create/invites and the clan leaderboard. Friends and the rest of the clan
// API use the stock FriendsApi.ts and ClanApi.ts. Fails closed: errors come
// back as null or { error } and the UI shows a short message.
import { getApiBase } from "./ApiBase";
import { getAuthHeader } from "./Auth";

export type PresenceStatus = "online" | "lobby" | "game" | "offline";
export interface LobbyInvite {
  id: number;
  gameId: string;
  from: { publicId: string; username: string | null };
  createdAt: string;
  expiresAt: string;
}
export interface Unread {
  friendRequests: number;
  clanInvites: number;
  lobbyInvites: number;
  total: number;
}
export interface HeartbeatResponse {
  presence: { status: PresenceStatus; lobbyId: string | null };
  invites: LobbyInvite[];
  unread: Unread;
}
export interface ClanInvite {
  tag: string;
  name: string;
  description: string;
  isOpen: boolean;
  memberCount: number;
  invitedBy: string | null;
  invitedAt: string;
}
export interface ClanBoardRow {
  rank: number;
  tag: string;
  name: string;
  memberCount: number;
  seasonCaps: number;
  wins: number;
}
export interface ClanBoard {
  season: number;
  seasonName: string;
  endsAt: string;
  clans: ClanBoardRow[];
}
export interface ApiError {
  error: string;
  status: number;
}

async function call<T>(
  method: string,
  path: string,
  body?: unknown,
  auth = true,
): Promise<T | ApiError> {
  try {
    const authorization = auth ? await getAuthHeader() : "";
    if (auth && !authorization) return { error: "Sign in first.", status: 401 };
    const res = await fetch(`${getApiBase()}/${path}`, {
      method,
      headers: {
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(authorization ? { Authorization: authorization } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    const text = await res.text();
    let j: Record<string, unknown> = {};
    try {
      j = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      j = {};
    }
    if (!res.ok) {
      const msg =
        res.status === 429
          ? "Too many requests. Try again in a minute."
          : typeof j.message === "string"
            ? j.message
            : typeof j.error === "string"
              ? j.error
              : "Something went wrong.";
      return { error: msg, status: res.status };
    }
    return j as T;
  } catch {
    return { error: "Could not reach the server.", status: 0 };
  }
}
export const isError = (r: unknown): r is ApiError =>
  typeof r === "object" &&
  r !== null &&
  typeof (r as ApiError).error === "string" &&
  typeof (r as ApiError).status === "number";

export const heartbeat = (status: PresenceStatus, lobbyId: string | null) =>
  call<HeartbeatResponse>("POST", "users/@me/presence", { status, lobbyId });
export const sendLobbyInvite = (to: string, gameId: string) =>
  call<{ status: string }>("POST", "users/@me/lobby_invites", { to, gameId });
export const dismissLobbyInvite = (id: number) =>
  call<object>("POST", `users/@me/lobby_invites/${id}/dismiss`);
export const lookupUsername = (name: string) =>
  call<{ publicId: string; username: string }>(
    "GET",
    `public/player/by-username/${encodeURIComponent(name)}`,
    undefined,
    false,
  );
export const createClan = (c: {
  tag: string;
  name: string;
  description: string;
  isOpen: boolean;
}) => call<{ tag: string }>("POST", "clans", c);
export const fetchClanInvites = () =>
  call<{ results: ClanInvite[] }>("GET", "users/@me/clan_invites");
export const answerClanInvite = (tag: string, accept: boolean) =>
  call<object>(
    "POST",
    `users/@me/clan_invites/${encodeURIComponent(tag)}/${accept ? "accept" : "decline"}`,
  );
export const inviteToClan = (tag: string, username: string) =>
  call<{ status: string; username: string }>(
    "POST",
    `clans/${encodeURIComponent(tag)}/invites`,
    { username },
  );
export const fetchClanBoard = () =>
  call<ClanBoard>("GET", "public/clan_leaderboard", undefined, false);
