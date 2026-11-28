import fs from "node:fs";
import { applyLedger, tx } from "./db.js";

export function loadCatalog(path) {
  return JSON.parse(fs.readFileSync(path, "utf8"));
}

// class: OPENLINKD gameplay classes (Admiral, Aviator); flare class:<name>.
const TYPE_KEY = { pattern: "patterns", flag: "flags", skin: "skins", crown: "crowns", class: "classes" };

export function findItem(catalog, type, name) {
  if (type === "effect") {
    for (const g of Object.values(catalog.effects ?? {})) if (g[name]) return g[name];
    return null;
  }
  const k = TYPE_KEY[type];
  return k ? (catalog[k]?.[name] ?? null) : null;
}

export function flareFor(type, name, palette) {
  return type === "pattern" && palette ? `pattern:${name}:${palette}` : `${type}:${name}`;
}

export function usdCents(priceStr) {
  const m = /^\$(\d+)(?:\.(\d{2}))?$/.exec(priceStr ?? "");
  if (!m) throw new Error(`bad price ${priceStr}`);
  return Number(m[1]) * 100 + Number(m[2] ?? 0);
}

/** What a checkout sells: { amountHard, usdCents, item, description } or an error string. */
export function quote(cfg, catalog, body) {
  if (body?.kind === "currency_pack") {
    const p = catalog.currencyPacks?.[body.packName];
    if (!p || p.currency !== "hard" || !p.product) return { error: "Pack not available" };
    return { amountHard: p.amount + p.bonusAmount, usdCents: usdCents(p.product.price), item: p.name,
      description: `OPENLINKD ${p.displayName}: ${p.amount + p.bonusAmount} Plutonium` };
  }
  if (body?.kind === "custom_currency") {
    const n = body.hardAmount;
    if (!Number.isInteger(n) || n < cfg.customMin || n > cfg.customMax) return { error: "Bad request" };
    // 20 Pu = $1.00 → 5 cents each
    return { amountHard: n, usdCents: n * (100 / cfg.customRatePerDollar), item: `custom_${n}`,
      description: `OPENLINKD ${n} Plutonium` };
  }
  return { error: "Bad request" };
}

export function ownedFlares(db, userId) {
  return db.prepare("SELECT flare FROM flares WHERE user_id=?").all(userId).map((r) => r.flare);
}

/** POST /shop/purchase */
export function purchaseSingle(db, catalog, userId, body) {
  const { cosmeticType, cosmeticName, currencyType, colorPaletteName } = body ?? {};
  if (!["pattern", "flag", "skin", "crown", "effect", "class"].includes(cosmeticType) || typeof cosmeticName !== "string"
      || !["hard", "soft"].includes(currencyType)) return { status: 400, body: { reason: "Bad request" } };
  const item = findItem(catalog, cosmeticType, cosmeticName);
  const price = currencyType === "hard" ? item?.priceHard : item?.priceSoft;
  if (!item || typeof price !== "number" || price <= 0) return { status: 400, body: { reason: "Item not for sale" } };
  let palette = null;
  if (cosmeticType === "pattern" && colorPaletteName) {
    const ok = (item.colorPalettes ?? []).some((p) => p.name === colorPaletteName && !p.isArchived);
    if (!ok) return { status: 400, body: { reason: "Unknown color palette" } };
    palette = colorPaletteName;
  }
  const flare = flareFor(cosmeticType, cosmeticName, palette);
  return tx(db, () => {
    if (db.prepare("SELECT 1 FROM flares WHERE user_id=? AND (flare=? OR flare=?)").get(userId, flare, `${cosmeticType}:*`))
      return { status: 409, body: { error: "Already owned", message: "Already owned" } };
    try {
      applyLedger(db, userId, currencyType, -price, `buy ${flare}`, `buy:${userId}:${flare}`);
    } catch (e) {
      if (e.code === "insufficient_balance") return { status: 400, body: { reason: "Insufficient balance" } };
      throw e;
    }
    db.prepare("INSERT INTO flares(user_id,flare,source,created_at) VALUES (?,?,?,?)").run(userId, flare, "shop", Date.now());
    return { status: 200, body: { flare, currencyType, amount: String(price) } };
  });
}

/** POST /shop/purchase/pack */
export function purchasePack(db, catalog, userId, body) {
  const pack = catalog.packs?.[body?.packName];
  if (!pack) return { status: 400, body: { reason: "Pack not found" } };
  if (!(pack.priceHard > 0)) return { status: 400, body: { reason: "Pack not available for hard currency" } };
  if (!pack.items?.length) return { status: 400, body: { reason: "Pack has no items" } };
  const flares = pack.items.map((i) => flareFor(i.type, i.name, i.colorPalette));
  return tx(db, () => {
    const have = new Set(ownedFlares(db, userId));
    const owned = flares.filter((f) => have.has(f));
    if (owned.length) return { status: 409, body: { error: "Already owned", ownedFlareNames: owned } };
    try {
      applyLedger(db, userId, "hard", -pack.priceHard, `pack ${pack.name}`, `pack:${userId}:${pack.name}`);
    } catch (e) {
      if (e.code === "insufficient_balance") return { status: 400, body: { reason: "Insufficient balance" } };
      throw e;
    }
    const ins = db.prepare("INSERT OR IGNORE INTO flares(user_id,flare,source,created_at) VALUES (?,?,?,?)");
    for (const f of flares) ins.run(userId, f, `pack:${pack.name}`, Date.now());
    return { status: 200, body: { packName: pack.name, currencyType: "hard", amount: String(pack.priceHard), flareNames: flares } };
  });
}
