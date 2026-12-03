import { GameMode, UnitType } from "@openfront/engine-api/game/GameTypes";
import { GameConfigSchema } from "@openfront/engine-api/Schemas";
import { WEEKLY_RULES, weeklyRuleAt } from "@openfront/shared/WeeklyRule";
import { describe, expect, it, vi } from "vitest";
import { MapPlaylist } from "../src/server/MapPlaylist";

vi.mock("../src/server/MapLandTiles", () => ({
  getMapLandTiles: async () => 1_000_000,
}));

const iso = (ms: number) => new Date(ms).toISOString();

describe("OPENLINKD weekly rule schedule", () => {
  it("weeks start Monday 00:00 Chicago, across DST", () => {
    const w = weeklyRuleAt(Date.parse("2026-12-03T05:30:00Z")); // Wed 23:30 CT
    expect(w.week).toBe(0);
    expect(w.rule.id).toBe("gold_rush");
    expect(iso(w.startsAt)).toBe("2026-11-30T06:00:00.000Z");
    expect(iso(w.endsAt)).toBe("2026-12-07T06:00:00.000Z");
    expect(weeklyRuleAt(Date.parse("2026-12-07T05:59:59Z")).week).toBe(0);
    expect(weeklyRuleAt(Date.parse("2026-12-07T06:00:00Z")).week).toBe(1);
    // DST starts 2027-03-14: Monday 2027-03-15 00:00 CDT is 05:00Z.
    expect(weeklyRuleAt(Date.parse("2027-03-15T04:59:59Z")).week).toBe(14);
    expect(weeklyRuleAt(Date.parse("2027-03-15T05:00:00Z")).week).toBe(15);
    // DST ends 2027-11-07: Monday 2027-11-08 00:00 CST is 06:00Z.
    expect(iso(weeklyRuleAt(Date.parse("2027-11-03T12:00:00Z")).endsAt)).toBe(
      "2027-11-08T06:00:00.000Z",
    );
  });

  it("rotates through every rule in order", () => {
    const seen = [];
    for (let i = 0; i < WEEKLY_RULES.length; i++) {
      seen.push(
        weeklyRuleAt(Date.parse("2026-12-01T12:00:00Z") + i * 7 * 86_400_000)
          .rule.id,
      );
    }
    expect(seen).toEqual([...WEEKLY_RULES]);
  });
});

describe("OPENLINKD weekly rule in public FFA lobbies", () => {
  const at = (week: number) =>
    Date.parse("2026-12-01T12:00:00Z") + week * 7 * 86_400_000;

  it("each rule sets the game config and the lobby badge, and stays schema valid", async () => {
    const expectations: Record<string, (c: any) => void> = {
      gold_rush: (c) => {
        expect(c.goldMultiplier).toBe(2);
        expect(c.publicGameModifiers.goldMultiplier).toBe(2);
      },
      no_nukes: (c) => {
        for (const u of [
          UnitType.MissileSilo,
          UnitType.AtomBomb,
          UnitType.HydrogenBomb,
          UnitType.MIRV,
          UnitType.SAMLauncher,
        ]) {
          expect(c.disabledUnits).toContain(u);
        }
        expect(c.publicGameModifiers.isNukesDisabled).toBe(true);
      },
      rich_start: (c) => {
        expect(c.startingGold).toBe(5_000_000);
        expect(c.publicGameModifiers.startingGold).toBe(5_000_000);
        expect(c.spawnImmunityDuration).toBeGreaterThan(50);
      },
      random_spawn: (c) => {
        expect(c.randomSpawn).toBe(true);
        expect(c.publicGameModifiers.isRandomSpawn).toBe(true);
      },
      no_alliances: (c) => {
        expect(c.disableAlliances).toBe(true);
        expect(c.publicGameModifiers.isAlliancesDisabled).toBe(true);
      },
      peace_time: (c) => {
        expect(c.spawnImmunityDuration).toBe(2400);
        expect(c.publicGameModifiers.isPeaceTime).toBe(true);
      },
    };
    for (let week = 0; week < WEEKLY_RULES.length; week++) {
      const p = new MapPlaylist();
      p.now = () => at(week);
      const config = await p.gameConfig("ffa");
      expect(config.gameMode).toBe(GameMode.FFA);
      expect(config.rankedType).toBeUndefined();
      expectations[WEEKLY_RULES[week]](config);
      expect(GameConfigSchema.safeParse(config).success).toBe(true);
    }
  });

  it("ranked and team lobbies are left alone", async () => {
    const p = new MapPlaylist();
    p.now = () => at(0); // gold rush
    const ranked = await p.gameConfig("ranked");
    expect(ranked.goldMultiplier ?? undefined).toBeUndefined();
    const team = await p.gameConfig("team");
    expect(team.goldMultiplier ?? undefined).toBeUndefined();
  });
});
