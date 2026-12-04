import { GameType } from "@openfront/engine-api/game/GameTypes";
import { UserMeResponseSchema } from "@openfront/shared/ApiSchemas";
import { ClientInfo, ServerMessage } from "@openfront/shared/WireSchemas";
import {
  decodeServerMessage,
  encodeServerMessage,
} from "@openfront/shared/ZbinWire";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { olIdentityForPlayer, withOlTitle } from "../../src/server/OlIdentity";
import { makeClient, makeGame } from "../util/GameServerHarness";

// OPENLINKD phase 2: the mastery/season title and name border ride the lobby
// roster from the game server's own /users/@me lookup (Worker join ->
// olIdentityForPlayer -> Client.olIdentity -> NameVisibility).

function userMe(identity: unknown) {
  return UserMeResponseSchema.parse({
    user: { email: "p@example.com" },
    player: {
      publicId: "abc",
      adfree: false,
      unlimitedRanked: false,
      canCreatePublicLobbies: false,
      achievements: { singleplayerMap: [] },
      friends: [],
      subscription: null,
      identity,
    },
  }).player;
}

describe("olIdentityForPlayer", () => {
  it("passes a valid title and border", () => {
    expect(
      olIdentityForPlayer(
        userMe({ title: "Mogul", titleColor: "#f5b82e", border: "#fbbf24" }),
      ),
    ).toEqual({ title: "Mogul", color: "#f5b82e", border: "#fbbf24" });
  });
  it("drops what the wire would reject, and none means undefined", () => {
    expect(
      olIdentityForPlayer(
        userMe({ title: null, titleColor: null, border: "red" }),
      ),
    ).toBeUndefined();
    expect(olIdentityForPlayer(userMe(null))).toBeUndefined();
    expect(olIdentityForPlayer(userMe(undefined))).toBeUndefined();
    expect(
      olIdentityForPlayer(
        userMe({ title: "Ace", titleColor: "url(x)", border: null }),
      ),
    ).toEqual({ title: "Ace" });
    // Malformed identity reads as absent instead of failing /users/@me.
    expect(userMe({ title: 5 }).identity).toBeUndefined();
  });
});

describe("lobby roster identity", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });
  const ID = { title: "Sky Marshal", color: "#a78bfa", border: "#fbbf24" };
  function lobby(anonymizeNames = false) {
    const game = makeGame({
      config: { gameType: GameType.Private, anonymizeNames },
    });
    game.joinClient(
      makeClient({ clientID: "ace00001", username: "Ace", olIdentity: ID }),
    );
    game.joinClient(makeClient({ clientID: "guest001", username: "Guest" }));
    return game;
  }
  const byId = (clients: ClientInfo[] | undefined, id: string) =>
    clients!.find((c) => c.clientID === id)!;

  it("shows on real names and survives lobby_info encoding", () => {
    const msg: ServerMessage = {
      type: "lobby_info",
      lobby: lobby().gameInfo("guest001"),
      myClientID: "guest001",
    };
    const back = decodeServerMessage(
      encodeServerMessage(msg, undefined),
      undefined,
    );
    if (back.type !== "lobby_info") throw new Error("wrong type");
    expect(byId(back.lobby.clients, "ace00001").olIdentity).toEqual(ID);
    expect(byId(back.lobby.clients, "guest001").olIdentity).toBeUndefined();
  });

  it("is withheld on anonymized entries but kept for yourself", () => {
    const other = lobby(true).gameInfo("guest001");
    expect(byId(other.clients, "ace00001")).not.toHaveProperty("olIdentity");
    const self = lobby(true).gameInfo("ace00001");
    expect(byId(self.clients, "ace00001").olIdentity).toEqual(ID);
  });
});

// OPENLINKD phase 3: the same server-stamped title rides the start message's
// cosmetics so the map draws it under the name.
describe("withOlTitle", () => {
  it("adds the title (and its color) to the cosmetics", () => {
    expect(
      withOlTitle({ flag: "flag:mars" }, { title: "Mogul", color: "#f5b82e" }),
    ).toEqual({
      flag: "flag:mars",
      olTitle: { label: "Mogul", color: "#f5b82e" },
    });
    expect(withOlTitle(undefined, { title: "Ace" })).toEqual({
      olTitle: { label: "Ace" },
    });
  });
  it("passes the cosmetics through when there is no title", () => {
    const c = { flag: "flag:mars" };
    expect(withOlTitle(c, undefined)).toBe(c);
    expect(withOlTitle(c, { border: "#fbbf24" })).toBe(c);
    expect(withOlTitle(undefined, undefined)).toBeUndefined();
  });
});
