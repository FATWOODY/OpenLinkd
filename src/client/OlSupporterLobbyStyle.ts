// OPENLINKD Supporter lobby perks (cosmetic only): display helpers for the
// lobby name color, the Supporter badge, and the browser's Supporter filter.
import {
  SUPPORTER_LOBBY_COLORS,
  type SupporterLobbyColor,
} from "@openfront/shared/WireSchemas";

export { SUPPORTER_LOBBY_COLORS };

// Literal class names so Tailwind keeps them.
const TEXT: Record<SupporterLobbyColor, string> = {
  gold: "text-amber-300",
  rose: "text-rose-300",
  sky: "text-sky-300",
  emerald: "text-emerald-300",
  violet: "text-violet-300",
  orange: "text-orange-300",
};
const SWATCH: Record<SupporterLobbyColor, string> = {
  gold: "bg-amber-300",
  rose: "bg-rose-300",
  sky: "bg-sky-300",
  emerald: "bg-emerald-300",
  violet: "bg-violet-300",
  orange: "bg-orange-300",
};

export function supporterTextClass(
  color: SupporterLobbyColor | undefined,
): string | null {
  return color === undefined ? null : (TEXT[color] ?? null);
}

export function supporterSwatchClass(color: SupporterLobbyColor): string {
  return SWATCH[color];
}

export const SUPPORTER_PILL =
  "px-1.5 py-0.5 bg-amber-400 text-black text-[10px] rounded font-bold uppercase tracking-wider shrink-0";

/** Lobbies to show with the "Supporter lobbies" filter on or off. */
export function filterSupporterLobbies<T extends { supporterColor?: string }>(
  lobbies: readonly T[],
  supporterOnly: boolean,
): T[] {
  return supporterOnly
    ? lobbies.filter((l) => l.supporterColor !== undefined)
    : [...lobbies];
}
