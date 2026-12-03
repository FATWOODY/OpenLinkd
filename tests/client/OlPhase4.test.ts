import { CosmeticsSchema } from "@openfront/shared/CosmeticSchemas";
import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { applyMapSkin, mapSkinFor } from "../../src/client/OlMapSkin";
import {
  filterSupporterLobbies,
  supporterTextClass,
} from "../../src/client/OlSupporterLobbyStyle";
import { createRenderSettings } from "../../src/client/render/gl/RenderSettings";

const catalog = CosmeticsSchema.parse(
  JSON.parse(
    fs.readFileSync(
      path.join(
        __dirname,
        "../../resources/public/openlinkd-cosmetics/cosmetics.json",
      ),
      "utf8",
    ),
  ),
);

describe("OPENLINKD phase 4 map skins", () => {
  it("recolors the terrain from the player's own validated map skin", () => {
    const settings = createRenderSettings();
    const before = { ...settings.terrain };
    const skin = mapSkinFor(catalog, {
      effects: { mapSkin: { name: "midnight_map", effectType: "mapSkin" } },
    });
    expect(skin?.oceanColor).toBe("#0b1230");
    applyMapSkin(settings, skin);
    expect(settings.terrain.oceanColor).toBe("#0b1230");
    expect(settings.terrain.mountainColor).toBe("#b3abff");
    // No background in the catalog skins: the map silhouette stays.
    expect(settings.terrain.backgroundColor).toBe(before.backgroundColor);
  });

  it("leaves the terrain alone without a skin or for an unknown one", () => {
    const settings = createRenderSettings();
    const before = { ...settings.terrain };
    applyMapSkin(settings, mapSkinFor(catalog, undefined));
    applyMapSkin(
      settings,
      mapSkinFor(catalog, {
        effects: { mapSkin: { name: "nope", effectType: "mapSkin" } },
      }),
    );
    expect(settings.terrain).toEqual(before);
  });
});

describe("OPENLINKD phase 4 supporter lobbies", () => {
  it("filters to supporter lobbies and styles from a closed set", () => {
    const lobbies = [
      { gameID: "a", supporterColor: "gold" as const },
      { gameID: "b" },
    ];
    expect(filterSupporterLobbies(lobbies, false).map((l) => l.gameID)).toEqual(
      ["a", "b"],
    );
    expect(filterSupporterLobbies(lobbies, true).map((l) => l.gameID)).toEqual([
      "a",
    ]);
    expect(supporterTextClass("gold")).toBe("text-amber-300");
    expect(supporterTextClass(undefined)).toBe(null);
  });
});
