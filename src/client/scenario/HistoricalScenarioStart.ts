/**
 * OPENLINKD phase 4: starting a historical scenario (HistoricalScenarios.ts).
 * Loaded on demand, since it pulls in the engine worker and the exporter.
 */

import {
  type Difficulty,
  GameMapSize,
  GameMode,
  GameType,
} from "@openfront/engine-api/game/GameTypes";
import type { MapFiles } from "@openfront/engine-api/game/MapFiles";
import type { GameStartInfo } from "@openfront/engine-api/Schemas";
import { loadMapFiles } from "@openfront/shared/GameMapLoader";
import { ClientEnv } from "../ClientEnv";
import type { JoinLobbyEvent } from "../Main";
import { terrainMapFileLoader } from "../TerrainMapFileLoader";
import { readSnapshotHeader, WorkerClient } from "../WorkerClient";
import { editorStartInfo, stockMapStart } from "./EditorEngine";
import {
  type HistoricalScenario,
  nationId,
  populateScenario,
  scenarioById,
  teamCommands,
} from "./HistoricalScenarios";
import { loadScenarioBundle, useScenarioMap } from "./ScenarioBundle";
import type { ScenarioDocument } from "./ScenarioDocument";
import { exportScenario, renderScenarioThumbnail } from "./ScenarioExport";
import { scenarioGameStart } from "./ScenarioStart";

/** The scenario's stock map, as a document and the files to start on. */
async function scenarioDocument(
  s: HistoricalScenario,
  difficulty: Difficulty,
): Promise<{ doc: ScenarioDocument; files: MapFiles; thumb: string }> {
  const stock = await loadMapFiles(
    terrainMapFileLoader,
    s.map,
    GameMapSize.Normal,
  );
  const countries = stock.manifest.nations ?? [];
  const { doc, files } = stockMapStart(`${s.year}: ${s.title}`, stock);
  populateScenario(doc, s, countries, difficulty);
  return {
    doc,
    files,
    thumb: terrainMapFileLoader.getMapData(s.map).webpPath,
  };
}

/**
 * The scenario's bundle. Team scenarios are Team games with each nation on
 * its side, and always carry the stock map's thumbnail, so every browser on
 * this build makes the same bytes (the multiplayer start checks the hash).
 * Takes a few seconds on a large map.
 */
export async function buildHistoricalBundle(
  s: HistoricalScenario,
  difficulty: Difficulty,
  gameType: GameType,
): Promise<Uint8Array> {
  const { doc, files, thumb } = await scenarioDocument(s, difficulty);
  const stockThumb = async () => {
    const res = await fetch(thumb);
    if (!res.ok) throw new Error(`thumbnail ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  };
  const team = s.sides !== undefined;
  const worker = new WorkerClient(
    editorStartInfo(),
    undefined,
    undefined,
    files,
  );
  try {
    await worker.initialize();
    worker.start(() => {});
    return await exportScenario(doc, (c) => worker.editorCommand(c), {
      scenario: { id: s.id, version: 1 },
      gitCommit: ClientEnv.gitCommit(),
      config: team
        ? { gameType, gameMode: GameMode.Team, playerTeams: s.sides!.length }
        : { gameType },
      extraCommands: teamCommands(s),
      // A browser that can't encode webp (Safari) gets the stock thumbnail.
      renderThumbnail: team
        ? stockThumb
        : async (f) => {
            try {
              return await renderScenarioThumbnail(f);
            } catch {
              return await stockThumb();
            }
          },
    });
  } finally {
    worker.cleanup();
  }
}

/** The bundle's hash, as the start info carries it. */
export async function historicalBundleHash(
  bundle: Uint8Array,
): Promise<string> {
  return (await loadScenarioBundle(bundle)).header.hash;
}

/**
 * Builds the scenario's bundle and the join-lobby event for playing
 * `nationKey` in it on your own.
 */
export async function historicalScenarioStart(
  s: HistoricalScenario,
  nationKey: string,
  difficulty: Difficulty,
  player: { username: string; clanTag: string | null },
): Promise<JoinLobbyEvent> {
  const h = s.nations.find((x) => x.key === nationKey);
  if (h === undefined || !h.playable) throw new Error("not a playable nation");
  const bundle = await buildHistoricalBundle(
    s,
    difficulty,
    GameType.Singleplayer,
  );
  return scenarioGameStart(bundle, nationId(s, nationKey), player);
}

/**
 * OPENLINKD team wars in a lobby: every browser builds the scenario the host
 * picked and checks it is the bundle the host hashed, then plays the game
 * from its snapshot. Returns the start info with the snapshot's config (a
 * Team game on the scenario's map), which replaces the lobby's.
 */
export async function prepareLobbyScenario(
  start: GameStartInfo,
): Promise<{ snapshot: Uint8Array; gameStartInfo: GameStartInfo }> {
  const pick = start.config.olScenario;
  const sc = start.scenario;
  if (pick === undefined || pick === null || sc === undefined) {
    throw new Error("the game has no scenario");
  }
  const s = scenarioById(pick.id);
  if (s === undefined || s.sides === undefined || s.id !== sc.id) {
    throw new Error("this build doesn't have the lobby's scenario");
  }
  const bundle = await loadScenarioBundle(
    await buildHistoricalBundle(s, pick.difficulty, GameType.Private),
  );
  if (bundle.header.hash !== sc.hash) {
    throw new Error(
      "your copy of the scenario doesn't match the host's. Reload the page to get the latest version, then rejoin.",
    );
  }
  const { gameConfig } = await readSnapshotHeader(bundle.snapshot);
  useScenarioMap(bundle);
  return {
    snapshot: bundle.snapshot,
    gameStartInfo: { ...start, config: gameConfig },
  };
}
