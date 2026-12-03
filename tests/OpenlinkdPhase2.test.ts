import { PublicPlayerGameSchema } from "@openfront/shared/ApiSchemas";
import { describe, expect, it } from "vitest";
import { olClassName, olPlacement } from "../src/client/OlFormat";

describe("OPENLINKD match history fields", () => {
  it("formats places and class names", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101].map(olPlacement)).toEqual([
      "1st",
      "2nd",
      "3rd",
      "4th",
      "11th",
      "12th",
      "13th",
      "21st",
      "22nd",
      "23rd",
      "101st",
    ]);
    expect(olClassName("tycoon")).toBe("Tycoon");
  });
  it("keeps class, place, XP and Caps from the API, and tolerates their absence", () => {
    const base = {
      gameId: "g1",
      start: "2026-12-03T18:00:00.000Z",
      durationSeconds: 900,
      map: "Europe",
      mode: "Free For All",
      type: "Public",
      playerTeams: null,
      rankedType: "unranked",
      result: "victory",
      totalPlayers: 12,
      username: "A",
      clanTag: null,
    };
    const g = PublicPlayerGameSchema.parse({
      ...base,
      playerClass: "warlord",
      placement: 1,
      xp: 120,
      caps: 60,
    });
    expect([g.playerClass, g.placement, g.xp, g.caps]).toEqual([
      "warlord",
      1,
      120,
      60,
    ]);
    const old = PublicPlayerGameSchema.parse(base);
    expect(old.playerClass).toBeUndefined();
    expect(
      PublicPlayerGameSchema.parse({ ...base, placement: "x" }).placement,
    ).toBeUndefined();
  });
});
