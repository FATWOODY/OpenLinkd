// OPENLINKD classes: one pick per human player per match, part of the
// player's join data (PlayerSchema.playerClass) so every client's
// deterministic simulation applies the same numbers. Nations, tribes and bots
// always play as Commander. All numbers here are the single source of truth:
// the engine reads them, and the class picker shows them.
import { z } from "zod";

export const PLAYER_CLASSES = [
  "commander",
  "tycoon",
  "warlord",
  "admiral",
  "aviator",
] as const;
export type PlayerClass = (typeof PLAYER_CLASSES)[number];
export const PlayerClassSchema = z.enum(PLAYER_CLASSES);
export const DEFAULT_PLAYER_CLASS: PlayerClass = "commander";

export function isPlayerClass(v: unknown): v is PlayerClass {
  return (
    typeof v === "string" && (PLAYER_CLASSES as readonly string[]).includes(v)
  );
}

/** Free for every signed-in account (Commander is free for guests too). */
export const ACCOUNT_FREE_CLASSES: readonly PlayerClass[] = [
  "commander",
  "tycoon",
  "warlord",
];
/** Unlocked in the shop (flare `class:<name>`). */
export const SHOP_CLASSES: readonly PlayerClass[] = ["admiral", "aviator"];

/**
 * The class everyone may play for free today, by UTC calendar day. Rotates
 * through every class but Commander. Same answer on client and server.
 */
const DAILY_ROTATION: readonly PlayerClass[] = [
  "warlord",
  "admiral",
  "tycoon",
  "aviator",
];
// Day 20,785 (2026-11-28 UTC) is Warlord, matching the launch mockup.
const ROTATION_EPOCH_DAY = 20785;
export function dailyFreeClass(epochMs: number): PlayerClass {
  const day = Math.floor(epochMs / 86_400_000) - ROTATION_EPOCH_DAY;
  const n = DAILY_ROTATION.length;
  return DAILY_ROTATION[((day % n) + n) % n];
}

export function classFlare(c: PlayerClass): string {
  return `class:${c}`;
}

/**
 * Classes this player may pick right now.
 * @param flares account flares from /users/@me (undefined for guests)
 * @param registered true for a signed-in account
 */
export function ownedClasses(
  flares: readonly string[] | undefined,
  registered: boolean,
  epochMs: number,
): Set<PlayerClass> {
  const out = new Set<PlayerClass>(["commander", dailyFreeClass(epochMs)]);
  if (registered) {
    for (const c of ACCOUNT_FREE_CLASSES) out.add(c);
    const all = flares?.includes("class:*") ?? false;
    for (const c of SHOP_CLASSES) {
      if (all || (flares?.includes(classFlare(c)) ?? false)) out.add(c);
    }
  }
  return out;
}

/** The class a join may use: the request if owned, else Commander. */
export function resolveJoinClass(
  requested: unknown,
  flares: readonly string[] | undefined,
  registered: boolean,
  epochMs: number,
): PlayerClass {
  if (!isPlayerClass(requested)) return DEFAULT_PLAYER_CLASS;
  return ownedClasses(flares, registered, epochMs).has(requested)
    ? requested
    : DEFAULT_PLAYER_CLASS;
}

export interface ClassModifiers {
  /** Multiplies passive gold, trade ship gold and train gold. */
  gold: number;
  /** Multiplies the max troop count (army size). */
  troopCap: number;
  /** Multiplies troops lost per tile on land attacks and expansion. */
  attackLoss: number;
  /** Divides the time a land attack spends per tile (1.1 = 10% faster). */
  attackSpeed: number;
  /** Admiral: extra troop loss and slowness on land attacks vs players that did not start from a landing. */
  landAttackLoss: number;
  landAttackSpeed: number;
  /** Tycoon Markets: extra gold per tick for each City level. */
  marketGoldPerCityLevel: number;
  /** Tycoon: trade ships also sail between your own ports. */
  domesticTrade: boolean;
  /** Warlord Barracks: troop growth bonus per Defense Post, and its cap. */
  barracksRegenPerPost: number;
  barracksRegenCap: number;
  /** Warlord Trophy Hall: conquest gold multiplier and troop bounty (share of your max troops). */
  trophyGold: number;
  trophyTroopShare: number;
  /** Admiral: transport ship cap and moves per 2 ticks (2 = normal, 3 = 50% faster). */
  boatMax: number;
  boatStepsPer2Ticks: number;
  /** Admiral: warship cost and health multipliers. */
  warshipCost: number;
  warshipHealth: number;
  /** Aviator: airlift is available. */
  airlift: boolean;
  /** Aviator Aegis: SAM cost and reload multipliers. */
  samCost: number;
  samReload: number;
  /** Aviator Stealth Missile: Atom Bombs are hidden from the target until impact. */
  stealthNukes: boolean;
}

const BASE: ClassModifiers = {
  gold: 1,
  troopCap: 1,
  attackLoss: 1,
  attackSpeed: 1,
  landAttackLoss: 1,
  landAttackSpeed: 1,
  marketGoldPerCityLevel: 0,
  domesticTrade: false,
  barracksRegenPerPost: 0,
  barracksRegenCap: 0,
  trophyGold: 1,
  trophyTroopShare: 0,
  boatMax: 3,
  boatStepsPer2Ticks: 2,
  warshipCost: 1,
  warshipHealth: 1,
  airlift: false,
  samCost: 1,
  samReload: 1,
  stealthNukes: false,
};

export const CLASS_MODIFIERS: Readonly<Record<PlayerClass, ClassModifiers>> =
  {
    commander: BASE,
    tycoon: {
      ...BASE,
      gold: 1.25,
      troopCap: 0.9,
      marketGoldPerCityLevel: 3,
      domesticTrade: true,
    },
    warlord: {
      ...BASE,
      gold: 0.75,
      attackLoss: 0.9,
      attackSpeed: 1.1,
      barracksRegenPerPost: 0.03,
      barracksRegenCap: 0.3,
      trophyGold: 1.5,
      trophyTroopShare: 0.1,
    },
    admiral: {
      ...BASE,
      landAttackLoss: 1.05,
      landAttackSpeed: 0.95,
      boatMax: 6,
      boatStepsPer2Ticks: 3,
      warshipCost: 0.5,
      warshipHealth: 1.5,
    },
    aviator: {
      ...BASE,
      troopCap: 0.95,
      airlift: true,
      samCost: 0.5,
      samReload: 0.5,
      stealthNukes: true,
    },
  };

export function classModifiers(c: PlayerClass | undefined | null) {
  return CLASS_MODIFIERS[c ?? DEFAULT_PLAYER_CLASS] ?? BASE;
}

/** Aviator airlift tuning. */
export const AIRLIFT = {
  /** Ticks between airlifts (10 ticks = 1 s). */
  cooldownTicks: 600,
  /** Gold per airlift. */
  goldCost: 150_000,
  /** Flight time, anywhere on the map (troops are in the air, unseen). */
  flightTicks: 50,
  /** At most this share of your troops per airlift. */
  maxTroopShare: 0.33,
} as const;

/** Anything a class-aware rule can read the class from. */
export interface HasPlayerClass {
  playerClass?(): PlayerClass;
}
export function playerClassOf(p: HasPlayerClass | null | undefined) {
  return p?.playerClass?.() ?? DEFAULT_PLAYER_CLASS;
}
