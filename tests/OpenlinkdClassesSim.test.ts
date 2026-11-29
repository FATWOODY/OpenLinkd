// OPENLINKD classes: end-to-end measurement of every class perk in the real
// tick loop (executions, not just config numbers), each vs a Commander control.
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@openfront/engine-api/game/GameTypes";
import { GameUpdateType } from "@openfront/engine-api/game/GameUpdates";
import {
  AIRLIFT,
  PLAYER_CLASSES,
  type PlayerClass,
} from "@openfront/engine-api/game/PlayerClasses";
import { AttackExecution } from "@openfront/engine/execution/AttackExecution";
import { ConstructionExecution } from "@openfront/engine/execution/ConstructionExecution";
import { Executor } from "@openfront/engine/execution/ExecutionManager";
import { NukeExecution } from "@openfront/engine/execution/NukeExecution";
import { PlayerExecution } from "@openfront/engine/execution/PlayerExecution";
import { TransportShipExecution } from "@openfront/engine/execution/TransportShipExecution";
import { Game, Player } from "@openfront/engine/game/Game";
import {
  encodeClientMessage,
  decodeClientMessage,
} from "@openfront/shared/ZbinWire";
import {
  classSamCooldown,
  classWarshipBaseHealth,
} from "../src/client/render/gl/passes/ClassBarScale";
import { setup } from "./util/Setup";
import { UseRealAttackLogic } from "./util/TestConfig";
import { executeTicks } from "./util/utils";

const LOG = (...a: unknown[]) => console.log("[CLASSSIM]", ...a);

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

function block(
  game: Game,
  p: Player,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
) {
  for (let x = x0; x < x1; x++)
    for (let y = y0; y < y1; y++) p.conquer(game.ref(x, y));
}

describe("economy and army in the tick loop", () => {
  test("gold over 600 ticks, Markets, and army cap after long growth", async () => {
    const game = await setup(
      "big_plains",
      {},
      PLAYER_CLASSES.map((c) => human(c, c)),
      undefined,
      UseRealAttackLogic,
    );
    const ps = PLAYER_CLASSES.map((c) => game.player(c));
    ps.forEach((p, i) => {
      block(game, p, i * 40, i * 40 + 30, 0, 30);
      p.setTroops(1000);
      game.addExecution(new PlayerExecution(p));
    });
    executeTicks(game, 2);
    const g0 = ps.map((p) => p.gold());
    executeTicks(game, 600);
    const dg = ps.map((p, i) => Number(p.gold() - g0[i]));
    LOG(
      "gold 600 ticks",
      PLAYER_CLASSES.map(
        (c, i) => `${c}=${dg[i]} (${(dg[i] / dg[0]).toFixed(3)}x)`,
      ).join(" "),
    );
    expect(dg[1] / dg[0]).toBeCloseTo(1.25, 2);
    expect(dg[2] / dg[0]).toBeCloseTo(0.75, 2);
    expect(dg[3] / dg[0]).toBeCloseTo(1, 2);
    expect(dg[4] / dg[0]).toBeCloseTo(1, 2);
    executeTicks(game, 9000);
    const tr = ps.map((p) => p.troops());
    const mx = ps.map((p) => game.config().maxTroops(p));
    LOG(
      "troops after 9600 ticks",
      PLAYER_CLASSES.map(
        (c, i) =>
          `${c}=${Math.round(tr[i])}/${Math.round(mx[i])} (${(tr[i] / tr[0]).toFixed(3)}x)`,
      ).join(" "),
    );
    expect(tr[1] / tr[0]).toBeCloseTo(0.9, 2);
    expect(tr[4] / tr[0]).toBeCloseTo(0.95, 2);
    expect(tr[2] / tr[0]).toBeCloseTo(1, 2);
    expect(tr[3] / tr[0]).toBeCloseTo(1, 2);
  });

  test("Tycoon Markets: a level 2 City adds gold every tick, a Commander City does not", async () => {
    const out: Record<string, number> = {};
    for (const cls of ["tycoon", "commander"] as PlayerClass[]) {
      for (const withCity of [false, true]) {
        const game = await setup(
          "plains",
          { instantBuild: true },
          [human("p", cls)],
          undefined,
          UseRealAttackLogic,
        );
        const p = game.player("p");
        block(game, p, 0, 40, 0, 40);
        game.addExecution(new PlayerExecution(p));
        if (withCity) {
          p.addGold(10_000_000n);
          game.addExecution(
            new ConstructionExecution(p, UnitType.City, game.ref(20, 20)),
          );
          executeTicks(game, 5);
          p.units(UnitType.City)[0].increaseLevel();
        }
        executeTicks(game, 2);
        const g0 = p.gold();
        executeTicks(game, 100);
        out[`${cls}${withCity ? "+city2" : ""}`] = Number(p.gold() - g0) / 100;
      }
    }
    LOG("gold/tick", JSON.stringify(out));
    expect(out["tycoon+city2"] - out["tycoon"]).toBeCloseTo(6, 1);
    expect(out["commander+city2"] - out["commander"]).toBeCloseTo(0, 1);
  });
});

