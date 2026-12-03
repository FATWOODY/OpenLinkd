// OPENLINKD phase 4: map skins, new patterns and nuke explosions are sold
// through the existing purchase path and grant the same flares the game
// server checks (Privilege.ts: "effect:<name>", "pattern:<name>:<palette>").
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDb, applyLedger } from "../src/db.js";
import { purchaseSingle, ownedFlares } from "../src/shop.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const catalogPath = path.resolve(here, "../../resources/public/openlinkd-cosmetics/cosmetics.json");
const present = fs.existsSync(catalogPath);
const catalog = present ? JSON.parse(fs.readFileSync(catalogPath, "utf8")) : null;

const SKINS = ["polar_map", "dune_sea_map", "tropic_map", "autumn_map", "parchment_map", "ashfall_map", "midnight_map"];
const PATTERNS = ["herringbone", "basketweave", "triangles", "lattice", "ripples", "crescents", "sunburst", "labyrinth"];
const BOOMS = ["plasma_ring", "solar_flare", "abyss_ring", "crimson_embers", "frost_shards", "toxic_embers"];

function user(db) {
  db.prepare("INSERT INTO users(id,public_id,username,username_lc,discriminator,email,email_lc,pw_hash,created_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .run("U", "p_U", "U", "u", "0001", "u@x.test", "u@x.test", "x", Date.now());
}

test("phase 4 items are in the catalog and priced like their peers", { skip: !present }, () => {
  for (const n of SKINS) {
    const e = catalog.effects.mapSkin[n];
    assert.ok(e, n);
    assert.equal(e.effectType, "mapSkin");
    assert.ok(e.priceHard > 0 && e.priceSoft === e.priceHard * 45, `${n} priced`);
  }
  for (const n of PATTERNS) assert.ok(catalog.patterns[n].priceHard > 0, n);
  for (const n of BOOMS) assert.equal(catalog.effects.nukeExplosion[n].effectType, "nukeExplosion");
  // Effect flares are "effect:<name>", so names must be unique across groups.
  const names = Object.values(catalog.effects).flatMap((g) => Object.keys(g));
  assert.equal(new Set(names).size, names.length);
});

test("buying a map skin, a pattern and an explosion grants the flares", { skip: !present }, () => {
  const db = openDb(":memory:");
  user(db);
  applyLedger(db, "U", "hard", 1300, "grant", "g:U:h");
  applyLedger(db, "U", "soft", 3375, "grant", "g:U:s");
  const buy = (cosmeticType, cosmeticName, currencyType, colorPaletteName) =>
    purchaseSingle(db, catalog, "U", { cosmeticType, cosmeticName, currencyType, colorPaletteName });
  assert.equal(buy("effect", "midnight_map", "hard").status, 200);
  assert.equal(buy("pattern", "lattice", "hard", "ol_royal").status, 200);
  assert.equal(buy("effect", "plasma_ring", "soft").status, 200);
  assert.equal(buy("effect", "midnight_map", "hard").status, 409);
  assert.equal(buy("effect", "ashfall_map", "hard").body.reason, "Insufficient balance");
  assert.deepEqual(ownedFlares(db, "U").sort(), ["effect:midnight_map", "effect:plasma_ring", "pattern:lattice:ol_royal"]);
  assert.deepEqual({ ...db.prepare("SELECT hard, soft FROM users WHERE id=?").get("U") }, { hard: 100, soft: 0 });
});
