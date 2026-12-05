// OPENLINKD phase 4: the live games report from workers to the master.
import { describe, expect, it } from "vitest";
import {
  LiveGameSchema,
  WorkerMessageSchema,
} from "../../src/server/IPCBridgeSchema";

describe("live games report", () => {
  const game = {
    gameID: "AbCd1234",
    map: "Europe",
    mode: "Free For All",
    players: 12,
    startedAt: 1_700_000_000_000,
  };
  it("rides the lobby list, optional for older workers", () => {
    expect(
      WorkerMessageSchema.safeParse({ type: "lobbyList", lobbies: [] }).success,
    ).toBe(true);
    expect(
      WorkerMessageSchema.safeParse({
        type: "lobbyList",
        lobbies: [],
        liveGames: 1,
        live: [game],
      }).success,
    ).toBe(true);
  });
  it("checks each entry", () => {
    expect(LiveGameSchema.safeParse(game).success).toBe(true);
    expect(LiveGameSchema.safeParse({ ...game, teams: 2 }).success).toBe(true);
    expect(LiveGameSchema.safeParse({ ...game, gameID: "../x" }).success).toBe(
      false,
    );
    expect(LiveGameSchema.safeParse({ ...game, players: -1 }).success).toBe(
      false,
    );
  });
});
