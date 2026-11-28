// OPENLINKD classes: ownership rules and every class mechanic in the engine.
import {
  PlayerInfo,
  PlayerType,
  TerrainType,
  UnitType,
} from "@openfront/engine-api/game/GameTypes";
import {
  AIRLIFT,
  CLASS_MODIFIERS,
  dailyFreeClass,
  ownedClasses,
  type PlayerClass,
  resolveJoinClass,
} from "@openfront/engine-api/game/PlayerClasses";
import { PlayerSchema } from "@openfront/engine-api/Schemas";
import { AirliftExecution } from "@openfront/engine/execution/AirliftExecution";
import { PortExecution } from "@openfront/engine/execution/PortExecution";
import { TransportShipExecution } from "@openfront/engine/execution/TransportShipExecution";
import { Game, Player } from "@openfront/engine/game/Game";
import {
  newPlayerInfo,
  playerInfoData,
} from "@openfront/engine/snapshot/CommonSchemas";
import { setup } from "./util/Setup";
import { expectSnapshotRoundTrip } from "./util/Snapshot";
import { UseRealAttackLogic } from "./util/TestConfig";
import { executeTicks } from "./util/utils";

function human(name: string, cls: PlayerClass = "commander"): PlayerInfo {
  return new PlayerInfo(
    name,
    PlayerType.Human,
    `${name}_c`,
    name,
    false,
    null,
    [],
    null,
    null,
    cls,
  );
}

const NOV28 = Date.UTC(2026, 10, 28, 18, 0, 0);
const DAY = 86_400_000;

describe("class ownership", () => {
  test("daily free class rotates over the four paid classes, Warlord on 2026-11-28", () => {
    expect(dailyFreeClass(NOV28)).toBe("warlord");
    const seen = new Set<PlayerClass>();
    for (let d = 0; d < 4; d++) seen.add(dailyFreeClass(NOV28 + d * DAY));
    expect([...seen].sort()).toEqual(
      ["admiral", "aviator", "tycoon", "warlord"].sort(),
    );
    expect(dailyFreeClass(NOV28 + 4 * DAY)).toBe("warlord");
    // Same answer all UTC day long.
    expect(dailyFreeClass(Date.UTC(2026, 10, 28, 0, 0, 1))).toBe("warlord");
    expect(dailyFreeClass(Date.UTC(2026, 10, 28, 23, 59, 59))).toBe("warlord");
  });

  test("guests get Commander plus the daily free class", () => {
    expect([...ownedClasses(undefined, false, NOV28)].sort()).toEqual([
      "commander",
      "warlord",
    ]);
    expect(resolveJoinClass("tycoon", undefined, false, NOV28)).toBe(
      "commander",
    );
    expect(resolveJoinClass("warlord", undefined, false, NOV28)).toBe(
      "warlord",
    );
  });

  test("accounts get Commander, Tycoon, Warlord; Admiral and Aviator need the flare", () => {
    const owned = ownedClasses([], true, NOV28);
    expect(owned.has("tycoon")).toBe(true);
    expect(owned.has("admiral")).toBe(false);
    expect(resolveJoinClass("admiral", [], true, NOV28)).toBe("commander");
    expect(resolveJoinClass("admiral", ["class:admiral"], true, NOV28)).toBe(
      "admiral",
    );
    expect(resolveJoinClass("aviator", ["class:*"], true, NOV28)).toBe(
      "aviator",
    );
    // A flare without an account does nothing.
    expect(resolveJoinClass("admiral", ["class:admiral"], false, NOV28)).toBe(
      "commander",
    );
    // The daily free class is open to everyone that day.
    const admiralDay = NOV28 + DAY;
    expect(dailyFreeClass(admiralDay)).toBe("admiral");
    expect(resolveJoinClass("admiral", undefined, false, admiralDay)).toBe(
      "admiral",
    );
    expect(resolveJoinClass("bogus", [], true, NOV28)).toBe("commander");
  });

  test("playerClass rides PlayerSchema and the snapshot", () => {
    const ok = PlayerSchema.safeParse({
      clientID: "abcdefgh",
      username: "Tester",
      clanTag: null,
      playerClass: "aviator",
    });
    expect(ok.success).toBe(true);
    expect(
      PlayerSchema.safeParse({
        clientID: "abcdefgh",
        username: "Tester",
        clanTag: null,
        playerClass: "wizard",
      }).success,
    ).toBe(false);
    const info = human("snap", "admiral");
    expect(newPlayerInfo(playerInfoData(info)).playerClass).toBe("admiral");
    const plain = playerInfoData(human("plain"));
    expect("playerClass" in plain).toBe(false);
    expect(newPlayerInfo(plain).playerClass).toBe("commander");
  });
});

