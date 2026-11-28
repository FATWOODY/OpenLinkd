import {
  GameMode,
  GameType,
  PlayerType,
  RankedType,
} from "@openfront/engine-api/game/GameTypes";
import type { GameConfig } from "@openfront/engine-api/Schemas";
import { describe, expect, it } from "vitest";
import {
  ffaRatingGameOf,
  viewerHasFfaRating,
} from "../../src/client/components/ffaRating/FfaRatingEligibility";

const game = (
  cfg: Partial<GameConfig>,
  opts: {
    replay?: boolean;
    me?: boolean;
    spawned?: boolean;
    humans?: number;
  } = {},
) =>
  ({
    gameID: () => "g1",
    config: () => ({
      gameConfig: () => ({
        gameType: GameType.Public,
        gameMode: GameMode.FFA,
        rankedType: undefined,
        ...cfg,
      }),
      isReplay: () => opts.replay ?? false,
    }),
    myPlayer: () =>
      (opts.me ?? true) ? { hasSpawned: () => opts.spawned ?? true } : null,
    players: () => [
      ...Array.from({ length: opts.humans ?? 12 }, () => ({
        type: () => PlayerType.Human,
        hasSpawned: () => true,
      })),
      { type: () => PlayerType.Human, hasSpawned: () => false },
      { type: () => PlayerType.Bot, hasSpawned: () => true },
    ],
  }) as never;

// OPENLINKD: only Ranked FFA (rankedType "ffa") is rated; casual FFA is not.
describe("ffaRatingGameOf", () => {
  const ranked = { rankedType: RankedType.FreeForAll };
  it("counts spawned humans in a public ranked FFA game", () => {
    expect(ffaRatingGameOf(game(ranked), "ranked")).toEqual({
      gameId: "g1",
      lobbyHumans: 12,
    });
  });

  it("decides from the config, not the lobby slot", () => {
    expect(ffaRatingGameOf(game(ranked), undefined)).not.toBeNull();
  });

  it.each([
    ["a casual public FFA game", game({})],
    ["a private game", game({ ...ranked, gameType: GameType.Private })],
    ["singleplayer", game({ ...ranked, gameType: GameType.Singleplayer })],
    ["a team game", game({ ...ranked, gameMode: GameMode.Team })],
    ["a 1v1 ranked game", game({ rankedType: RankedType.OneVOne })],
    ["a replay", game(ranked, { replay: true })],
    ["a spectator", game(ranked, { me: false })],
    ["a viewer who never spawned", game(ranked, { spawned: false })],
  ])("has no rating for %s", (_, g) => {
    expect(ffaRatingGameOf(g, "ffa")).toBeNull();
  });
});

describe("viewerHasFfaRating", () => {
  it.each([
    ["trusted", { tier: "Gold I", elo: 1600 }, true],
    ["trusted", { games: 3, wins: 0, calibrationGames: 3 }, true],
    // API not live: frozen Elo only.
    ["trusted", { elo: 1234 }, false],
    // Trust gates only the public listing: an untrusted account is rated.
    ["untrusted", { tier: "Gold I", elo: 1600 }, true],
    [null, { calibrationGames: 3 }, true],
    ["untrusted", { elo: 1234 }, false],
  ] as const)("viewer %s with %j → %s", (trustTier, ffa, expected) => {
    expect(
      viewerHasFfaRating({
        player: { trustTier, leaderboard: { ffa } },
      } as never),
    ).toBe(expected);
  });

  it("is false without a leaderboard entry", () => {
    expect(
      viewerHasFfaRating({ player: { trustTier: "trusted" } } as never),
    ).toBe(false);
  });
});
