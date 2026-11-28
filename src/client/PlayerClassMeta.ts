// OPENLINKD classes: colours, icons and perk lines for the UI. The rules
// themselves live in packages/engine-api/src/game/PlayerClasses.ts.
import {
  PLAYER_CLASSES,
  type PlayerClass,
} from "@openfront/engine-api/game/PlayerClasses";

/** Shop price of Admiral and Aviator (truth: cosmetics.json `classes`). */
export const CLASS_PRICE = { hard: 400, soft: 18000 } as const;

export interface ClassIcon {
  /** SVG path data on a 24x24 grid. */
  d: string;
  /** Stroke-drawn (true) or filled (false). */
  stroke: boolean;
}

export interface ClassMeta {
  color: string;
  icon: ClassIcon;
  /** Translation keys under player_classes for strengths and weaknesses. */
  pros: string[];
  cons: string[];
}

export const CLASS_META: Record<PlayerClass, ClassMeta> = {
  commander: {
    color: "#2dd4bf",
    icon: {
      d: "M12 2.5l2.8 6 6.6.7-5 4.5 1.4 6.6L12 17l-5.8 3.3 1.4-6.6-5-4.5 6.6-.7z",
      stroke: false,
    },
    pros: ["commander_p1", "commander_p2"],
    cons: [],
  },
  tycoon: {
    color: "#f5b82e",
    icon: {
      d: "M12 3c-4.4 0-8 1.3-8 3s3.6 3 8 3 8-1.3 8-3-3.6-3-8-3zM4 9v3c0 1.7 3.6 3 8 3s8-1.3 8-3V9c0 1.7-3.6 3-8 3S4 10.7 4 9zm0 6v3c0 1.7 3.6 3 8 3s8-1.3 8-3v-3c0 1.7-3.6 3-8 3s-8-1.3-8-3z",
      stroke: false,
    },
    pros: ["tycoon_p1", "tycoon_p2", "tycoon_p3"],
    cons: ["tycoon_m1"],
  },
  warlord: {
    color: "#ef4444",
    icon: {
      d: "M12 1.5l2.2 2.6V14h-4.4V4.1zM6 14.2h12v2.3H6zM10.9 16.5h2.2v3.6h-2.2zM9.6 20.1h4.8v2.4H9.6z",
      stroke: false,
    },
    pros: ["warlord_p1", "warlord_p2", "warlord_p3"],
    cons: ["warlord_m1"],
  },
  admiral: {
    color: "#3b82f6",
    icon: {
      d: "M12 3a2 2 0 1 1 0 4 2 2 0 1 1 0-4zM12 7v14M8 10.5h8M4.5 13.5c0 4.2 3.4 7.5 7.5 7.5s7.5-3.3 7.5-7.5M4.5 13.5l-1.5 2M4.5 13.5l2 1.2M19.5 13.5l1.5 2M19.5 13.5l-2 1.2",
      stroke: true,
    },
    pros: ["admiral_p1", "admiral_p2"],
    cons: ["admiral_m1"],
  },
  aviator: {
    color: "#a78bfa",
    icon: {
      d: "M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z",
      stroke: false,
    },
    pros: ["aviator_p1", "aviator_p2"],
    cons: ["aviator_m1"],
  },
};

/** Name-label atlas icon: 0 none (Commander), 1 tycoon .. 4 aviator. */
export function classIconIndex(c: PlayerClass): number {
  return c === "commander" ? 0 : PLAYER_CLASSES.indexOf(c);
}

/** Inline SVG markup for a class icon (safe: only our constant paths). */
export function classIconSvg(c: PlayerClass, size = 24, color?: string): string {
  const m = CLASS_META[c];
  const col = color ?? m.color;
  const paint = m.icon.stroke
    ? `fill="none" stroke="${col}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"`
    : `fill="${col}"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="${m.icon.d}" ${paint}/></svg>`;
}