describe("class mechanics", () => {
  let game: Game;
  const players: Record<string, Player> = {};

  beforeEach(async () => {
    game = await setup("ocean_and_land", {}, [
      human("commander", "commander"),
      human("tycoon", "tycoon"),
      human("warlord", "warlord"),
      human("admiral", "admiral"),
      human("aviator", "aviator"),
      new PlayerInfo("nation", PlayerType.Nation, null, "nation"),
    ]);
    for (const id of [
      "commander",
      "tycoon",
      "warlord",
      "admiral",
      "aviator",
      "nation",
    ]) {
      players[id] = game.player(id);
    }
  });

  test("AI never carries a class", () => {
    expect(players.nation.playerClass()).toBe("commander");
    expect(players.aviator.playerClass()).toBe("aviator");
  });

  test("army size: Tycoon 90%, Aviator 95%, others 100%", () => {
    const tiles: number[] = [];
    game.map().forEachTile((t) => {
      if (game.map().isLand(t)) tiles.push(t);
    });
    for (const p of Object.values(players)) p.conquer(tiles.pop()!);
    const base = game.config().maxTroops(players.commander);
    expect(game.config().maxTroops(players.tycoon)).toBeCloseTo(base * 0.9);
    expect(game.config().maxTroops(players.aviator)).toBeCloseTo(base * 0.95);
    expect(game.config().maxTroops(players.warlord)).toBe(base);
    expect(game.config().maxTroops(players.admiral)).toBe(base);
  });

  test("gold: Tycoon +25%, Warlord -25%, Tycoon Markets pay per City level", () => {
    const rate = (p: Player) => game.config().goldAdditionRate(p);
    expect(rate(players.commander)).toBe(100n);
    expect(rate(players.tycoon)).toBe(125n);
    expect(rate(players.warlord)).toBe(75n);
    expect(rate(players.admiral)).toBe(100n);
    let landTile = -1;
    game.map().forEachTile((t) => {
      if (landTile < 0 && game.map().isLand(t)) landTile = t;
    });
    players.tycoon.conquer(landTile);
    const city = players.tycoon.buildUnit(UnitType.City, landTile, {});
    city.increaseLevel();
    expect(rate(players.tycoon)).toBe(
      125n + BigInt(2 * CLASS_MODIFIERS.tycoon.marketGoldPerCityLevel),
    );
  });

  test("land attacks: Warlord cheaper and faster, Admiral weaker unless landing", () => {
    const cfg = new UseRealAttackLogic(game.config().gameConfig(), false);
    const input = (cls: PlayerClass, fromLanding = false) => ({
      terrain: TerrainType.Plains,
      attackTroops: 50_000,
      attacker: {
        type: PlayerType.Human,
        numTiles: 500,
        playerClass: cls,
        fromLanding,
      },
      defender: {
        type: PlayerType.Human,
        numTiles: 500,
        troops: 40_000,
        isTraitor: false,
        isDisconnectedTeammate: false,
      },
      defenderHasDefensePost: false,
      falloutRatio: null,
      borderSize: 40,
    });
    const c = cfg.attackLogic(input("commander"));
    const w = cfg.attackLogic(input("warlord"));
    const a = cfg.attackLogic(input("admiral"));
    const al = cfg.attackLogic(input("admiral", true));
    // Commander is bit-identical to a class-less input (golden numbers hold).
    const noClass = input("commander");
    delete (noClass.attacker as { playerClass?: string }).playerClass;
    expect(cfg.attackLogic(noClass)).toEqual(c);
    expect(w.attackerTroopLoss).toBeCloseTo(c.attackerTroopLoss * 0.9);
    expect(w.tickFraction).toBeCloseTo(c.tickFraction / 1.1);
    expect(a.attackerTroopLoss).toBeCloseTo(c.attackerTroopLoss * 1.05);
    expect(a.tickFraction).toBeCloseTo(c.tickFraction / 0.95);
    expect(al).toEqual(c);
    // Expansion into empty land: Warlord bonus applies, Admiral penalty does not.
    const tn = (cls: PlayerClass) =>
      cfg.attackLogic({ ...input(cls), defender: null });
    expect(tn("warlord").attackerTroopLoss).toBeCloseTo(
      tn("commander").attackerTroopLoss * 0.9,
    );
    expect(tn("admiral")).toEqual(tn("commander"));
  });

  test("Warlord Barracks: Defense Posts speed up troop growth, capped", () => {
    const w = players.warlord;
    const c = players.commander;
    const land: number[] = [];
    game.map().forEachTile((t) => {
      if (game.map().isLand(t)) land.push(t);
    });
    for (let i = 0; i < 40; i++) {
      w.conquer(land[i]);
      c.conquer(land[land.length - 1 - i]);
    }
    w.setTroops(10_000);
    c.setTroops(10_000);
    const before = game.config().troopIncreaseRate(w);
    expect(before).toBeCloseTo(game.config().troopIncreaseRate(c));
    w.buildUnit(UnitType.DefensePost, land[0], {});
    w.buildUnit(UnitType.DefensePost, land[5], {});
    expect(game.config().troopIncreaseRate(w)).toBeCloseTo(before * 1.06);
  });

  test("Admiral: 6 boats, half-price and tougher warships; Aviator: half-price SAMs, faster reload", () => {
    const cfg = game.config();
    expect(cfg.boatMaxNumber(players.admiral)).toBe(6);
    expect(cfg.boatMaxNumber(players.commander)).toBe(3);
    const cost = (t: UnitType, p: Player) => cfg.unitInfo(t).cost(game, p);
    expect(cost(UnitType.Warship, players.admiral)).toBe(
      cost(UnitType.Warship, players.commander) / 2n,
    );
    expect(cost(UnitType.SAMLauncher, players.aviator)).toBe(
      cost(UnitType.SAMLauncher, players.commander) / 2n,
    );
    expect(cfg.samCooldownFor(players.aviator)).toBe(
      Math.floor(cfg.SAMCooldown() / 2),
    );
    let water = -1;
    game.map().forEachTile((t) => {
      if (water < 0 && game.map().isOcean(t)) water = t;
    });
    const ws = players.admiral.buildUnit(UnitType.Warship, water, {
      patrolTile: water,
    });
    expect(ws.maxHealth()).toBe(1500);
    expect(ws.health()).toBe(1500);
    const cw = players.commander.buildUnit(UnitType.Warship, water, {
      patrolTile: water,
    });
    expect(cw.maxHealth()).toBe(1000);
  });

  test("Warlord Trophy Hall: +50% conquest gold and a troop bounty", () => {
    const w = players.warlord;
    let land = -1;
    game.map().forEachTile((t) => {
      if (land < 0 && game.map().isLand(t)) land = t;
    });
    w.conquer(land);
    w.setTroops(1000);
    const nation = players.nation;
    nation.addGold(1000n);
    const g0 = w.gold();
    game.conquerPlayer(w, nation);
    expect(w.gold() - g0).toBe(1500n);
    expect(w.troops()).toBeGreaterThan(1000);
  });
});

