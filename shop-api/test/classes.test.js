// OPENLINKD: classes are free for everyone, so the shop never sells one.
import test from "node:test";
import assert from "node:assert/strict";
import { openDb, applyLedger } from "../src/db.js";
import { loadCatalog, purchaseSingle, ownedFlares } from "../src/shop.js";

const catalog = loadCatalog(new URL("./cosmetics.fixture.json", import.meta.url));

test("the catalog has no classes", () => {
  assert.equal(catalog.classes, undefined);
});

test("no class can be bought, and nothing is charged", () => {
  const db = openDb(":memory:");
  db.prepare("INSERT INTO users(id,public_id,username,username_lc,discriminator,email,email_lc,pw_hash,created_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .run("U", "p_U", "U", "u", "0001", "u@x.test", "u@x.test", "x", Date.now());
  applyLedger(db, "U", "hard", 500, "grant", "g:U:h");
  applyLedger(db, "U", "soft", 20000, "grant", "g:U:s");
  for (const n of ["commander", "tycoon", "warlord", "admiral", "aviator"])
    for (const currencyType of ["hard", "soft"])
      assert.equal(purchaseSingle(db, catalog, "U", { cosmeticType: "class", cosmeticName: n, currencyType }).status, 400);
  assert.deepEqual(ownedFlares(db, "U"), []);
  assert.deepEqual({ ...db.prepare("SELECT hard, soft FROM users WHERE id=?").get("U") }, { hard: 500, soft: 20000 });
});
