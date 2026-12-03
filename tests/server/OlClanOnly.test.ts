import { GameType } from "@openfront/engine-api/game/GameTypes";
import { describe, expect, it } from "vitest";
import { applyGameConfigPatch } from "../../src/server/ConfigPatch";
import { cid, makeClient, makeGame } from "../util/GameServerHarness";

// OPENLINKD phase 3: clan-only private lobbies (GameConfig.clanOnly).
function lobby() {
  const game = makeGame({
    config: { gameType: GameType.Private },
    creatorPersistentID: "host",
  });
  const host = makeClient({
    clientID: cid("h1"),
    persistentID: "host",
    clanTags: ["WOLF"],
  });
  expect(game.joinClient(host)).toBe("joined");
  return game;
}

describe("GameServer - clan-only lobbies", () => {
  it("admits members of the host's clan and rejects everyone else", () => {
    const game = lobby();
    game.updateGameConfig({ clanOnly: true });
    expect(
      game.joinClient(makeClient({ clientID: cid("m1"), clanTags: ["WOLF"] })),
    ).toBe("joined");
    expect(
      game.joinClient(makeClient({ clientID: cid("o1"), clanTags: ["CATS"] })),
    ).toBe("not_clan_member");
    expect(game.joinClient(makeClient({ clientID: cid("g1") }))).toBe(
      "not_clan_member",
    );
    // Wearing the tag is not membership.
    expect(
      game.joinClient(makeClient({ clientID: cid("w1"), clanTag: "WOLF" })),
    ).toBe("not_clan_member");
  });

  it("lets admins in and does nothing while the option is off", () => {
    const game = lobby();
    expect(game.joinClient(makeClient({ clientID: cid("x1") }))).toBe("joined");
    game.updateGameConfig({ clanOnly: true });
    expect(
      game.joinClient(makeClient({ clientID: cid("a1"), role: "admin" })),
    ).toBe("joined");
    game.updateGameConfig({ clanOnly: false });
    expect(game.joinClient(makeClient({ clientID: cid("x2") }))).toBe("joined");
  });

  it("fails closed when the host has no clan", () => {
    const game = makeGame({
      config: { gameType: GameType.Private },
      creatorPersistentID: "host",
    });
    expect(
      game.joinClient(
        makeClient({ clientID: cid("h1"), persistentID: "host" }),
      ),
    ).toBe("joined");
    game.updateGameConfig({ clanOnly: true });
    expect(
      game.joinClient(makeClient({ clientID: cid("m1"), clanTags: ["WOLF"] })),
    ).toBe("not_clan_member");
  });

  it("copies clanOnly through a config patch", () => {
    const cfg = { gameType: GameType.Private } as Parameters<
      typeof applyGameConfigPatch
    >[0];
    applyGameConfigPatch(cfg, { clanOnly: true });
    expect(cfg.clanOnly).toBe(true);
  });
});
