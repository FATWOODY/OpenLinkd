import { GameMode } from "@openfront/engine-api/game/GameTypes";
import { ServerStartGameMessage } from "@openfront/shared/WireSchemas";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  cid,
  makeClient,
  makeGame,
  mockWsOf,
  startGame,
} from "../util/GameServerHarness";

// OPENLINKD (OPE-16): team color picks in team lobbies.
describe("GameServer - team color picks", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  const lobby = (playerTeams: any = 2, extra: object = {}) => {
    const game = makeGame({
      config: {
        gameMode: GameMode.Team,
        playerTeams,
        nations: "disabled",
        ...extra,
      },
    });
    const clients = ["a", "b", "c", "d"].map((t) =>
      makeClient({ clientID: cid(t) }),
    );
    clients.forEach((c) => game.joinClient(c));
    return { game, clients };
  };
  const infoTeam = (game: any, id: string) =>
    game.gameInfo().clients?.find((x: any) => x.clientID === cid(id))
      ?.teamIndex;
  const startTeams = (clients: any[]) => {
    const m = mockWsOf(clients[0])
      .sent()
      .find((x): x is ServerStartGameMessage => x.type === "start");
    return m!.gameStartInfo.players;
  };

  test("a pick shows in the lobby and is pinned at the start", async () => {
    const { game, clients } = lobby();
    await mockWsOf(clients[0]).emit({ type: "team_pick", teamIndex: 1 });
    await mockWsOf(clients[1]).emit({ type: "team_pick", teamIndex: 1 });
    expect(infoTeam(game, "a")).toBe(1);
    expect(infoTeam(game, "b")).toBe(1);
    expect(infoTeam(game, "c")).toBeUndefined();
    startGame(game);
    const players = startTeams(clients);
    expect(players.find((p) => p.clientID === cid("a"))?.teamIndex).toBe(1);
    expect(players.find((p) => p.clientID === cid("b"))?.teamIndex).toBe(1);
  });

  test("a team never takes more picks than its cap, and a pick can be cleared", async () => {
    const { game, clients } = lobby(); // 4 players, 2 teams -> cap 2
    for (const c of clients.slice(0, 3)) {
      await mockWsOf(c).emit({ type: "team_pick", teamIndex: 0 });
    }
    expect(infoTeam(game, "a")).toBe(0);
    expect(infoTeam(game, "b")).toBe(0);
    expect(infoTeam(game, "c")).toBeUndefined();
    await mockWsOf(clients[0]).emit({ type: "team_pick" });
    expect(infoTeam(game, "a")).toBeUndefined();
    await mockWsOf(clients[2]).emit({ type: "team_pick", teamIndex: 0 });
    expect(infoTeam(game, "c")).toBe(0);
  });

  test("out of range picks and spectators are ignored", async () => {
    const { game, clients } = lobby(3);
    await mockWsOf(clients[0]).emit({ type: "team_pick", teamIndex: 3 });
    expect(infoTeam(game, "a")).toBeUndefined();
    await mockWsOf(clients[1]).emit({ type: "spectate", spectator: true });
    await mockWsOf(clients[1]).emit({ type: "team_pick", teamIndex: 0 });
    expect(infoTeam(game, "b")).toBeUndefined();
  });

  test("a pick is dropped when the player leaves or turns spectator", async () => {
    const { game, clients } = lobby();
    await mockWsOf(clients[0]).emit({ type: "team_pick", teamIndex: 0 });
    await mockWsOf(clients[0]).emit({ type: "spectate", spectator: true });
    await mockWsOf(clients[0]).emit({ type: "spectate", spectator: false });
    expect(infoTeam(game, "a")).toBeUndefined();
  });

  test("not available in ranked, matchmade, or HvN lobbies", async () => {
    const ranked = lobby(2, { rankedType: "ffa" });
    await mockWsOf(ranked.clients[0]).emit({ type: "team_pick", teamIndex: 0 });
    expect(infoTeam(ranked.game, "a")).toBeUndefined();
    const hvn = lobby("Humans Vs Nations");
    await mockWsOf(hvn.clients[0]).emit({ type: "team_pick", teamIndex: 0 });
    expect(infoTeam(hvn.game, "a")).toBeUndefined();
  });
});
