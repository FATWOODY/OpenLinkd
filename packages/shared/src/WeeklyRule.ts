// OPENLINKD weekly rule rotation. One rule per week, applied to every
// scheduled public FFA lobby (not Ranked, not team, not special). Weeks start
// Monday 00:00 America/Chicago. The rule only sets existing GameConfig fields
// (see MapPlaylist.applyWeeklyRule), so it is part of the recorded game config
// and replays and the server's result verification see the same game.
// Shared by the game server (which applies it) and the client (main-menu
// banner and countdown), so both always agree on this week's rule.

export const WEEKLY_RULE_TIME_ZONE = "America/Chicago";

export const WEEKLY_RULES = [
  "gold_rush",
  "no_nukes",
  "rich_start",
  "random_spawn",
  "no_alliances",
  "peace_time",
] as const;
export type WeeklyRuleId = (typeof WEEKLY_RULES)[number];

export interface WeeklyRuleInfo {
  id: WeeklyRuleId;
  /** Short title for the banner. */
  title: string;
  /** One line on what changes. */
  description: string;
}

export const WEEKLY_RULE_INFO: Readonly<Record<WeeklyRuleId, WeeklyRuleInfo>> =
  {
    gold_rush: {
      id: "gold_rush",
      title: "Gold Rush",
      description: "Double gold for everyone (2x gold multiplier).",
    },
    no_nukes: {
      id: "no_nukes",
      title: "No Nukes",
      description:
        "Missile Silos, SAM Launchers, Atom Bombs, Hydrogen Bombs and MIRVs are disabled.",
    },
    rich_start: {
      id: "rich_start",
      title: "Rich Start",
      description: "Everyone starts with 5M gold.",
    },
    random_spawn: {
      id: "random_spawn",
      title: "Random Spawn",
      description: "Spawn points are picked at random.",
    },
    no_alliances: {
      id: "no_alliances",
      title: "Lone Wolves",
      description: "Alliances are disabled.",
    },
    peace_time: {
      id: "peace_time",
      title: "Peace Time",
      description: "No attacks between players for the first 4 minutes.",
    },
  };

// The first rotation week: Monday 2026-11-30 (Chicago), week index 0.
const EPOCH_Y = 2026;
const EPOCH_M = 11;
const EPOCH_D = 30;
const DAY_MS = 86_400_000;

let fmt: Intl.DateTimeFormat | null = null;
function parts(ms: number): {
  y: number;
  m: number;
  d: number;
  hh: number;
  mm: number;
  ss: number;
} {
  fmt ??= new Intl.DateTimeFormat("en-US", {
    timeZone: WEEKLY_RULE_TIME_ZONE,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const o: Record<string, number> = {};
  for (const p of fmt.formatToParts(new Date(ms))) {
    if (p.type !== "literal") o[p.type] = Number(p.value);
  }
  return {
    y: o.year,
    m: o.month,
    d: o.day,
    hh: o.hour % 24,
    mm: o.minute,
    ss: o.second,
  };
}

/** Offset of Chicago wall time from UTC at `ms` (wall - utc), in ms. */
function offsetAt(ms: number): number {
  const p = parts(ms);
  const wall = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, p.ss);
  return wall - Math.floor(ms / 1000) * 1000;
}

/** UTC ms of a Chicago wall-clock midnight (y, m, d). */
function chicagoMidnightUtc(y: number, m: number, d: number): number {
  const wall = Date.UTC(y, m - 1, d);
  let utc = wall - offsetAt(wall);
  utc = wall - offsetAt(utc);
  return utc;
}

export interface WeeklyRuleWindow {
  rule: WeeklyRuleInfo;
  /** Week number since the first rotation week (0-based). */
  week: number;
  /** UTC ms the week started (Monday 00:00 Chicago). */
  startsAt: number;
  /** UTC ms the next week starts. */
  endsAt: number;
}

/** This week's rule at `nowMs`. */
export function weeklyRuleAt(nowMs: number = Date.now()): WeeklyRuleWindow {
  const p = parts(nowMs);
  // Days since the epoch Monday, by Chicago calendar date.
  const days = Math.round(
    (Date.UTC(p.y, p.m - 1, p.d) - Date.UTC(EPOCH_Y, EPOCH_M - 1, EPOCH_D)) /
      DAY_MS,
  );
  const week = Math.floor(days / 7);
  const startDay = new Date(
    Date.UTC(EPOCH_Y, EPOCH_M - 1, EPOCH_D) + week * 7 * DAY_MS,
  );
  const endDay = new Date(startDay.getTime() + 7 * DAY_MS);
  const idx =
    ((week % WEEKLY_RULES.length) + WEEKLY_RULES.length) % WEEKLY_RULES.length;
  return {
    rule: WEEKLY_RULE_INFO[WEEKLY_RULES[idx]],
    week,
    startsAt: chicagoMidnightUtc(
      startDay.getUTCFullYear(),
      startDay.getUTCMonth() + 1,
      startDay.getUTCDate(),
    ),
    endsAt: chicagoMidnightUtc(
      endDay.getUTCFullYear(),
      endDay.getUTCMonth() + 1,
      endDay.getUTCDate(),
    ),
  };
}
