// OPENLINKD classes: the player's saved pick. Every class is free for everyone.
// Small on purpose: the homepage and the join path import it.
import {
  DEFAULT_PLAYER_CLASS,
  isPlayerClass,
  type PlayerClass,
} from "@openfront/engine-api/game/PlayerClasses";

const KEY = "openlinkd.playerClass";
export const PLAYER_CLASS_CHANGED = "openlinkd-player-class-changed";

/** The last pick. */
export function savedPlayerClass(): PlayerClass {
  try {
    const v = localStorage.getItem(KEY);
    return isPlayerClass(v) ? v : DEFAULT_PLAYER_CLASS;
  } catch {
    return DEFAULT_PLAYER_CLASS;
  }
}

export function savePlayerClass(c: PlayerClass): void {
  try {
    localStorage.setItem(KEY, c);
  } catch {
    // Private mode: the pick lasts for this page only.
  }
  window.dispatchEvent(new CustomEvent(PLAYER_CLASS_CHANGED, { detail: c }));
}

/** The class to join with: the saved pick (all classes are free). */
export async function joinPlayerClass(): Promise<PlayerClass> {
  return savedPlayerClass();
}
