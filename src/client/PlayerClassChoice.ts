// OPENLINKD classes: the player's saved pick and what they may play today.
// Small on purpose: the homepage and the join path import it.
import {
  DEFAULT_PLAYER_CLASS,
  isPlayerClass,
  ownedClasses,
  type PlayerClass,
} from "@openfront/engine-api/game/PlayerClasses";
import { getUserMe } from "./Api";

const KEY = "openlinkd.playerClass";
export const PLAYER_CLASS_CHANGED = "openlinkd-player-class-changed";

/** The last pick (kept even if it is locked today). */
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

export interface ClassOwnership {
  owned: Set<PlayerClass>;
  registered: boolean;
}

export async function classOwnership(): Promise<ClassOwnership> {
  const me = await getUserMe();
  const registered = me !== false;
  const flares = me === false ? [] : (me.player.flares ?? []);
  return {
    owned: ownedClasses(flares, registered, Date.now()),
    registered,
  };
}

/** The class to join with: the saved pick if it is playable now, else Commander. */
export async function joinPlayerClass(): Promise<PlayerClass> {
  const c = savedPlayerClass();
  if (c === DEFAULT_PLAYER_CLASS) return c;
  try {
    const { owned } = await classOwnership();
    return owned.has(c) ? c : DEFAULT_PLAYER_CLASS;
  } catch {
    return DEFAULT_PLAYER_CLASS;
  }
}
