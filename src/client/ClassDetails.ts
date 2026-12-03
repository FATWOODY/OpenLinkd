// OPENLINKD classes: the full perk list for the class picker, built from the
// same numbers the engine uses (packages/engine-api/src/game/PlayerClasses.ts)
// so the text cannot drift from the rules. Measured in
// tests/OpenlinkdClassesSim.test.ts. Markets, Barracks and Trophy Hall are
// passive class bonuses, not buildings you place.
import {
  AIRLIFT,
  CLASS_MODIFIERS,
  type PlayerClass,
} from "@openfront/engine-api/game/PlayerClasses";

export interface ClassDetailLine {
  kind: "plus" | "minus" | "info";
  /** Short name of the perk, e.g. "Markets". */
  name: string;
  text: string;
}

// Base numbers the class multipliers apply to (EngineConfig / Config).
const BASE_GOLD_PER_TICK = 100;
const BASE_BOATS = CLASS_MODIFIERS.commander.boatMax;
const WARSHIP_FIRST_COST = 250_000;
const WARSHIP_HEALTH = 1000;
const SAM_FIRST_COST = 1_500_000;
const SAM_RELOAD_TICKS = 90;

const pct = (x: number) => `${Math.round(Math.abs(x) * 100)}%`;
const num = (n: number) => n.toLocaleString("en-US");
const k = (n: number) =>
  n >= 1_000_000 ? `${n / 1_000_000}M` : `${Math.round(n / 1000)}k`;

export function classDetails(c: PlayerClass): ClassDetailLine[] {
  const m = CLASS_MODIFIERS[c];
  const out: ClassDetailLine[] = [];
  if (c === "commander") {
    out.push({
      kind: "info",
      name: "Balanced",
      text: "No bonuses and no weaknesses. Ranked games and AI players always use Commander.",
    });
    return out;
  }
  if (m.gold > 1) {
    out.push({
      kind: "plus",
      name: "Gold",
      text: `+${pct(m.gold - 1)} gold from income, trade ships and trains (${num(BASE_GOLD_PER_TICK * m.gold)} gold per tick instead of ${num(BASE_GOLD_PER_TICK)}).`,
    });
  }
  if (m.marketGoldPerCityLevel > 0) {
    out.push({
      kind: "plus",
      name: "Markets",
      text: `Passive bonus, nothing to build: every finished City adds +${m.marketGoldPerCityLevel} gold per tick for each City level.`,
    });
  }
  if (m.domesticTrade) {
    out.push({
      kind: "plus",
      name: "Home trade",
      text: "Trade ships also sail and pay between your own Ports.",
    });
  }
  if (m.attackLoss < 1) {
    out.push({
      kind: "plus",
      name: "Veterans",
      text: `Attacks and expansion lose ${pct(1 - m.attackLoss)} fewer troops.`,
    });
  }
  if (m.attackSpeed > 1) {
    out.push({
      kind: "plus",
      name: "Blitz",
      text: `Attacks and expansion move ${pct(m.attackSpeed - 1)} faster.`,
    });
  }
  if (m.barracksRegenPerPost > 0) {
    const five = Math.min(m.barracksRegenCap, 5 * m.barracksRegenPerPost);
    const atCap = Math.ceil(m.barracksRegenCap / m.barracksRegenPerPost);
    out.push({
      kind: "plus",
      name: "Barracks",
      text: `Passive bonus, nothing to build: each finished Defense Post adds +${pct(m.barracksRegenPerPost)} troop growth (+${pct(five)} with 5 posts), up to +${pct(m.barracksRegenCap)} at ${atCap} posts.`,
    });
  }
  if (m.trophyGold > 1 || m.trophyTroopShare > 0) {
    out.push({
      kind: "plus",
      name: "Trophy Hall",
      text: `Passive bonus, nothing to build: ${m.trophyGold}x conquest gold when you eliminate anyone, and eliminating a player or nation adds troops worth ${pct(m.trophyTroopShare)} of your max army (if you have room).`,
    });
  }
  if (m.boatMax > BASE_BOATS) {
    out.push({
      kind: "plus",
      name: "Fleet",
      text: `${m.boatMax} transport boats at once instead of ${BASE_BOATS}.`,
    });
  }
  if (m.boatStepsPer2Ticks > 2) {
    out.push({
      kind: "plus",
      name: "Fast boats",
      text: `Transport boats move ${m.boatStepsPer2Ticks} tiles every 2 ticks instead of 2 (up to ${pct(m.boatStepsPer2Ticks / 2 - 1)} faster).`,
    });
  }
  if (m.warshipCost < 1 || m.warshipHealth > 1) {
    out.push({
      kind: "plus",
      name: "Warships",
      text: `Warships cost ${pct(1 - m.warshipCost)} less (first one ${k(WARSHIP_FIRST_COST * m.warshipCost)} instead of ${k(WARSHIP_FIRST_COST)}) and have ${m.warshipHealth}x health (${num(WARSHIP_HEALTH * m.warshipHealth)} instead of ${num(WARSHIP_HEALTH)}).`,
    });
  }
  if (m.airlift) {
    out.push({
      kind: "plus",
      name: "Airlift",
      text: `Fly up to ${pct(AIRLIFT.maxTroopShare)} of your troops to any land on the map. Costs ${k(AIRLIFT.goldCost)} gold, ${AIRLIFT.flightTicks / 10} s flight, ${AIRLIFT.cooldownTicks / 10} s cooldown.`,
    });
  }
  if (m.samCost < 1 || m.samReload < 1) {
    out.push({
      kind: "plus",
      name: "Aegis SAMs",
      text: `SAM Launchers cost ${pct(1 - m.samCost)} less (first one ${k(SAM_FIRST_COST * m.samCost)} instead of ${k(SAM_FIRST_COST)}) and reload in ${Math.floor(SAM_RELOAD_TICKS * m.samReload)} ticks instead of ${SAM_RELOAD_TICKS}. Build time is unchanged.`,
    });
  }
  if (m.stealthNukes) {
    out.push({
      kind: "plus",
      name: "Stealth Missiles",
      text: "Your Atom Bombs give the target no inbound warning. Hydrogen Bombs and MIRVs still warn.",
    });
  }
  // Weaknesses.
  if (m.gold < 1) {
    out.push({
      kind: "minus",
      name: "Gold",
      text: `${pct(1 - m.gold)} less gold from income, trade ships and trains.`,
    });
  }
  if (m.troopCap < 1) {
    out.push({
      kind: "minus",
      name: "Army",
      text: `${pct(1 - m.troopCap)} smaller max army.`,
    });
  }
  if (m.landAttackLoss > 1 || m.landAttackSpeed < 1) {
    out.push({
      kind: "minus",
      name: "Land attacks",
      text: `Attacks on players, nations and tribes lose ${pct(m.landAttackLoss - 1)} more troops and move ${pct(1 - m.landAttackSpeed)} slower, unless they start from a boat landing or an airlift.`,
    });
  }
  return out;
}

/** Plain text for a tooltip (title attribute). */
export function classDetailsText(c: PlayerClass): string {
  return classDetails(c)
    .map((l) => `${l.kind === "minus" ? "-" : "+"} ${l.name}: ${l.text}`)
    .join("\n");
}