describe("land attacks in the tick loop", () => {
  async function landAttack(cls: PlayerClass, vsPlayer: boolean) {
    const game = await setup(
      "big_plains",
      {},
      [human("a", cls), human("d", "commander")],
      undefined,
      UseRealAttackLogic,
    );
    const a = game.player("a");
    const d = game.player("d");
    block(game, a, 0, 60, 0, 200);
    if (vsPlayer) block(game, d, 60, 200, 0, 200);
    a.setTroops(200_000);
    d.setTroops(150_000);
    const t0 = a.numTilesOwned();
    game.addExecution(new AttackExecution(60_000, a, vsPlayer ? d.id() : null));
    executeTicks(game, 2);
    const att = a.outgoingAttacks()[0];
    const start = att.troops();
    let ticks = 0;
    while (a.outgoingAttacks().length > 0 && ticks < 60) {
      game.executeNextTick();
      ticks++;
    }
    const tiles = a.numTilesOwned() - t0;
    const lost = start - (a.outgoingAttacks()[0]?.troops() ?? 0);
    return { tiles, lost, perTile: lost / tiles, ticks };
  }

  test("vs a player and into empty land: Warlord fewer losses and faster, Admiral weaker and slower", async () => {
    for (const vs of [true, false]) {
      const r: Record<string, { tiles: number; perTile: number }> = {};
      for (const c of [
        "commander",
        "warlord",
        "admiral",
        "tycoon",
        "aviator",
      ] as PlayerClass[])
        r[c] = await landAttack(c, vs);
      LOG(
        vs ? "attack vs player, 60 ticks" : "expansion, 60 ticks",
        Object.entries(r)
          .map(
            ([c, v]) =>
              `${c}: tiles=${v.tiles} (${(v.tiles / r.commander.tiles).toFixed(3)}x) loss/tile=${v.perTile.toFixed(2)} (${(v.perTile / r.commander.perTile).toFixed(3)}x)`,
          )
          .join(" | "),
      );
      expect(r.warlord.perTile / r.commander.perTile).toBeLessThan(0.95);
      expect(r.warlord.tiles).toBeGreaterThan(r.commander.tiles);
      if (vs) {
        expect(r.admiral.perTile / r.commander.perTile).toBeGreaterThan(1.02);
        expect(r.admiral.tiles).toBeLessThan(r.commander.tiles);
      } else {
        expect(r.admiral.tiles).toBe(r.commander.tiles);
      }
      expect(r.tycoon.tiles).toBe(r.commander.tiles);
      expect(r.aviator.tiles).toBe(r.commander.tiles);
    }
  });
});

