// OPENLINKD classes: the bar scales BarPass draws with, kept in step with the
// engine (UnitImpl.maxHealth for Admiral warships, Config.samCooldownFor for
// Aviator SAMs). Pure so a test can hold them to the engine numbers.
import {
  classModifiers,
  type PlayerClass,
} from "@openfront/engine-api/game/PlayerClasses";

/** Base warship health before veterancy, for this owner's class. */
export function classWarshipBaseHealth(
  base: number,
  cls: PlayerClass | undefined,
): number {
  return base * classModifiers(cls).warshipHealth;
}

/** SAM reload ticks for this owner's class. */
export function classSamCooldown(
  base: number,
  cls: PlayerClass | undefined,
): number {
  return Math.floor(base * classModifiers(cls).samReload);
}
