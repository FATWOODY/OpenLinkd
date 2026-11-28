// OPENLINKD classes: Admiral and Aviator are shop items granting class:<name>.
import test from "node:test";
import assert from "node:assert/strict";
import { openDb, applyLedger } from "../src/db.js";
import { loadCatalog, purchaseSingle, ownedFlares } from "../src/shop.js";

const catalog = loadCatalog(new URL("./cosmetics.fixture.json", import.meta.url));

function user(db, id, hard, soft) {
  db.prepare("INSERT INTO users(id,public_id,username,username_lc,discriminator,email,email_lc,pw_hash,created_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(id, `p_${id}`, id, id.toLowerCase(), "0001", `${id}@x.test`, `${id}@x.test`, "x", Date.now());
  if (hard) applyLedger(db, id, "hard", hard, "grant", `g:${id}:h`);
  if (soft) applyLedger(db, id, "soft", soft, "grant", `g:${id}:s`);
}

test("classes are priced 400 Plutonium or 18000 Caps", () => {
  for (const n of ["admiral", "aviator"]) {
    assert.equal(catalog.classes[n].priceHard, 400);
    assert.equal(catalog.classes[n].priceSoft, 18000);
  }
});

test("buying a class grants class:<name> once, in either currency", () => {
  const db = openDb(":memory:");
  user(db, "Buyer", 500, 18000);
  const a = purchaseSingle(db, catalog, "Buyer", { cosmeticType: "class", cosmeticName: "admiral", currencyType: "hard" });
  assert.equal(a.status, 200); assert.equal(a.body.flare, "class:admiral"); assert.equal(a.body.amount, "400");
  assert.equal(purchaseSingle(db, catalog, "Buyer", { cosmeticType: "class", cosmeticName: "admiral", currencyType: "soft" }).status, 409);
  const b = purchaseSingle(db, catalog, "Buyer", { cosmeticType: "class", cosmeticName: "aviator", currencyType: "soft" });
  assert.equal(b.status, 200);
  assert.deepEqual(ownedFlares(db, "Buyer").sort(), ["class:admiral", "class:aviator"]);
  const bal = db.prepare("SELECT hard, soft FROM users WHERE id=?").get("Buyer");
  assert.deepEqual({ ...bal }, { hard: 100, soft: 0 });
});

test("free classes are not for sale and a short balance is refused", () => {
  const db = openDb(":memory:");
  user(db, "Poor", 100, 0);
  for (const n of ["commander", "tycoon", "warlord"])
    assert.equal(purchaseSingle(db, catalog, "Poor", { cosmeticType: "class", cosmeticName: n, currencyType: "hard" }).body.reason, "Item not for sale");
  assert.equal(purchaseSingle(db, catalog, "Poor", { cosmeticType: "class", cosmeticName: "aviator", currencyType: "hard" }).body.reason, "Insufficient balance");
  assert.deepEqual(ownedFlares(db, "Poor"), []);
});
