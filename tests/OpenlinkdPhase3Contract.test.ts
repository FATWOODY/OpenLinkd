// OPENLINKD phase 3: shop-api social.js answers must parse with the stock
// client's schemas (FriendsApi.ts / ClanApi.ts read them through zod).
import {
  FriendRequestsResponseSchema,
  FriendsListResponseSchema,
  UserMeResponseSchema,
} from "@openfront/shared/ApiSchemas";
import {
  ClanBansResponseSchema,
  ClanBrowseResponseSchema,
  ClanGamesResponseSchema,
  ClanInfoSchema,
  ClanMembersResponseSchema,
  ClanRequestsResponseSchema,
  JoinClanResponseSchema,
  ReservedClanTagsResponseSchema,
} from "@openfront/shared/ClanApiSchemas";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain JS module without types
import { openDb } from "../shop-api/src/db.js";
// @ts-expect-error plain JS module without types
import { createSocial } from "../shop-api/src/social.js";
// @ts-expect-error plain JS module without types
import { createStats } from "../shop-api/src/stats.js";

const quiet = { info() {}, warn() {}, error() {} };

describe("OPENLINKD phase 3 API contract", () => {
  it("friends and clan responses parse with the client schemas", () => {
    const db = openDb(":memory:");
    let t = Date.parse("2026-12-03T18:00:00Z");
    const stats = createStats(db, { now: () => t, log: quiet });
    const social = createSocial(db, { now: () => t });
    const U: Record<string, { id: string }> = {};
    for (const [i, name] of ["Ann", "Ben", "Cat"].entries()) {
      db.prepare(
        `INSERT INTO users(id,public_id,username,username_lc,discriminator,email,email_lc,email_verified_at,pw_hash,created_at)
         VALUES (?,?,?,?,'0001',?,?,1,'x',1)`,
      ).run(
        `u${i}`,
        `pid${i}`,
        name,
        name.toLowerCase(),
        `${name}@x.test`,
        `${name}@x.test`,
      );
      U[name] = db.prepare("SELECT * FROM users WHERE id=?").get(`u${i}`);
    }
    const q = (o: Record<string, string> = {}) => new URLSearchParams(o);
    social.sendRequest(U.Ann, "Ben");
    expect(
      FriendRequestsResponseSchema.safeParse(social.requests(U.Ben)).success,
    ).toBe(true);
    social.acceptRequest(U.Ben, "pid0");
    social.heartbeat(U.Ben, { status: "lobby", lobbyId: "AbCd1234" });
    const list = FriendsListResponseSchema.parse(
      social.listFriends(U.Ann, q()),
    );
    expect(list.results[0].presence?.status).toBe("lobby");

    expect(
      social.createClan(U.Ann, { tag: "ann", name: "Ann Clan", isOpen: false })
        .status,
    ).toBe(201);
    expect(ClanInfoSchema.safeParse(social.detail("ANN").body).success).toBe(
      true,
    );
    expect(
      JoinClanResponseSchema.safeParse(social.join(U.Ben, "ANN").body).success,
    ).toBe(true);
    expect(
      ClanRequestsResponseSchema.safeParse(
        social.clanRequests(U.Ann, "ANN", q()).body,
      ).success,
    ).toBe(true);
    social.decideRequest(U.Ann, "ANN", { targetPublicId: "pid1" }, true);
    social.memberAction(U.Ann, "ANN", "ban", { targetPublicId: "pid2" });
    expect(
      ClanBansResponseSchema.safeParse(social.bans(U.Ann, "ANN", q()).body)
        .success,
    ).toBe(true);
    expect(
      ClanMembersResponseSchema.safeParse(
        social.members(U.Ann, "ANN", q()).body,
      ).success,
    ).toBe(true);
    expect(
      ClanBrowseResponseSchema.safeParse(
        social.browse(q({ page: "1", limit: "20" })),
      ).success,
    ).toBe(true);
    expect(ReservedClanTagsResponseSchema.parse(social.reservedTags())).toEqual(
      ["ANN"],
    );
    t += 60_000;
    stats.processRecord(
      {
        info: {
          gameID: "g1",
          start: t,
          duration: 900,
          config: {
            gameType: "Public",
            gameMode: "Free For All",
            gameMap: "Europe",
          },
          players: [
            { clientID: "c0", username: "Ann", persistentID: "u0" },
            { clientID: "c1", username: "Ben", persistentID: "u1" },
          ],
          winner: ["player", "c0"],
        },
      },
      { singleplayerUserId: null },
    );
    const games = ClanGamesResponseSchema.parse(
      social.clanGames("ANN", q()).body,
    );
    expect(games.results[0].clanPlayers).toHaveLength(2);
    expect(games.results[0].result).toBe("victory");
    // userMe player.clans / clanRequests pieces.
    const me = social.meClans(U.Ann.id);
    const shape = UserMeResponseSchema.shape.player.shape;
    expect(shape.clans.safeParse(me.clans).success).toBe(true);
    expect(shape.clanRequests.safeParse(me.clanRequests).success).toBe(true);
  });
});
