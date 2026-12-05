import { Difficulty, GameMode } from "@openfront/engine-api/game/GameTypes";
import { GameConfigPatchSchema } from "@openfront/engine-api/Schemas";
import { ServerStartGameMessage } from "@openfront/shared/WireSchemas";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  cid,
  makeClient,
  makeGame,
  mockWsOf,
  startGame,
} from "../util/GameServerHarness";

// OPENLINKD team wars: a private lobby playing a historical team scenario.
// Picks are nations (one player each); everyone else is seated on the side
// with fewer humans, and the start carries the scenario's assignments.
const pick = {
  id: "olviet1965",
  hash: "a".repeat(64),
  difficulty: Difficulty.Medium,
  nations: [
    { id: "h1965nvn", side: 0 },
    { id: "h1965vcg", side: 0 },
    { id: "h1965svn", side: 1 },
    { id: "h1965usa", side: 1 },
  ],
};

describe("GameServer - team war lobbies", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  const lobby = (n = 3) => {
    const game = makeGame({ config: { nations: "disabled" } });
    const clients = ["a", "b", "c", "d", "e"]
      .slice(0, n)
      .map((t) => makeClient({ clientID: cid(t) }));
    clients.forEach((c) => game.joinClient(c));
    game.updateGameConfig(
      GameConfigPatchSchema.parse({
        olScenario: pick,
        gameMode: GameMode.Team,
        playerTeams: 2,
        maxPlayers: null,
      }),
    );
    return { game, clients };
  };
  const info = (game: any, id: string) =>
    game.gameInfo().clients?.find((x: any) => x.clientID === cid(id))
      ?.teamIndex;
  const startOf = (c: any) =>
    mockWsOf(c)
      .sent()
      .find((x): x is ServerStartGameMessage => x.type === "start")!
      .gameStartInfo;

  test("the lobby plays FFA, capped at the playable nations", () => {
    const { game } = lobby();
    expect(game.gameConfig.gameMode).toBe(GameMode.FFA);
    expect(game.gameConfig.maxPlayers).toBe(4);
    expect(game.gameConfig.olScenario?.id).toBe("olviet1965");
  });

  test("a nation takes one player, picks stand, the rest balance by side", async () => {
    const { game, clients } = lobby(3);
    await mockWsOf(clients[0]).emit({ type: "team_pick", teamIndex: 0 });
    await mockWsOf(clients[1]).emit({ type: "team_pick", teamIndex: 0 });
    expect(info(game, "a")).toBe(0);
    expect(info(game, "b")).toBeUndefined();
    await mockWsOf(clients[1]).emit({ type: "team_pick", teamIndex: 1 });
    expect(info(game, "b")).toBe(1);
    await mockWsOf(clients[2]).emit({ type: "team_pick", teamIndex: 9 });
    expect(info(game, "c")).toBeUndefined();
    startGame(game);
    const start = startOf(clients[0]);
    expect(start.scenario).toEqual({
      id: "olviet1965",
      version: 1,
      hash: "a".repeat(64),
      assignments: [
        { clientID: cid("a"), nationID: "h1965nvn" },
        { clientID: cid("b"), nationID: "h1965vcg" },
        { clientID: cid("c"), nationID: "h1965svn" },
      ],
    });
    expect(start.players.every((p) => p.teamIndex === undefined)).toBe(true);
  });

  test("changing or clearing the scenario drops the picks", async () => {
    const { game, clients } = lobby(2);
    await mockWsOf(clients[0]).emit({ type: "team_pick", teamIndex: 2 });
    expect(info(game, "a")).toBe(2);
    game.updateGameConfig(
      GameConfigPatchSchema.parse({
        olScenario: { ...pick, id: "olteam1914" },
      }),
    );
    expect(info(game, "a")).toBeUndefined();
    game.updateGameConfig(GameConfigPatchSchema.parse({ olScenario: null }));
    expect(game.gameConfig.olScenario).toBeUndefined();
  });

  test("a bad scenario pick is refused by the schema", () => {
    expect(
      GameConfigPatchSchema.safeParse({
        olScenario: { ...pick, hash: "nothex" },
      }).success,
    ).toBe(false);
    expect(
      GameConfigPatchSchema.safeParse({
        olScenario: { ...pick, nations: [{ id: "h1965nvn", side: 9 }] },
      }).success,
    ).toBe(false);
  });
});
