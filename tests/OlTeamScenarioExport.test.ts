// OPENLINKD team wars: a team scenario exports as a Team game with every
// nation on its side, the same bytes every time (browsers in one lobby
// each build it and compare hashes), and restores with humans on both sides.
import {
  Difficulty,
  GameMapSize,
  GameMode,
  GameType,
} from "@openfront/engine-api/game/GameTypes";
import type { MapFiles } from "@openfront/engine-api/game/MapFiles";
import type { GameStartInfo } from "@openfront/engine-api/Schemas";
import {
  createGameRunner,
  createGameRunnerFromSnapshot,
} from "@openfront/engine/GameRunner";
import { readSnapshotHeader } from "@openfront/engine/snapshot/GameSnapshot";
import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import {
  editorStartInfo,
  stockMapStart,
} from "../src/client/scenario/EditorEngine";
import {
  nationId,
  populateScenario,
  scenarioById,
  teamCommands,
} from "../src/client/scenario/HistoricalScenarios";
import { loadScenarioBundle } from "../src/client/scenario/ScenarioBundle";
import { exportScenario } from "../src/client/scenario/ScenarioExport";

const s = scenarioById("olviet1965")!;
const dir = path.join(__dirname, "../resources/maps/southeastasia");
const rd = (f: string) => new Uint8Array(fs.readFileSync(path.join(dir, f)));
const throwOnError = (gu: unknown) => {
  if (typeof gu === "object" && gu !== null && "errMsg" in gu)
    throw new Error(String(gu.errMsg));
};
const copy = (f: MapFiles): MapFiles => ({
  ...f,
  mapBin: f.mapBin?.slice(),
  map4xBin: f.map4xBin?.slice(),
  map16xBin: f.map16xBin?.slice(),
});

async function build(): Promise<Uint8Array> {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(dir, "manifest.json"), "utf8"),
  );
  const stock: MapFiles = {
    map: s.map,
    mapSize: GameMapSize.Normal,
    manifest,
    mapBin: rd("map.bin"),
    map4xBin: rd("map4x.bin"),
  };
  const { doc, files } = stockMapStart("x", stock);
  populateScenario(doc, s, manifest.nations, Difficulty.Medium);
  const editing = await createGameRunner(
    editorStartInfo(),
    undefined,
    copy(files),
    throwOnError,
    true,
  );
  return exportScenario(
    doc,
    async (c) => editing.applyEditorCommand(c) as MapFiles | undefined,
    {
      scenario: { id: s.id, version: 1 },
      gitCommit: "0".repeat(40),
      config: {
        gameType: GameType.Private,
        gameMode: GameMode.Team,
        playerTeams: 2,
      },
      extraCommands: teamCommands(s),
      startEngine: async (start, f) => {
        const r = await createGameRunner(
          start,
          undefined,
          f,
          throwOnError,
          true,
        );
        return {
          command: async (c) => r.applyEditorCommand(c),
          snapshot: async () => r.snapshot(),
          close: () => {},
        };
      },
      renderThumbnail: async () => rd("thumbnail.webp"),
    },
  );
}

it("exports a Team game, deterministically, with sides and players", async () => {
  const b = await loadScenarioBundle(await build());
  expect((await loadScenarioBundle(await build())).header.hash).toBe(
    b.header.hash,
  );
  const { gameConfig } = readSnapshotHeader(b.snapshot);
  expect(gameConfig.gameMode).toBe(GameMode.Team);
  expect(gameConfig.gameType).toBe(GameType.Private);
  const start: GameStartInfo = {
    gameID: "TESTGAME1",
    lobbyCreatedAt: 0,
    config: gameConfig,
    players: [
      { clientID: "CLIENTAA1", username: "north", clanTag: null },
      { clientID: "CLIENTBB1", username: "south", clanTag: null },
    ],
    scenario: {
      id: s.id,
      version: 1,
      hash: b.header.hash,
      assignments: [
        { clientID: "CLIENTAA1", nationID: nationId(s, "nvn") },
        { clientID: "CLIENTBB1", nationID: nationId(s, "svn") },
      ],
    },
  };
  const g = (
    await createGameRunnerFromSnapshot(
      start,
      b.snapshot,
      undefined,
      copy(b.files),
      throwOnError,
    )
  ).game;
  for (const h of s.nations) {
    const p = g.player(nationId(s, h.key));
    expect(p.team(), h.key).toBe(h.side === 0 ? "Red" : "Blue");
    expect(p.numTilesOwned(), h.key).toBeGreaterThan(1000);
  }
  const north = g.player(nationId(s, "nvn"));
  const south = g.player(nationId(s, "svn"));
  expect(north.clientID()).toBe("CLIENTAA1");
  expect(south.clientID()).toBe("CLIENTBB1");
  expect(north.isFriendly(g.player(nationId(s, "vcg")))).toBe(true);
  expect(north.isFriendly(south)).toBe(false);
  expect(south.isFriendly(g.player(nationId(s, "usa")))).toBe(true);
}, 120_000);
