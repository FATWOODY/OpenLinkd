// Guards the real catalog (resources/public/openlinkd-cosmetics/cosmetics.json) so every flare a purchase
// can grant is something the client can show and equip.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../resources/public");
const catalogPath = path.join(root, "openlinkd-cosmetics/cosmetics.json");
const present = fs.existsSync(catalogPath);
const catalog = present ? JSON.parse(fs.readFileSync(catalogPath, "utf8")) : null;

test("every pack item exists in the catalog and a pattern pack item names a palette the pattern offers", { skip: !present }, () => {
  for (const pack of Object.values(catalog.packs)) {
    assert.ok(pack.priceHard > 0, `${pack.name} has a price`);
    for (const it of pack.items) {
      if (it.type === "pattern") {
        const pat = catalog.patterns[it.name];
        assert.ok(pat, `${pack.name}: pattern ${it.name} exists`);
        if (it.colorPalette) {
          assert.ok(catalog.colorPalettes[it.colorPalette], `${pack.name}: palette ${it.colorPalette} exists`);
          assert.ok(pat.colorPalettes.some((p) => p.name === it.colorPalette && !p.isArchived),
            `${pack.name}: ${it.name} must list palette ${it.colorPalette}, or the buyer owns a pattern with no tile`);
        }
      } else if (it.type === "effect") {
        assert.ok(Object.values(catalog.effects).some((g) => g[it.name]), `${pack.name}: effect ${it.name} exists`);
      } else {
        assert.ok(catalog[`${it.type}s`]?.[it.name], `${pack.name}: ${it.type} ${it.name} exists`);
      }
    }
  }
});

test("every priced cosmetic has a price in both currencies, real palettes and an image that ships", { skip: !present }, () => {
  for (const [name, p] of Object.entries(catalog.patterns)) {
    for (const pal of p.colorPalettes) assert.ok(catalog.colorPalettes[pal.name], `${name}: palette ${pal.name} exists`);
    if (name !== "supporter_sigil") assert.ok(p.priceHard > 0 && p.priceSoft > 0, `${name} priced`);
  }
  for (const k of ["flags", "crowns", "skins"]) {
    for (const [name, i] of Object.entries(catalog[k])) {
      assert.ok(i.priceHard > 0, `${k}/${name} priced`);
      assert.ok(fs.existsSync(path.join(root, i.url)), `${k}/${name}: ${i.url} ships`);
    }
  }
  // Event rewards (an "event" key, see scripts/openlinkd/gen_winter_cosmetics.py) are never sold.
  for (const g of Object.values(catalog.effects)) for (const [name, e] of Object.entries(g)) {
    if (e.event) assert.ok(e.priceHard === undefined && e.priceSoft === undefined, `event effect ${name} is not for sale`);
    else assert.ok(e.priceHard > 0, `effect ${name} priced`);
  }
});
