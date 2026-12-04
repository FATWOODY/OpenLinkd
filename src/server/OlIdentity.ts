// OPENLINKD phase 2: the roster title/border for a joining player, from the
// game server's own /users/@me lookup (player.identity), never from the
// join message. Anything that would not pass ClientInfo's wire schema is
// dropped rather than failing the roster.
import {
  OL_HEX_COLOR,
  OlIdentityWire,
  PlayerCosmetics,
} from "@openfront/shared/WireSchemas";

export function olIdentityForPlayer(player: {
  identity?: {
    title: string | null;
    titleColor: string | null;
    border: string | null;
  } | null;
}): OlIdentityWire | undefined {
  const id = player.identity;
  if (!id) return undefined;
  const out: OlIdentityWire = {};
  const title = typeof id.title === "string" ? id.title.trim() : "";
  if (title && title.length <= 24) {
    out.title = title;
    if (id.titleColor && OL_HEX_COLOR.test(id.titleColor)) {
      out.color = id.titleColor;
    }
  }
  if (id.border && OL_HEX_COLOR.test(id.border)) out.border = id.border;
  return out.title || out.border ? out : undefined;
}

/**
 * OPENLINKD phase 3: the player's cosmetics plus their roster title for the
 * in-game name label. No title (guest, none picked, lookup failed): the
 * cosmetics pass through unchanged.
 */
export function withOlTitle(
  cosmetics: PlayerCosmetics | undefined,
  identity: OlIdentityWire | undefined,
): PlayerCosmetics | undefined {
  if (!identity?.title) return cosmetics;
  return {
    ...cosmetics,
    olTitle: {
      label: identity.title,
      ...(identity.color ? { color: identity.color } : {}),
    },
  };
}
