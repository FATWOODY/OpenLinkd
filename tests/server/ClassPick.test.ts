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

// OPENLINKD classes: changing class from the lobby screen.
describe("GameServer - class pick in the lobby", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  const lobby = (extra: object = {}) => {
    const game = makeGame({
      config: { gameMode: GameMode.FFA, nations: "disabled", ...extra },
    });
    const clients = ["a", "b"].map((t) => makeClient({ clientID: cid(t) }));
    clients.forEach((c) => game.joinClient(c));
    return { game, clients };
  };
  const startClass = (clients: any[], id: string) =>
    mockWsOf(clients[0])
      .sent()
      .find((x): x is ServerStartGameMessage => x.type === "start")!
      .gameStartInfo.players.find((p) => p.clientID === cid(id))?.playerClass;

  test("a change before the start is what the game starts with", async () => {
    const { game, clients } = lobby();
    await mockWsOf(clients[0]).emit({
      type: "class_pick",
      playerClass: "warlord",
    });
    await mockWsOf(clients[0]).emit({
      type: "class_pick",
      playerClass: "aviator",
    });
    await mockWsOf(clients[1]).emit({ type: "class_pick" });
    startGame(game);
    expect(startClass(clients, "a")).toBe("aviator");
    expect(startClass(clients, "b")).toBeUndefined(); // Commander
  });

  test("ignored after the start, and Ranked stays Commander", async () => {
    const { game, clients } = lobby();
    startGame(game);
    await mockWsOf(clients[0]).emit({
      type: "class_pick",
      playerClass: "tycoon",
    });
    expect(clients[0].playerClass).toBe("commander");
    const r = lobby({ rankedType: "ffa" });
    await mockWsOf(r.clients[0]).emit({
      type: "class_pick",
      playerClass: "tycoon",
    });
    startGame(r.game);
    expect(startClass(r.clients, "a")).toBeUndefined();
  });
});