describe("Admiral at sea", () => {
  async function seaGame(cls: PlayerClass) {
    const game = await setup(
      "ocean_and_land",
      { infiniteGold: true, instantBuild: true },
      [human("a", cls), new PlayerInfo("t", PlayerType.Nation, null, "t_id")],
      undefined,
      UseRealAttackLogic,
    );
    const a = game.player("a");
    const t = game.player("t_id");
    const targets: number[] = [];
    game.map().forEachTile((tile) => {
      if (!game.map().isLand(tile)) return;
      if (game.x(tile) <= 7) a.conquer(tile);
      else if (game.x(tile) >= 14) {
        t.conquer(tile);
        targets.push(tile);
      }
    });
    a.setTroops(200_000);
    t.setTroops(20_000);
    return { game, a, t, targets };
  }

  test("boat cap, boat speed, landing attack penalty", async () => {
    const res: Record<
      string,
      { boats: number; arrive: number; landLossPerTile?: number }
    > = {};
    for (const cls of ["commander", "admiral"] as PlayerClass[]) {
      const { game, a, targets } = await seaGame(cls);
      for (let i = 0; i < 8; i++)
        game.addExecution(
          new TransportShipExecution(a, targets[i % targets.length], 1000),
        );
      executeTicks(game, 1);
      const boats = a.units(UnitType.TransportShip).length;
      const s = await seaGame(cls);
      s.game.addExecution(
        new TransportShipExecution(s.a, s.targets[0], 10_000),
      );
      executeTicks(s.game, 1);
      let arrive = -1;
      for (let t = 1; t < 300; t++) {
        s.game.executeNextTick();
        if (s.a.units(UnitType.TransportShip).length === 0) {
          arrive = t;
          break;
        }
      }
      res[cls] = { boats, arrive };
    }
    LOG(
      "boats",
      JSON.stringify(res),
      "speed ratio",
      (res.commander.arrive / res.admiral.arrive).toFixed(3),
    );
    expect(res.commander.boats).toBe(3);
    expect(res.admiral.boats).toBe(6);
    expect(res.admiral.arrive).toBeLessThan(res.commander.arrive);
  });

  test("warship cost and health through ConstructionExecution", async () => {
    const r: Record<string, { cost: number; hp: number; maxHp: number }> = {};
    for (const cls of ["commander", "admiral"] as PlayerClass[]) {
      const game = await setup(
        "half_land_half_ocean",
        { instantBuild: true },
        [human("p", cls)],
        undefined,
        UseRealAttackLogic,
      );
      const p = game.player("p");
      game.config().structureMinDist = () => 1;
      const shores: number[] = [];
      let ocean = -1;
      game.map().forEachTile((t) => {
        if (game.map().isLand(t)) p.conquer(t);
        if (game.map().isLand(t) && game.map().isShore(t)) shores.push(t);
      });
      game.map().forEachTile((t) => {
        if (ocean < 0 && game.map().isOcean(t) && game.map().isShoreline?.(t))
          ocean = t;
      });
      p.addGold(5_000_000n);
      game.addExecution(new ConstructionExecution(p, UnitType.Port, shores[0]));
      executeTicks(game, 5);
      expect(p.units(UnitType.Port)).toHaveLength(1);
      const g0 = p.gold();
      const water = game
        .map()
        .neighbors(shores[0])
        .find((n) => game.map().isWater(n))!;
      game.addExecution(new ConstructionExecution(p, UnitType.Warship, water));
      executeTicks(game, 5);
      const ws = p.units(UnitType.Warship)[0];
      expect(ws).toBeDefined();
      r[cls] = {
        cost: Number(g0 - p.gold()),
        hp: ws.health(),
        maxHp: ws.maxHealth(),
      };
    }
    LOG("warship", JSON.stringify(r));
    expect(r.admiral.cost).toBeLessThan(r.commander.cost);
    expect(r.admiral.hp).toBe(r.commander.hp * 1.5);
  });
});

