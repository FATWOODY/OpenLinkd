// OPENLINKD Aviator airlift: fly troops to any land tile on the map. The
// troops (and the gold cost) leave at launch, land after a fixed flight time,
// take the landing tile and fight from there like a boat landing. One
// airlift per cooldown: this execution stays active until the cooldown ends
// and is the lock that blocks the next one.
import { TileRef } from "@openfront/engine-api/game/GameMap";
import { MessageType } from "@openfront/engine-api/game/GameTypes";
import {
  AIRLIFT,
  classModifiers,
} from "@openfront/engine-api/game/PlayerClasses";
import { renderNumber, renderTroops } from "@openfront/engine-lib/Format";
import {
  zInt,
  zNum,
  zPlayerRef,
  zTile,
} from "@openfront/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player } from "../game/Game";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";
import { AttackExecution } from "./AttackExecution";

export class AirliftExecution implements Execution {
  private active = true;
  private mg: Game | undefined;
  private launchTick = -1;
  private landed = false;
  private troops = 0;

  constructor(
    private player: Player,
    private dst: TileRef,
    private requested: number | null,
  ) {}

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  owner(): Player {
    return this.player;
  }

  /** Holds the owner's airlift cooldown. */
  locks(player: Player): boolean {
    return this.active && this.launchTick >= 0 && this.player === player;
  }

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    const p = this.player;
    if (!classModifiers(p.playerClass()).airlift || !p.isAlive()) {
      this.active = false;
      return;
    }
    if (!mg.isValidRef(this.dst) || !mg.isLand(this.dst)) {
      this.active = false;
      return;
    }
    const owner = mg.owner(this.dst);
    if (owner === p) {
      this.active = false;
      return;
    }
    if (owner.isPlayer() && (p.isFriendly(owner) || !p.canAttackPlayer(owner))) {
      this.active = false;
      return;
    }
    const lock = mg
      .executions()
      .find((e) => e instanceof AirliftExecution && e !== this && e.locks(p));
    if (lock !== undefined) {
      const left = Math.max(
        0,
        Math.ceil(
          ((lock as AirliftExecution).launchTick +
            AIRLIFT.cooldownTicks -
            ticks) /
            10,
        ),
      );
      mg.displayMessage(
        "events_display.airlift_recharging",
        MessageType.ATTACK_FAILED,
        p.id(),
        undefined,
        { seconds: left },
      );
      this.active = false;
      return;
    }
    const cost = BigInt(AIRLIFT.goldCost);
    if (p.gold() < cost) {
      mg.displayMessage(
        "events_display.airlift_no_gold",
        MessageType.ATTACK_FAILED,
        p.id(),
        undefined,
        { gold: renderNumber(cost) },
      );
      this.active = false;
      return;
    }
    const max = Math.floor(p.troops() * AIRLIFT.maxTroopShare);
    const want = Math.floor(this.requested ?? p.troops() / 5);
    const troops = Math.min(max, want);
    if (!(troops >= 1)) {
      this.active = false;
      return;
    }
    p.removeGold(cost);
    this.troops = p.removeTroops(troops);
    this.launchTick = ticks;
    mg.displayMessage(
      "events_display.airlift_launched",
      MessageType.ATTACK_REQUEST,
      p.id(),
      undefined,
      { troops: renderTroops(this.troops) },
    );
    if (owner.isPlayer()) {
      mg.displayMessage(
        "events_display.airlift_inbound",
        MessageType.NAVAL_INVASION_INBOUND,
        owner.id(),
        undefined,
        { name: p.displayName(), troops: renderTroops(this.troops) },
        undefined,
        p.id(),
      );
    }
  }

  tick(ticks: number): void {
    if (this.mg === undefined || this.launchTick < 0) {
      this.active = false;
      return;
    }
    if (!this.landed && ticks >= this.launchTick + AIRLIFT.flightTicks) {
      this.land();
    }
    if (ticks >= this.launchTick + AIRLIFT.cooldownTicks) {
      this.active = false;
    }
  }

  private land(): void {
    const mg = this.mg!;
    const p = this.player;
    this.landed = true;
    if (!p.isAlive() || this.troops <= 0) return;
    const owner = mg.owner(this.dst);
    if (
      !mg.isLand(this.dst) ||
      owner === p ||
      (owner.isPlayer() && (p.isFriendly(owner) || !p.canAttackPlayer(owner)))
    ) {
      // Nowhere hostile to land: the troops come home.
      p.addTroops(this.troops);
      return;
    }
    p.conquer(this.dst);
    mg.addExecution(
      new AttackExecution(this.troops, p, owner.id(), this.dst, false),
    );
  }

  isActive(): boolean {
    return this.active;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return AirliftExecutionSnapshot.write({
      active: this.active,
      initialized: this.mg !== undefined,
      player: w.player(this.player),
      dst: this.dst,
      requested: this.requested,
      launchTick: this.launchTick,
      landed: this.landed,
      troops: this.troops,
    });
  }

  restoreSnapshot(s: AirliftState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.initialized) this.mg = r.game;
    this.player = r.player(s.player);
    this.dst = s.dst;
    this.requested = s.requested;
    this.launchTick = s.launchTick;
    this.landed = s.landed;
    this.troops = s.troops;
  }
}

const AirliftStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  player: zPlayerRef(),
  dst: zTile(),
  requested: zNum().nullable(),
  launchTick: zInt(),
  landed: z.boolean(),
  troops: zNum(),
});
type AirliftState = z.infer<typeof AirliftStateSchema>;

export const AirliftExecutionSnapshot = execSnapshotType({
  name: "Airlift",
  version: 1,
  schema: AirliftStateSchema,
  cls: () => AirliftExecution,
});
