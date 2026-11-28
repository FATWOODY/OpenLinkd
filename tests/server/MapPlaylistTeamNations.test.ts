import { GameMode } from "@openfront/engine-api/game/GameTypes";
import { describe, expect, it, vi } from "vitest";
import { MapPlaylist } from "../../src/server/MapPlaylist";

vi.mock("../../src/server/MapLandTiles", () => ({
  getMapLandTiles: async () => 1_000_000,
}));

// OPENLINKD: public team lobbies keep nations (the building AI), so a small
// lobby is never a human against tribes only.
describe("MapPlaylist team nations (OPENLINKD)", () => {
  it("keeps nations in public team lobbies", async () => {
    const playlist = new MapPlaylist();
    for (let i = 0; i < 20; i++) {
      const config = await playlist.gameConfig("team");
      expect(config.gameMode).toBe(GameMode.Team);
      expect(config.nations).toBe("default");
    }
  });
});
