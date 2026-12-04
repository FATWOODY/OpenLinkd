// OPENLINKD Winter 2026: the two event cosmetics parse, are not for sale and
// are checked server-side like any other effect.
import {
  CosmeticsSchema,
  findEffectForSlot,
} from "@openfront/shared/CosmeticSchemas";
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

describe("OPENLINKD Winter 2026 cosmetics", () => {
  it("parses the snowfall map skin and the holly burst explosion, unpriced", () => {
    const skin = catalog.effects?.mapSkin?.snowfall_map;
    expect(skin?.effectType).toBe("mapSkin");
    expect(findEffectForSlot(catalog, "atom", "holly_burst")?.name).toBe(
      "holly_burst",
    );
    for (const e of [skin, catalog.effects?.nukeExplosion?.holly_burst]) {
      expect(e?.priceHard).toBeUndefined();
      expect(e?.priceSoft).toBeUndefined();
    }
  });

  it("needs the flare in a game", () => {
    const checker = new PrivilegeCheckerImpl(catalog, base64url.decode);
    const refs = { effects: { mapSkin: "snowfall_map", atom: "holly_burst" } };
    expect(
      checker.isAllowed(["effect:snowfall_map", "effect:holly_burst"], refs)
        .type,
    ).toBe("allowed");
    expect(checker.isAllowed(["effect:snowfall_map"], refs).type).toBe(
      "forbidden",
    );
  });
});
