/**
 * OPENLINKD phase 4: starting a historical scenario (HistoricalScenarios.ts).
 * Loaded on demand, since it pulls in the engine worker and the exporter.
 */

import {
  type Difficulty,
  GameMapSize,
} from "@openfront/engine-api/game/GameTypes";
import type { MapFiles } from "@openfront/engine-api/game/MapFiles";
import { loadMapFiles } from "@openfront/shared/GameMapLoader";
import { ClientEnv } from "../ClientEnv";
import type { JoinLobbyEvent } from "../Main";
import { terrainMapFileLoader } from "../TerrainMapFileLoader";
import { WorkerClient } from "../WorkerClient";
import { editorStartInfo, stockMapStart } from "./EditorEngine";
import {
  type HistoricalScenario,
  nationId,
  populateScenario,
} from "./HistoricalScenarios";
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
 * Builds the scenario's bundle and the join-lobby event for playing
 * `nationKey` in it. Takes a few seconds on a large map.
 */
export async function historicalScenarioStart(
  s: HistoricalScenario,
  nationKey: string,
  difficulty: Difficulty,
  player: { username: string; clanTag: string | null },
): Promise<JoinLobbyEvent> {
  const h = s.nations.find((x) => x.key === nationKey);
  if (h === undefined || !h.playable) throw new Error("not a playable nation");
  const { doc, files, thumb } = await scenarioDocument(s, difficulty);
  const worker = new WorkerClient(
    editorStartInfo(),
    undefined,
    undefined,
    files,
  );
  let bundle: Uint8Array;
  try {
    await worker.initialize();
    worker.start(() => {});
    bundle = await exportScenario(doc, (c) => worker.editorCommand(c), {
      scenario: { id: s.id, version: 1 },
      gitCommit: ClientEnv.gitCommit(),
      // A browser that can't encode webp (Safari) gets the stock thumbnail.
      renderThumbnail: async (f) => {
        try {
          return await renderScenarioThumbnail(f);
        } catch {
          const res = await fetch(thumb);
          return new Uint8Array(await res.arrayBuffer());
        }
      },
    });
  } finally {
    worker.cleanup();
  }
  return scenarioGameStart(bundle, nationId(s, nationKey), player);
}