describe("Admiral boats are faster", () => {
  async function arrival(cls: PlayerClass) {
    const game = await setup("ocean_and_land", { infiniteGold: true }, [
      human("attacker", cls),
      new PlayerInfo("target", PlayerType.Nation, null, "target_id"),
    ]);
    const attacker = game.player("attacker");
    const target = game.player("target_id");
    let targetTile: number | undefined;
    game.map().forEachTile((tile) => {
      if (!game.map().isLand(tile)) return;
      if (game.x(tile) <= 7) attacker.conquer(tile);
      else if (game.x(tile) >= 14) {
        target.conquer(tile);
        targetTile ??= tile;
      }
    });
    attacker.setTroops(100_000);
    game.addExecution(new TransportShipExecution(attacker, targetTile!, 10_000));
    executeTicks(game, 1);
    expect(attacker.units(UnitType.TransportShip)).toHaveLength(1);
    for (let t = 1; t < 200; t++) {
      game.executeNextTick();
      if (attacker.units(UnitType.TransportShip).length === 0) return t;
    }
    throw new Error("boat never landed");
  }

  test("snapshot mid-voyage keeps the Admiral pace", async () => {
    const game = await setup("ocean_and_land", { infiniteGold: true }, [
      human("attacker", "admiral"),
      new PlayerInfo("target", PlayerType.Nation, null, "target_id"),
    ]);
    const attacker = game.player("attacker");
    const target = game.player("target_id");
    let targetTile: number | undefined;
    game.map().forEachTile((tile) => {
      if (!game.map().isLand(tile)) return;
      if (game.x(tile) <= 7) attacker.conquer(tile);
      else if (game.x(tile) >= 14) {
        target.conquer(tile);
        targetTile ??= tile;
      }
    });
    attacker.setTroops(100_000);
    game.addExecution(new TransportShipExecution(attacker, targetTile!, 10_000));
    executeTicks(game, 3);
    await expectSnapshotRoundTrip(game, "ocean_and_land", 12);
  });

  test("about two thirds of the sailing time", async () => {
    const normal = await arrival("commander");
    const fast = await arrival("admiral");
    expect(normal).toBeGreaterThan(3);
    expect(fast).toBeLessThan(normal);
    expect(fast).toBeLessThanOrEqual(Math.ceil((normal * 2) / 3) + 1);
  });
});

