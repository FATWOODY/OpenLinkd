import { FriendEntrySchema } from "@openfront/shared/ApiSchemas";
import { describe, expect, it } from "vitest";
import { derivePresence, unreadTotal } from "../../src/client/OlPresenceState";

describe("OPENLINKD phase 3 presence", () => {
  it("derives menu, lobby and game from the page only", () => {
    expect(derivePresence("/", false)).toEqual({
      status: "online",
      lobbyId: null,
    });
    expect(derivePresence("/w0/game/AbCd1234", false)).toEqual({
      status: "lobby",
      lobbyId: "AbCd1234",
    });
    expect(derivePresence("/w2/game/AbCd1234?live", false).lobbyId).toBe(
      "AbCd1234",
    );
    expect(derivePresence("/w0/game/AbCd1234", true)).toEqual({
      status: "game",
      lobbyId: null,
    });
    // Streamer mode hides the lobby id: report plain online, leak nothing.
    expect(derivePresence("/streamer-mode", false)).toEqual({
      status: "online",
      lobbyId: null,
    });
  });

  it("counts friend requests plus clan and lobby invites for the bell", () => {
    expect(unreadTotal(2, null)).toBe(2);
    expect(
      unreadTotal(1, {
        friendRequests: 1,
        clanInvites: 2,
        lobbyInvites: 1,
        total: 4,
      }),
    ).toBe(4);
  });

  it("friend entries accept the optional presence field", () => {
    const e = FriendEntrySchema.parse({
      publicId: "p1",
      username: "Ann",
      createdAt: "2026-12-03T06:00:00.000Z",
      presence: { status: "lobby", lobbyId: "AbCd1234" },
    });
    expect(e.presence?.status).toBe("lobby");
    expect(
      FriendEntrySchema.parse({
        publicId: "p1",
        createdAt: "2026-12-03T06:00:00.000Z",
      }).presence,
    ).toBeUndefined();
  });
});