describe("Aviator", () => {
  test("SAM cost, build time, reload", async () => {
    const r: Record<
      string,
      { cost: number; buildTicks: number; reload: number }
    > = {};
    for (const cls of ["commander", "aviator"] as PlayerClass[]) {
      const game = await setup(
        "big_plains",
        {},
        [human("d", cls), human("x", "commander")],
        undefined,
        UseRealAttackLogic,
      );
      const d = game.player("d");
      const x = game.player("x");
      block(game, d, 0, 30, 0, 30);
      block(game, x, 100, 130, 0, 30);
      d.addGold(10_000_000n);
      const g0 = d.gold();
      game.addExecution(
        new ConstructionExecution(d, UnitType.SAMLauncher, game.ref(5, 5)),
      );
      executeTicks(game, 2);
      const cost = Number(g0 - d.gold());
      let buildTicks = 2;
      while (
        d.units(UnitType.SAMLauncher)[0]?.isUnderConstruction() !== false &&
        buildTicks < 2000
      ) {
        game.executeNextTick();
        buildTicks++;
      }
      const sam = d.units(UnitType.SAMLauncher)[0];
      x.buildUnit(UnitType.AtomBomb, game.ref(5, 5), {
        targetTile: game.ref(7, 5),
        trajectory: [game.ref(5, 5), game.ref(6, 5), game.ref(7, 5)],
      });
      let fired = -1;
      for (let t = 0; t < 10; t++) {
        game.executeNextTick();
        if (sam.missileTimerQueue().length > 0) {
          fired = game.ticks();
          break;
        }
      }
      expect(fired).toBeGreaterThan(0);
      while (sam.missileTimerQueue().length > 0 && game.ticks() - fired < 500)
        game.executeNextTick();
      r[cls] = { cost, buildTicks, reload: game.ticks() - fired };
    }
    LOG("SAM", JSON.stringify(r));
    expect(r.aviator.cost * 2).toBe(r.commander.cost);
    expect(r.aviator.reload).toBeLessThan(r.commander.reload);
  });

  test("Stealth: no inbound warning for an Aviator atom bomb, H-bomb still warns", async () => {
    const r: Record<string, number> = {};
    for (const cls of ["commander", "aviator"] as PlayerClass[]) {
      for (const type of [UnitType.AtomBomb, UnitType.HydrogenBomb]) {
        const game = await setup(
          "big_plains",
          { infiniteGold: true, instantBuild: true },
          [human("a", cls), human("t", "commander")],
          undefined,
          UseRealAttackLogic,
        );
        const a = game.player("a");
        const t = game.player("t");
        block(game, a, 0, 20, 0, 20);
        block(game, t, 150, 200, 0, 50);
        game.addExecution(
          new ConstructionExecution(a, UnitType.MissileSilo, game.ref(5, 5)),
        );
        executeTicks(game, 5);
        game.addExecution(
          new NukeExecution(type as never, a, game.ref(170, 20), null),
        );
        let warnings = 0;
        let launched = false;
        for (let i = 0; i < 30; i++) {
          const raw = game.executeNextTick() as unknown as Record<
            string,
            unknown
          >;
          const u = (raw.updates ?? raw) as Record<number, { type: number }[]>;
          warnings += (u[GameUpdateType.UnitIncoming] ?? []).length;
          if (a.units(type).length > 0) launched = true;
        }
        expect(launched).toBe(true);
        r[`${cls}:${type}`] = warnings;
      }
    }
    LOG("inbound warnings", JSON.stringify(r));
    expect(r[`aviator:${UnitType.AtomBomb}`]).toBe(0);
    expect(r[`commander:${UnitType.AtomBomb}`]).toBeGreaterThan(0);
    expect(r[`aviator:${UnitType.HydrogenBomb}`]).toBeGreaterThan(0);
  });

  test("Airlift from a wire intent through the Executor, other classes refused", async () => {
    const enc = encodeClientMessage(
      {
        type: "intent",
        intent: { type: "airlift", troops: 12000, dst: 1234 },
      } as never,
      undefined,
    );
    const dec = decodeClientMessage(enc, undefined) as {
      intent: { type: string; troops: number; dst: number };
    };
    expect(dec.intent).toEqual({ type: "airlift", troops: 12000, dst: 1234 });
    const r: Record<
      string,
      { goldSpent: number; ownsFar: boolean; troopsSent: number }
    > = {};
    for (const cls of ["aviator", "commander"] as PlayerClass[]) {
      const game = await setup(
        "big_plains",
        {},
        [human("a", cls), new PlayerInfo("t", PlayerType.Nation, null, "t_id")],
        undefined,
        UseRealAttackLogic,
      );
      const a = game.player("a");
      const t = game.player("t_id");
      block(game, a, 0, 20, 0, 20);
      block(game, t, 150, 200, 150, 200);
      a.setTroops(60_000);
      t.setTroops(500);
      a.addGold(1_000_000n);
      const g0 = a.gold();
      const ex = new Executor(game, "gid", "a_c");
      game.addExecution(
        ex.createExec({
          type: "airlift",
          troops: 15_000,
          dst: game.ref(170, 170),
          clientID: "a_c",
        } as never),
      );
      executeTicks(game, 1);
      const troopsSent = 60_000 - a.troops();
      executeTicks(game, AIRLIFT.flightTicks + 5);
      r[cls] = {
        goldSpent: Number(g0 - a.gold()),
        ownsFar: game.owner(game.ref(170, 170)) === a,
        troopsSent,
      };
    }
    LOG("airlift", JSON.stringify(r));
    expect(r.aviator.goldSpent).toBe(AIRLIFT.goldCost);
    expect(r.aviator.ownsFar).toBe(true);
    expect(r.commander.goldSpent).toBe(0);
    expect(r.commander.ownsFar).toBe(false);
  });
});

