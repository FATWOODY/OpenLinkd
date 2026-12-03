// OPENLINKD phase 3: what the presence heartbeat reports, derived only from
// the page itself. Streamer mode hides the lobby id from the address bar, so
// a streamer is reported as plain "online" and never leaks a lobby to friends.
import type { PresenceStatus, Unread } from "./OlSocialApi";

const GAME_PATH = /\/game\/([A-Za-z0-9]{4,20})(?:$|[/?#])/;

export function derivePresence(
  pathname: string,
  inGame: boolean,
): { status: PresenceStatus; lobbyId: string | null } {
  if (inGame) return { status: "game", lobbyId: null };
  const m = GAME_PATH.exec(pathname);
  return m
    ? { status: "lobby", lobbyId: m[1] }
    : { status: "online", lobbyId: null };
}

/** The bell's number: friend requests (from the stock poller) plus clan and lobby invites. */
export function unreadTotal(
  friendRequests: number,
  unread: Unread | null,
): number {
  return (
    friendRequests + (unread?.clanInvites ?? 0) + (unread?.lobbyInvites ?? 0)
  );
}

export const presenceLabel: Record<PresenceStatus, string> = {
  online: "Online",
  lobby: "In a lobby",
  game: "In a game",
  offline: "Offline",
};
export const presenceDot: Record<PresenceStatus, string> = {
  online: "bg-green-400",
  lobby: "bg-sky-400",
  game: "bg-amber-400",
  offline: "bg-white/25",
};