describe("Aviator airlift", () => {
  async function airliftGame() {
    const game = await setup("ocean_and_land", {}, [
      human("aviator", "aviator"),
      human("commander", "commander"),
      new PlayerInfo("target", PlayerType.Nation, null, "target_id"),
    ]);
    const av = game.player("aviator");
    const target = game.player("target_id");
    let far = -1;
    game.map().forEachTile((tile) => {
      if (!game.map().isLand(tile)) return;
      if (game.x(tile) <= 3) av.conquer(tile);
      else if (game.x(tile) >= 14) {
        target.conquer(tile);
        if (far < 0) far = tile;
      }
    });
    av.setTroops(60_000);
    target.setTroops(1_000);
    av.addGold(1_000_000n);
    return { game, av, target, far };
  }

  test("flies troops to a far tile, costs gold, lands after the flight time", async () => {
    const { game, av, far } = await airliftGame();
    const gold0 = av.gold();
    game.addExecution(new AirliftExecution(av, far, 12_000));
    executeTicks(game, 1);
    expect(av.gold()).toBe(gold0 - BigInt(AIRLIFT.goldCost));
    expect(av.troops()).toBeLessThan(60_000);
    expect(game.owner(far)).not.toBe(av);
    executeTicks(game, AIRLIFT.flightTicks + 2);
    expect(game.owner(far)).toBe(av);
  });

  test("caps the troops at a third and enforces the cooldown", async () => {
    const { game, av, far } = await airliftGame();
    game.addExecution(new AirliftExecution(av, far, 59_000));
    executeTicks(game, 1);
    expect(av.troops()).toBeGreaterThanOrEqual(60_000 - 20_000);
    const gold1 = av.gold();
    game.addExecution(new AirliftExecution(av, far, 1_000));
    executeTicks(game, 1);
    expect(av.gold()).toBe(gold1);
  });

  test("snapshot mid-flight restores and lands the same way", async () => {
    const { game, av, far } = await airliftGame();
    game.addExecution(new AirliftExecution(av, far, 12_000));
    executeTicks(game, 10);
    await expectSnapshotRoundTrip(game, "ocean_and_land", AIRLIFT.flightTicks);
  });

  test("other classes cannot airlift", async () => {
    const { game, far } = await airliftGame();
    const c = game.player("commander");
    c.addGold(1_000_000n);
    c.setTroops(50_000);
    const g = c.gold();
    game.addExecution(new AirliftExecution(c, far, 10_000));
    executeTicks(game, 2);
    expect(c.gold()).toBe(g);
    expect(c.troops()).toBeGreaterThanOrEqual(50_000);
  });
});

describe("Tycoon domestic trade", () => {
  test("Tycoon ports trade with each other, a Commander's do not", async () => {
    for (const cls of ["tycoon", "commander"] as PlayerClass[]) {
      const game = await setup(
        "half_land_half_ocean",
        { instantBuild: true },
        [human("p", cls)],
      );
      const p = game.player("p");
      game.config().structureMinDist = () => 1;
      game.config().tradeShipShortRangeDebuff = () => 0;
      const shores: number[] = [];
      game.map().forEachTile((t) => {
        if (game.map().isLand(t) && game.map().isShore(t)) shores.push(t);
      });
      for (const t of shores) p.conquer(t);
      const a = p.buildUnit(UnitType.Port, shores[0], {});
      p.buildUnit(UnitType.Port, shores[shores.length - 1], {});
      const exec = new PortExecution(a);
      exec.init(game, 0);
      const ports = exec.tradingPorts();
      if (cls === "tycoon") {
        expect(ports.length).toBe(1);
        expect(ports[0].port.owner()).toBe(p);
      } else {
        expect(ports.length).toBe(0);
      }
    }
  });
});