describe("Warlord", () => {
  test("Barracks: Defense Posts speed troop growth in the tick loop", async () => {
    const r: Record<string, number> = {};
    for (const [cls, posts] of [
      ["warlord", 0],
      ["warlord", 5],
      ["warlord", 15],
      ["commander", 5],
    ] as [PlayerClass, number][]) {
      const game = await setup(
        "big_plains",
        { instantBuild: true },
        [human("p", cls)],
        undefined,
        UseRealAttackLogic,
      );
      const p = game.player("p");
      block(game, p, 0, 100, 0, 100);
      p.addGold(100_000_000n);
      game.config().structureMinDist = () => 1;
      for (let i = 0; i < posts; i++)
        game.addExecution(
          new ConstructionExecution(
            p,
            UnitType.DefensePost,
            game.ref(5 + i * 6, 50),
          ),
        );
      executeTicks(game, 5);
      expect(p.units(UnitType.DefensePost)).toHaveLength(posts);
      game.addExecution(new PlayerExecution(p));
      p.setTroops(20_000);
      executeTicks(game, 2);
      p.setTroops(20_000);
      const t0 = p.troops();
      executeTicks(game, 1);
      r[`${cls}:${posts}`] = p.troops() - t0;
    }
    LOG("troop growth in 1 tick at 20k troops", JSON.stringify(r));
    expect(r["warlord:5"] / r["warlord:0"]).toBeCloseTo(1.15, 2);
    expect(r["warlord:15"] / r["warlord:0"]).toBeCloseTo(1.3, 2);
    expect(r["commander:5"] / r["warlord:0"]).toBeCloseTo(1, 2);
  });

  test("Trophy Hall: conquest gold and troop bounty when a real attack eliminates a nation", async () => {
    const r: Record<string, { gold: number; troops: number }> = {};
    for (const cls of ["commander", "warlord"] as PlayerClass[]) {
      const game = await setup(
        "big_plains",
        {},
        [human("a", cls), new PlayerInfo("n", PlayerType.Nation, null, "n_id")],
        undefined,
        UseRealAttackLogic,
      );
      const a = game.player("a");
      const n = game.player("n_id");
      block(game, a, 0, 50, 0, 50);
      block(game, n, 50, 54, 0, 4);
      game.addExecution(new PlayerExecution(a), new PlayerExecution(n));
      n.addGold(100_000n);
      a.setTroops(100_000);
      n.setTroops(10);
      executeTicks(game, 2);
      const g0 = a.gold();
      game.addExecution(new AttackExecution(20_000, a, n.id()));
      let t = 0;
      while (n.isAlive() && t < 400) {
        game.executeNextTick();
        t++;
      }
      expect(n.isAlive()).toBe(false);
      r[cls] = { gold: Number(a.gold() - g0), troops: a.troops() };
    }
    LOG("conquest", JSON.stringify(r));
    expect(r.warlord.troops).toBeGreaterThan(r.commander.troops);
  });
});

