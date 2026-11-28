import { GameConfig, GameConfigSchema } from "@openfront/engine-api/Schemas";
import { describe, expect, it, vi } from "vitest";
import { MapPlaylist } from "../../src/server/MapPlaylist";

vi.mock("../../src/server/MapLandTiles", () => ({
  getMapLandTiles: async () => 1_000_000,
}));

// OPENLINKD disables trusted-only public lobbies (TRUSTED_PUBLIC_EVERY = 0):
// no trust tier exists on this deployment, so every public lobby is open.
describe("MapPlaylist trusted-only public games", () => {
  it("never marks a public game trusted-only", async () => {
    const playlist = new MapPlaylist();
    const types = ["ffa", "team", "special"] as const;
    for (let i = 0; i < 28; i++) {
      const config = await playlist.gameConfig(types[i % 3]);
      expect(GameConfigSchema.safeParse(config).success).toBe(true);
      expect(config.trusted).toBeUndefined();
    }
  });

  it("never rolls the crowded modifier for trusted special games", async () => {
    // Crowded would set 60/125 players only for the trusted cap to undo it,
    // leaving a badge with no effect — so it must be excluded up front.
    const playlist = new MapPlaylist() as unknown as {
      getSpecialConfig(trusted: boolean): Promise<GameConfig>;
    };
    for (let i = 0; i < 50; i++) {
      const config = await playlist.getSpecialConfig(true);
      expect(config.publicGameModifiers?.isCrowded).toBeUndefined();
      expect(config.maxPlayers).toBeLessThanOrEqual(25);
    }
  });

  it("stays open whatever Math.random returns", async () => {
    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0.1);
    try {
      const playlist = new MapPlaylist();
      expect((await playlist.gameConfig("ffa")).trusted).toBeUndefined();
      randomSpy.mockReturnValue(0.9);
      for (let i = 0; i < 5; i++) await playlist.gameConfig("team");
      expect((await playlist.gameConfig("special")).trusted).toBeUndefined();
    } finally {
      randomSpy.mockRestore();
    }
  });
});
