import {
  GameMode,
  GameType,
  RankedType,
} from "@openfront/engine-api/game/GameTypes";
import { GameConfigSchema } from "@openfront/engine-api/Schemas";
import { PublicGameTypeSchema } from "@openfront/shared/WireSchemas";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GamePhase,
  RANKED_EXTENSION_MS,
  RANKED_MAX_EXTENSIONS,
} from "../../src/server/GameServer";
import {
  MapPlaylist,
  RANKED_FFA_MAP_POOL,
  RANKED_FFA_MAX_PLAYERS,
} from "../../src/server/MapPlaylist";
import { makeClient, makeGame, mockLogger } from "../util/GameServerHarness";

vi.mock("../../src/server/MapLandTiles", () => ({
  getMapLandTiles: async () => 1_000_000,
}));

// OPENLINKD Ranked FFA: a scheduled public bucket, standard settings, trusted
// (signed-in, verified) entry only, and a minimum-player countdown extension.
describe("ranked lobby config", () => {
  it("is a scheduled public game type", () => {
    expect(PublicGameTypeSchema.options).toContain("ranked");
  });

  it("builds a standard trusted ranked FFA config from the pool", async () => {
    for (let i = 0; i < 20; i++) {
      const config = await new MapPlaylist().gameConfig("ranked");
      expect(config.gameType).toBe(GameType.Public);
      expect(config.gameMode).toBe(GameMode.FFA);
      expect(config.rankedType).toBe(RankedType.FreeForAll);
      expect(config.trusted).toBe(true);
      expect(config.maxPlayers).toBe(RANKED_FFA_MAX_PLAYERS);
      expect(RANKED_FFA_MAP_POOL).toContain(config.gameMap);
      expect(config.infiniteGold).toBe(false);
      expect(config.instantBuild).toBe(false);
      expect(config.disabledUnits).toEqual([]);
      expect(GameConfigSchema.safeParse(config).success).toBe(true);
    }
  });

  it("leaves casual lobbies unranked", async () => {
    const p = new MapPlaylist();
    for (const t of ["ffa", "team", "special"] as const) {
      const config = await p.gameConfig(t);
      expect(config.rankedType).toBeUndefined();
    }
  });
});

describe("ranked minimum players", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_700_000_000_000);
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  const rankedGame = (startsAt: number) =>
    makeGame({
      log: mockLogger(),
      startsAt,
      publicGameType: "ranked",
      config: {
        gameType: GameType.Public,
        gameMode: GameMode.FFA,
        rankedType: RankedType.FreeForAll,
        trusted: true,
        maxPlayers: 12,
      },
    });

  it("extends the countdown while one player waits, then starts anyway", () => {
    const game = rankedGame(Date.now() + 10_000);
    game.joinClient(makeClient({ trusted: true }));
    vi.advanceTimersByTime(10_000);
    for (let i = 0; i < RANKED_MAX_EXTENSIONS; i++) {
      expect(game.phase()).toBe(GamePhase.Lobby);
      expect(game.gameInfo().startsAt).toBe(Date.now() + RANKED_EXTENSION_MS);
      vi.advanceTimersByTime(RANKED_EXTENSION_MS);
    }
    expect(game.phase()).toBe(GamePhase.Active);
  });

  it("starts on time with two players", () => {
    const game = rankedGame(Date.now() + 10_000);
    game.joinClient(makeClient({ trusted: true }));
    game.joinClient(makeClient({ trusted: true }));
    vi.advanceTimersByTime(10_000);
    expect(game.phase()).toBe(GamePhase.Active);
  });

  it("never extends a casual lobby", () => {
    const game = makeGame({
      startsAt: Date.now() + 10_000,
      publicGameType: "ffa",
      config: { gameType: GameType.Public, gameMode: GameMode.FFA },
    });
    game.joinClient(makeClient());
    vi.advanceTimersByTime(10_000);
    expect(game.phase()).toBe(GamePhase.Active);
  });
});
