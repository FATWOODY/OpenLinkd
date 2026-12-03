import { Tick } from "@openfront/engine-api/game/GameTypes";
import {
  DEFAULT_PLAYER_CLASS,
  type PlayerClass,
} from "@openfront/engine-api/game/PlayerClasses";
import { ClientID, Winner } from "@openfront/engine-api/Schemas";
import { TokenPayload } from "@openfront/shared/ApiSchemas";
import {
  type LevelBadge,
  packLevelBadge,
} from "@openfront/shared/LevelBadgeWire";
import {
  ClientDevice,
  ClientPlatform,
  OlIdentityWire,
  PlayerCosmetics,
} from "@openfront/shared/WireSchemas";
import WebSocket from "ws";

export class Client {
  public lastPing: number = Date.now();

  public hashes: Map<Tick, number> = new Map();

  // This client's winner vote, keyed on winner and stats (Consensus.voteKey).
  public reportedVote: { winner: Winner; key: string } | null = null;

  // levelBadge as the lobby roster carries it (ClientInfo.levelBadge), packed
  // once here rather than for every entry of every per-recipient broadcast.
  public readonly wireLevelBadge: number | undefined;

  constructor(
    public readonly clientID: ClientID,
    public readonly persistentID: string,
    public readonly claims: TokenPayload | null,
    public readonly role: string | null,
    public readonly flares: string[] | undefined,
    public readonly ip: string,
    public username: string,
    public clanTag: string | null,
    public ws: WebSocket,
    public readonly cosmetics: PlayerCosmetics | undefined,
    public readonly publicId: string | undefined,
    public readonly friends: string[],
    // Set once at join, and again by GameServer when someone arrives after the
    // game has started — the player list is already frozen, so they can only watch.
    public spectator: boolean = false,
    // Whether the API reported this account as trusted when it joined (the
    // gate for GameConfig.trusted). Anonymous joins are never trusted.
    public readonly trusted: boolean = false,
    // Client-reported and unverified; metric dimension only.
    public readonly platform: ClientPlatform | "unknown" = "unknown",
    // Likewise client-reported and unverified; metric dimension only.
    public readonly device: ClientDevice | "unknown" = "unknown",
    // From the server's /users/@me lookup at join (levelBadgeForPlayer);
    // undefined for guests, players who hide their level, or when the API sent
    // no progress. Display-only.
    public readonly levelBadge: LevelBadge | undefined = undefined,
    // OPENLINKD class, already validated (every class is free).
    // Mutable only before the game starts (lobby "class_pick").
    public playerClass: PlayerClass = DEFAULT_PLAYER_CLASS,
    // OPENLINKD phase 2: picked mastery/season title and border, from the
    // same /users/@me lookup (olIdentityForPlayer). Display-only.
    public readonly olIdentity: OlIdentityWire | undefined = undefined,
    // OPENLINKD phase 3: clan tags this account is a member of, from the same
    // /users/@me lookup (empty for guests). Gate for GameConfig.clanOnly.
    public readonly clanTags: readonly string[] = [],
  ) {
    this.wireLevelBadge = packLevelBadge(levelBadge);
  }
}
