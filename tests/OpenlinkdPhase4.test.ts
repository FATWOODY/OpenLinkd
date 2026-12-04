// OPENLINKD phase 4: store cosmetics (map skins, patterns, nuke explosions)
// and the Supporter lobby perk, checked against the real catalog and wire.
import {
  CosmeticsSchema,
  findEffectForSlot,
} from "@openfront/shared/CosmeticSchemas";
import { decodePatternData } from "@openfront/shared/PatternDecoder";
import {
  PublicGameInfoSchema,
  SupporterLobbyColorSchema,
} from "@openfront/shared/WireSchemas";
import {
  decodeLobbyMessage,
  encodeLobbyMessage,
} from "@openfront/shared/ZbinWire";
import fs from "fs";
import { base64url } from "jose";
import path from "path";
import { describe, expect, it } from "vitest";
import { PrivilegeCheckerImpl } from "../src/server/Privilege";

const raw = JSON.parse(
  fs.readFileSync(
    path.join(
      __dirname,
      "../resources/public/openlinkd-cosmetics/cosmetics.json",
    ),
    "utf8",
  ),
);
const catalog = CosmeticsSchema.parse(raw);

const SKINS = [
  "polar_map",
  "dune_sea_map",
  "tropic_map",
  "autumn_map",
  "parchment_map",
  "ashfall_map",
  "midnight_map",
];
const PATTERNS = [
  "herringbone",
  "basketweave",
  "triangles",
  "lattice",
  "ripples",
  "crescents",
  "sunburst",
  "labyrinth",
];
const BOOMS: [string, string][] = [
  ["plasma_ring", "atom"],
  ["solar_flare", "atom"],
  ["abyss_ring", "hydro"],
  ["crimson_embers", "hydro"],
  ["frost_shards", "mirvWarhead"],
  ["toxic_embers", "mirvWarhead"],
];

describe("OPENLINKD phase 4 catalog", () => {
  it("parses every new item (none dropped by the lenient effect records)", () => {
    // Event skins (an "event" key, e.g. Winter 2026's snowfall_map) are
    // checked in OpenlinkdWinter.test.ts.
    const eventSkins = Object.keys(raw.effects.mapSkin).filter(
      (n) => raw.effects.mapSkin[n].event,
    );
    expect(
      Object.keys(catalog.effects?.mapSkin ?? {})
        .filter((n) => !eventSkins.includes(n))
        .sort(),
    ).toEqual([...SKINS].sort());
    for (const n of PATTERNS) {
      const p = catalog.patterns[n];
      expect(p, n).toBeDefined();
      expect(() =>
        decodePatternData(p.pattern, base64url.decode),
      ).not.toThrow();
    }
    for (const [n, slot] of BOOMS) {
      expect(findEffectForSlot(catalog, slot, n)?.name, n).toBe(n);
      // An explosion only fits its own bomb's slot.
      expect(findEffectForSlot(catalog, "atom", n) !== undefined).toBe(
        slot === "atom",
      );
    }
  });

  it("checks ownership server-side the same way as other effects", () => {
    const checker = new PrivilegeCheckerImpl(catalog, base64url.decode);
    const refs = { effects: { mapSkin: "polar_map", atom: "plasma_ring" } };
    const ok = checker.isAllowed(
      ["effect:polar_map", "effect:plasma_ring"],
      refs,
    );
    expect(ok.type).toBe("allowed");
    if (ok.type === "allowed") {
      expect(ok.cosmetics.effects?.mapSkin).toEqual({
        name: "polar_map",
        effectType: "mapSkin",
      });
    }
    expect(checker.isAllowed(["effect:plasma_ring"], refs).type).toBe(
      "forbidden",
    );
    expect(checker.isAllowed([], { patternName: "lattice" }).type).toBe(
      "forbidden",
    );
    expect(
      checker.isAllowed(["pattern:lattice:ol_royal"], {
        patternName: "lattice",
        patternColorPaletteName: "ol_royal",
      }).type,
    ).toBe("allowed");
  });
});

describe("OPENLINKD phase 4 supporter lobby wire", () => {
  it("carries the supporter color through the lobby list frame", () => {
    const lobby = PublicGameInfoSchema.parse({
      gameID: "AbCd1234",
      numClients: 3,
      publicGameType: "hosted",
      custom: true,
      supporterColor: "violet",
    });
    const frame = decodeLobbyMessage(
      encodeLobbyMessage({
        type: "full",
        serverTime: 1,
        games: {
          hosted: [
            lobby,
            { ...lobby, gameID: "EfGh5678", supporterColor: undefined },
          ],
        },
      }),
    );
    expect(frame.type).toBe("full");
    if (frame.type === "full") {
      expect(frame.games.hosted?.[0].supporterColor).toBe("violet");
      expect(frame.games.hosted?.[1].supporterColor).toBeUndefined();
    }
    // A closed set: free-form colors are refused.
    expect(SupporterLobbyColorSchema.safeParse("#ff0000").success).toBe(false);
  });
});