describe("Tycoon domestic trade in the tick loop", () => {
  test("trade ships sail and pay between your own ports", async () => {
    const r: Record<string, { gold: number; tradeShipsSeen: number }> = {};
    for (const cls of ["tycoon", "commander"] as PlayerClass[]) {
      const game = await setup(
        "half_land_half_ocean",
        { instantBuild: true },
        [human("p", cls)],
        undefined,
        UseRealAttackLogic,
      );
      const p = game.player("p");
      game.config().structureMinDist = () => 1;
      game.config().tradeShipShortRangeDebuff = () => 0;
      const shores: number[] = [];
      game.map().forEachTile((t) => {
        if (game.map().isLand(t)) p.conquer(t);
        if (game.map().isLand(t) && game.map().isShore(t)) shores.push(t);
      });
      p.addGold(5_000_000n);
      game.addExecution(new ConstructionExecution(p, UnitType.Port, shores[0]));
      game.addExecution(
        new ConstructionExecution(p, UnitType.Port, shores[shores.length - 1]),
      );
      executeTicks(game, 5);
      expect(p.units(UnitType.Port)).toHaveLength(2);
      const g0 = p.gold();
      let seen = 0;
      for (let i = 0; i < 3000; i++) {
        game.executeNextTick();
        seen = Math.max(seen, p.units(UnitType.TradeShip).length);
      }
      r[cls] = { gold: Number(p.gold() - g0), tradeShipsSeen: seen };
    }
    LOG("domestic trade 3000 ticks", JSON.stringify(r));
    expect(r.tycoon.gold).toBeGreaterThan(0);
    expect(r.commander.gold).toBe(0);
  });
});

describe("Admiral landing attacks keep full strength", () => {
  test("tiles taken 30 ticks after a landing, Admiral vs Commander", async () => {
    const r: Record<string, number> = {};
    for (const cls of ["commander", "admiral"] as PlayerClass[]) {
      const game = await setup(
        "ocean_and_land",
        {},
        [human("a", cls), human("d", "commander")],
        undefined,
        UseRealAttackLogic,
      );
      const a = game.player("a");
      const d = game.player("d");
      let target = -1;
      game.map().forEachTile((tile) => {
        if (!game.map().isLand(tile)) return;
        if (game.x(tile) <= 7) a.conquer(tile);
        else if (game.x(tile) >= 14) {
          d.conquer(tile);
          if (target < 0) target = tile;
        }
      });
      a.setTroops(100_000);
      d.setTroops(30_000);
      game.addExecution(new TransportShipExecution(a, target, 20_000));
      executeTicks(game, 1);
      for (
        let t = 0;
        t < 300 && a.units(UnitType.TransportShip).length > 0;
        t++
      )
        game.executeNextTick();
      const t0 = a.numTilesOwned();
      executeTicks(game, 30);
      r[cls] = a.numTilesOwned() - t0;
      r[cls + "_attackTroopsLeft"] = Math.round(
        a.outgoingAttacks()[0]?.troops() ?? 0,
      );
      r[cls + "_defenderTroops"] = Math.round(d.troops());
    }
    LOG("landing 30 ticks", JSON.stringify(r));
    expect(r.admiral).toBe(r.commander);
    expect(r.admiral_attackTroopsLeft).toBe(r.commander_attackTroopsLeft);
  });
});

describe("client bars match the engine", () => {
  test("Admiral warship health bar and Aviator SAM reload bar use the class numbers", async () => {
    const game = await setup(
      "ocean_and_land",
      {},
      PLAYER_CLASSES.map((c) => human(c, c)),
    );
    let water = -1;
    game.map().forEachTile((t) => {
      if (water < 0 && game.map().isOcean(t)) water = t;
    });
    const base = game.config().unitInfo(UnitType.Warship).maxHealth ?? 0;
    for (const c of PLAYER_CLASSES) {
      const p = game.player(c);
      const ws = p.buildUnit(UnitType.Warship, water, { patrolTile: water });
      expect(classWarshipBaseHealth(base, c)).toBe(ws.maxHealth());
      expect(classSamCooldown(game.config().SAMCooldown(), c)).toBe(
        game.config().samCooldownFor(p),
      );
    }
    expect(classWarshipBaseHealth(base, "admiral")).toBe(1500);
    expect(classSamCooldown(game.config().SAMCooldown(), "aviator")).toBe(45);
    expect(classWarshipBaseHealth(base, undefined)).toBe(base);
  });
});
