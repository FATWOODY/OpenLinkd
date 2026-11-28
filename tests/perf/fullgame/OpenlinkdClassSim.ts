// OPENLINKD classes: headless FFA balance sim. Nations play with a class each
// (round robin) so the same AI drives every class; we compare land, gold and
// troops per class. Humans do not play here, so Airlift (a manual action) is
// not exercised; every passive perk is.
// npx tsx tests/perf/fullgame/OpenlinkdClassSim.ts <map> <seed> <ticks>
import { Difficulty, GameMapSize, GameMapType, GameMode, GameType, PlayerType } from "@openfront/engine-api/game/GameTypes";
import { CLASS_MODIFIERS, classModifiers, PLAYER_CLASSES, playerClassOf, type PlayerClass } from "@openfront/engine-api/game/PlayerClasses";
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
const mapName = process.argv[2] ?? "Europe";
const seed = process.argv[3] ?? "1";
const ticks = Number(process.argv[4] ?? 6000);

// CLASS_TUNE={tycoon:{troopCap:0.9}} tries other numbers without editing the rules.
const tune = JSON.parse(process.env.CLASS_TUNE ?? "{}") as Record<string, object>;
for (const [c, v] of Object.entries(tune)) Object.assign((CLASS_MODIFIERS as any)[c], v);

async function main() {
  console.debug = () => {};
  const print = console.log.bind(console);
  console.log = () => {};
  console.info = () => {};
  console.warn = () => {};
  const gameConfig = {
    gameMap: (GameMapType as any)[mapName] ?? GameMapType.Europe,
    gameMapSize: GameMapSize.Normal, gameMode: GameMode.FFA,
    gameType: GameType.Public, difficulty: Difficulty.Hard, nations: "default",
    donateGold: false, donateTroops: false, bots: 150, infiniteGold: false,
    infiniteTroops: false, instantBuild: false, randomSpawn: false,
  } as GameConfig;
  const gs: GameStartInfo = { gameID: `olcls${seed.padStart(3, "0")}`, lobbyCreatedAt: 0, config: gameConfig, players: [] };
  const config = new EngineConfig(gameConfig, false);
  // Nations take the class army size too (the real rule applies it to humans).
  const maxTroops = config.maxTroops.bind(config);
  (config as any).maxTroops = (p: any) =>
    maxTroops(p) * (p.type() === PlayerType.Nation ? classModifiers(playerClassOf(p)).troopCap : 1);
  const terrain = await loadTerrainMap(await loadMapFiles(new NodeGameMapLoader(path.join(ROOT, "resources/maps")), gameConfig.gameMap, gameConfig.gameMapSize));
  const nations = createNationsForGame(gs, terrain.nations, terrain.additionalNations, 0, new PseudoRandom(simpleHash(gs.gameID)));
  const game = createGame([], nations, terrain.gameMap, terrain.miniGameMap, config, terrain.teamGameSpawnAreas);
  let err: string | undefined;
  const runner = new GameRunner(game, new Executor(game, gs.gameID, undefined), (gu) => { if ("errMsg" in gu) err = gu.errMsg; });
  runner.init();
  const assigned = new Map<string, PlayerClass>();
  const assign = () => {
    const fresh = game.players().filter((p) => p.type() === PlayerType.Nation && !assigned.has(p.id()))
      .sort((a, b) => (a.id() < b.id() ? -1 : 1));
    for (const p of fresh) {
      // Rotated round robin: equal counts, and over 5 seeds every nation
      // (spawn spot) plays every class once.
      const c = PLAYER_CLASSES[(assigned.size + Number(seed)) % PLAYER_CLASSES.length];
      assigned.set(p.id(), c);
      (p as any).playerClass = () => c;
    }
  };
  for (let t = 0; t < ticks; t++) {
    runner.addTurn({ turnNumber: t, intents: [] });
    runner.executeNextTick();
    if (t < 400) assign();
    if (err) break;
  }
  const land = game.numLandTiles();
  const rows = game.players().filter((p) => assigned.has(p.id())).map((p) => ({
    cls: assigned.get(p.id())!, tiles: p.numTilesOwned(), alive: p.isAlive(),
    gold: Number(p.gold()), troops: p.troops(),
  })).sort((a, b) => b.tiles - a.tiles);
  const out: Record<string, unknown> = { tune: process.env.CLASS_TAG ?? "rules", map: mapName, seed, ticks: game.ticks(), err: err ?? null, nations: rows.length };
  for (const c of PLAYER_CLASSES) {
    const r = rows.filter((x) => x.cls === c);
    const n = r.length || 1;
    out[c] = {
      n: r.length,
      landPct: +(100 * r.reduce((s, x) => s + x.tiles, 0) / land / n).toFixed(2),
      alive: r.filter((x) => x.alive).length,
      top3: rows.slice(0, 3).filter((x) => x.cls === c).length,
      first: rows[0]?.cls === c ? 1 : 0,
    };
  }
  print(JSON.stringify(out));
}
main();
