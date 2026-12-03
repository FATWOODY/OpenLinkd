import type { PlayerClass } from "@openfront/engine-api/game/PlayerClasses";
import { GameConfigPatch } from "@openfront/engine-api/Schemas";
import { GameEvent } from "@openfront/shared/EventBus";

// Sent from the lobby screens, which load before the game client: here, not
// in Transport, so emitting them doesn't pull the connection into the
// homepage's bundle.

export class SendKickPlayerIntentEvent implements GameEvent {
  constructor(public readonly target: string) {}
}

export class SendUpdateGameConfigIntentEvent implements GameEvent {
  constructor(public readonly config: GameConfigPatch) {}
}

export class SendToggleGameStartTimer implements GameEvent {
  constructor() {}
}

// Switch between playing and watching from the lobby screen.
// OPENLINKD (OPE-16): pick a team color (null = automatic).
export class SendTeamPickEvent implements GameEvent {
  constructor(public readonly teamIndex: number | null) {}
}

// OPENLINKD classes: change class while waiting in a lobby.
export class SendClassPickEvent implements GameEvent {
  constructor(public readonly playerClass: PlayerClass) {}
}

export class SendSpectateEvent implements GameEvent {
  constructor(public readonly spectator: boolean) {}
}
