// OPENLINKD: headless team-game sim to compare AI behaviour with nations on/off.
import { Difficulty, GameMapSize, GameMapType, GameMode, GameType, PlayerType, UnitType } from "@openfront/engine-api/game/GameTypes";
import { GameUpdateType } from "@openfront/engine-api/game/GameUpdates";
import { GameConfig, GameStartInfo } from "@openfront/engine-api/Schemas";
import { loadTerrainMap } from "@openfront/engine-lib/game/TerrainMapLoader";
import { PseudoRandom } from "@openfront/engine-lib/PseudoRandom";
import { simpleHash } from "@openfront/engine-lib/Util";
import { EngineConfig } from "@openfront/engine/configuration/EngineConfig";
import { Executor } from "@openfront/engine/execution/ExecutionManager";
import { createGame } from "@openfront/engine/game/GameImpl";
import { createNationsForGame } from "@openfront/engine/game/NationCreation";
import { GameRunner } from "@openfront/engine/GameRunner";
import { loadMapFiles } from "@openfront/shared/GameMapLoader";
import path from "path";
import { fileURLToPath } from "url";
import { NodeGameMapLoader } from "./NodeGameMapLoader";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const nationsArg = (process.argv[2] ?? "disabled") as "default" | "disabled";
const ticks = Number(process.argv[3] ?? 3000);
const mapName = process.argv[4] ?? "Europe";
async function main() {
  console.debug = () => {};
  const gameConfig: GameConfig = {
    gameMap: (GameMapType as any)[mapName] ?? GameMapType.Europe,
    gameMapSize: GameMapSize.Normal, gameMode: GameMode.Team, playerTeams: 2,
    gameType: GameType.Public, difficulty: Difficulty.Medium, nations: nationsArg,
    donateGold: false, donateTroops: false, bots: 400, infiniteGold: false,
    infiniteTroops: false, instantBuild: false, randomSpawn: false,
  } as GameConfig;
  const gs: GameStartInfo = { gameID: "olsim0001", lobbyCreatedAt: 0, config: gameConfig, players: [] };
  const config = new EngineConfig(gameConfig, false);
  const terrain = await loadTerrainMap(await loadMapFiles(new NodeGameMapLoader(path.join(ROOT, "resources/maps")), gameConfig.gameMap, gameConfig.gameMapSize));
  const nations = createNationsForGame(gs, terrain.nations, terrain.additionalNations, 0, new PseudoRandom(simpleHash(gs.gameID)));
  const game = createGame([], nations, terrain.gameMap, terrain.miniGameMap, config, terrain.teamGameSpawnAreas);
  let err: string | undefined; let winner: unknown;
  const runner = new GameRunner(game, new Executor(game, gs.gameID, undefined), (gu) => {
    if ("errMsg" in gu) { err = gu.errMsg; return; }
    const w = gu.updates[GameUpdateType.Win] as any[]; if (w?.length) winner = w[0].winner;
  });
  runner.init();
  let t = 0;
  const report = (label: string) => {
    const by: Record<string, { n: number; tiles: number }> = {};
    for (const p of game.players()) { const k = p.type(); by[k] ??= { n: 0, tiles: 0 }; by[k].n++; by[k].tiles += p.numTilesOwned(); }
    const units: Record<string, number> = {};
    for (const p of game.players()) for (const u of p.units()) units[`${p.type()}:${u.type()}`] = (units[`${p.type()}:${u.type()}`] ?? 0) + 1;
    const land = game.numLandTiles();
    console.log(label, "tick", game.ticks(), JSON.stringify(Object.fromEntries(Object.entries(by).map(([k, v]) => [k, `${v.n} players, ${(100 * v.tiles / land).toFixed(1)}% land`]))), "units", JSON.stringify(units), "winner", JSON.stringify(winner ?? null), err ? "ERR " + err : "");
  };
  while (t < ticks) { runner.addTurn({ turnNumber: t++, intents: [] }); runner.executeNextTick(); if (t % 1000 === 0) report(`[${nationsArg}]`); if (err) break; }
  report(`[${nationsArg}] final`);
}
main();
