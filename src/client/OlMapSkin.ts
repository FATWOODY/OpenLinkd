// OPENLINKD map skins: a terrain and ocean color palette the player owns.
// Client-side and owner-only: the game server validates ownership with the
// rest of the player's cosmetics (Privilege.ts isEffectAllowed, flare
// "effect:<name>"), and only the local player's own validated selection is
// read here, so nobody else's map changes. Terrain data is untouched.
import {
  type Cosmetics,
  findEffectForSlot,
  isMapSkinEffect,
  type MapSkinAttributes,
} from "@openfront/shared/CosmeticSchemas";
import type { PlayerCosmetics } from "@openfront/shared/WireSchemas";
import type { RenderSettings } from "./render/gl/RenderSettings";

export const MAP_SKIN_SLOT = "mapSkin";

/** The map skin attributes for these (server-validated) cosmetics, or null. */
export function mapSkinFor(
  catalog: Cosmetics | null | undefined,
  cosmetics: PlayerCosmetics | undefined,
): MapSkinAttributes | null {
  const name = cosmetics?.effects?.[MAP_SKIN_SLOT]?.name;
  if (!name || !catalog) return null;
  const effect = findEffectForSlot(catalog, MAP_SKIN_SLOT, name);
  return effect && isMapSkinEffect(effect) ? effect.attributes : null;
}

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Overwrite the terrain colors in place. Invalid colors are skipped. */
export function applyMapSkin(
  settings: RenderSettings,
  skin: MapSkinAttributes | null,
): void {
  if (skin === null) return;
  const t = settings.terrain;
  const set = (key: keyof typeof t, v: string | undefined) => {
    if (v !== undefined && HEX.test(v)) t[key] = v;
  };
  set("oceanColor", skin.oceanColor);
  set("sandColor", skin.sandColor);
  set("plainsColor", skin.plainsColor);
  set("highlandColor", skin.highlandColor);
  set("mountainColor", skin.mountainColor);
  set("backgroundColor", skin.backgroundColor);
}
