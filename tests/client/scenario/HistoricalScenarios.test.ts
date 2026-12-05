// OPENLINKD phase 4: historical scenarios on stock maps.
import { Difficulty } from "@openfront/engine-api/game/GameTypes";
import { GAME_ID_REGEX } from "@openfront/engine-api/Schemas";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  growTerritory,
  cityNames,
  HISTORICAL_SCENARIOS,
  nationId,
  populateScenario,
  scenarioById,
  TEAM_SCENARIOS,
  teamCommands,
} from "../../../src/client/scenario/HistoricalScenarios";
import { newScenarioDocument } from "../../../src/client/scenario/ScenarioDocument";

const resources = path.join(__dirname, "../../../resources");

describe("historical scenarios", () => {
  it("name real stock countries and flags, with valid unique ids", () => {
    for (const s of [...HISTORICAL_SCENARIOS, ...TEAM_SCENARIOS]) {
      expect(GAME_ID_REGEX.test(s.id)).toBe(true);
      const dir = String(s.map)
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
      const manifest = JSON.parse(
        fs.readFileSync(
          path.join(resources, "maps", dir, "manifest.json"),
          "utf8",
        ),
      ) as { nations: { name: string }[] };
      const countries = new Set(manifest.nations.map((c) => c.name));
      const ids = new Set<string>();
      const held = new Set<string>();
      for (const h of s.nations) {
        const id = nationId(s, h.key);
        expect(GAME_ID_REGEX.test(id)).toBe(true);
        expect(ids.has(id)).toBe(false);
        ids.add(id);
        if (h.flag !== null) {
          expect(
            fs.existsSync(path.join(resources, "flags", `${h.flag}.svg`)),
            `${s.year} ${h.name} flag ${h.flag}`,
          ).toBe(true);
        }
        for (const c of h.holds) {
          expect(countries.has(c), `${s.year} ${h.name}: ${c}`).toBe(true);
          expect(held.has(c), `${s.year} ${c} held twice`).toBe(false);
          held.add(c);
        }
      }
      expect(s.nations.filter((h) => h.playable).length).toBeGreaterThan(3);
      const cities = new Set(cityNames());
      for (const [key, list] of Object.entries(s.at)) {
        expect(
          s.nations.some((h) => h.key === key),
          key,
        ).toBe(true);
        for (const c of list)
          expect(cities.has(c), `${s.year} ${c}`).toBe(true);
      }
    }
  });

  it("team wars put every nation on a side, with players on both", () => {
    const ids = new Set<string>();
    for (const s of TEAM_SCENARIOS) {
      expect(ids.has(s.id)).toBe(false);
      ids.add(s.id);
      expect(scenarioById(s.id)).toBe(s);
      expect(s.sides?.length).toBe(2);
      for (const h of s.nations) {
        expect(h.side === 0 || h.side === 1, `${s.id} ${h.key}`).toBe(true);
      }
      for (const side of [0, 1]) {
        expect(
          s.nations.filter((h) => h.side === side && h.playable).length,
          `${s.id} side ${side}`,
        ).toBeGreaterThan(1);
      }
      expect(s.nations.filter((h) => h.playable).length).toBeLessThan(33);
      for (const key of Object.keys(s.tiles ?? {})) {
        expect(key === "free" || s.nations.some((h) => h.key === key)).toBe(
          true,
        );
      }
      const cmds = teamCommands(s);
      expect(cmds).toHaveLength(s.nations.length);
      expect(cmds[0]).toEqual({
        type: "set_nation",
        id: nationId(s, s.nations[0].key),
        team: s.nations[0].side,
      });
    }
    expect(teamCommands(HISTORICAL_SCENARIOS[0])).toEqual([]);
  });

  it("grows land over land only, nearest anchor first, seas separating", () => {
    // 12x4: land columns 0-4 and 7-11, water at 5-6.
    const W = 12;
    const H = 4;
    const terrain = new Uint8Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) if (x < 5 || x > 6) terrain[y * W + x] = 0x81;
    const own = growTerritory(terrain, W, H, [
      { x: 0, y: 0, owner: 1 },
      { x: 4, y: 3, owner: 2 },
      { x: 11, y: 0, owner: 0 },
    ]);
    expect(own[0]).toBe(1);
    expect(own[3 * W + 4]).toBe(2);
    expect(own[5]).toBe(0); // water
    // The east island is reachable only from the nobody anchor.
    for (let y = 0; y < H; y++)
      for (let x = 7; x < W; x++) expect(own[y * W + x]).toBe(0);
    const reach = growTerritory(terrain, W, H, [{ x: 0, y: 0, owner: 1 }], 2);
    expect(reach[2]).toBe(1);
    expect(reach[3]).toBe(0);
  });

  it("fills a document with the year's nations and their land", () => {
    const s = HISTORICAL_SCENARIOS.find((x) => x.year === 1914)!;
    const doc = newScenarioDocument("t", 100, 100);
    doc.terrain.fill(0x81);
    populateScenario(
      doc,
      s,
      [
        { name: "Germany", coordinates: [20, 50] },
        { name: "France", coordinates: [80, 50] },
        { name: "Nowhere", coordinates: [50, 5] },
      ],
      Difficulty.Hard,
    );
    expect(doc.nations.length).toBe(s.nations.length);
    expect(doc.config.difficulty).toBe(Difficulty.Hard);
    const ger = s.nations.findIndex((h) => h.key === "ger") + 1;
    const fra = s.nations.findIndex((h) => h.key === "fra") + 1;
    expect(doc.owners[50 * 100 + 20]).toBe(ger);
    expect(doc.owners[50 * 100 + 80]).toBe(fra);
    expect(doc.owners[5 * 100 + 50]).toBe(0);
  });
});
