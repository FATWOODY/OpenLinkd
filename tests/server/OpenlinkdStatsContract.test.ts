// The shop-api stats answers must parse under the client's own schemas, or
// the profile, history, leaderboard and XP panels drop them silently.
import {
  FfaGameRatingResponseSchema,
  GameXpResponseSchema,
  PlayerProfileSchema,
  ProgressionConfigSchema,
  ProgressSchema,
  PublicPlayerGamesResponseSchema,
  PublicProgressSchema,
  RankedLeaderboardResponseSchema,
} from "@openfront/shared/ApiSchemas";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain JS module
import { openDb } from "../../shop-api/src/db.js";
// @ts-expect-error plain JS module
import { createStats } from "../../shop-api/src/stats.js";

const UID = "11111111-2222-3333-4444-555555555555";
const UID2 = "11111111-2222-3333-4444-666666666666";

function setup() {
  const db = openDb(":memory:");
  const ins = db.prepare(
    "INSERT INTO users(id,public_id,username,username_lc,discriminator,email,email_lc,email_verified_at,pw_hash,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
  );
  ins.run(
    UID,
    "pubAAAA1",
    "Pilot_One",
    "pilot_one",
    "0001",
    "a@x.test",
    "a@x.test",
    1,
    "x",
    Date.now(),
  );
  ins.run(
    UID2,
    "pubBBBB2",
    "Second_Pl",
    "second_pl",
    "0002",
    "b@x.test",
    "b@x.test",
    1,
    "x",
    Date.now(),
  );
  const stats = createStats(db, { log: { warn() {} } });
  const players = [
    { clientID: "c1", username: "Pilot_One", clanTag: null, persistentID: UID },
    {
      clientID: "c2",
      username: "Second_Pl",
      clanTag: "OL",
      persistentID: UID2,
    },
  ];
  for (let i = 0; i < 5; i++) {
    stats.processRecord({
      info: {
        gameID: `gFfa000${i}`,
        start: 1_800_000_000_000 + i * 1e6,
        end: 1_800_000_000_000 + i * 1e6 + 600_000,
        duration: 600,
        config: {
          gameMap: "Europe",
          gameType: "Public",
          gameMode: "Free For All",
          difficulty: "Medium",
          rankedType: "ffa",
          trusted: true,
        },
        players,
        winner: ["player", i % 2 ? "c2" : "c1"],
      },
    });
  }
  stats.processRecord({
    info: {
      gameID: "gTeam0001",
      start: 1_800_010_000_000,
      duration: 30,
      config: {
        gameMap: "Mars",
        gameType: "Private",
        gameMode: "Team",
        playerTeams: 3,
      },
      players: players.map((p, i) => ({ ...p, team: i ? "Blue" : "Red" })),
      winner: ["team", "Blue", "c2"],
    },
  });
  return stats;
}

describe("OPENLINKD stats contract", () => {
  const stats = setup();
  it("profile", () => {
    const p = PlayerProfileSchema.safeParse(
      stats.profile({ id: UID, username: "Pilot_One", created_at: Date.now() }),
    );
    expect(p.success, String(p.error)).toBe(true);
    expect(p.data!.stats.Public?.["Free For All"]?.Medium?.wins).toBe(3n);
  });
  it("history", () => {
    const g = PublicPlayerGamesResponseSchema.safeParse(stats.games(UID, {}));
    expect(g.success, String(g.error)).toBe(true);
    expect(g.data!.results).toHaveLength(6);
  });
  it("leaderboard", () => {
    const l = RankedLeaderboardResponseSchema.safeParse(stats.leaderboard(1));
    expect(l.success, String(l.error)).toBe(true);
    expect(l.data!["1v1"][0].public_id).toBe("pubAAAA1");
  });
  it("xp, progress and config", () => {
    const x = GameXpResponseSchema.safeParse(stats.gameXp(UID, "gFfa0000"));
    expect(x.success, String(x.error)).toBe(true);
    // A 30 s game earns nothing.
    expect(stats.gameXp(UID, "gTeam0001")).toMatchObject({
      gameId: "gTeam0001",
      eligible: false,
      reason: "too_short",
    });
    expect(
      GameXpResponseSchema.safeParse(stats.gameXp(UID, "gTeam0001")).success,
    ).toBe(true);
    expect(ProgressSchema.safeParse(stats.progress(UID)).success).toBe(true);
    const p = stats.progress(UID);
    expect(PublicProgressSchema.safeParse(p).success).toBe(true);
    expect(ProgressionConfigSchema.safeParse(stats.config()).success).toBe(
      true,
    );
  });
  it("ranked board, profile rating and history", () => {
    const l = RankedLeaderboardResponseSchema.parse(stats.leaderboard(1));
    expect(l.ffa).toHaveLength(2);
    expect(l.ffa[0].tier).toMatch(
      /^(Iron|Bronze|Silver|Gold|Platinum|Diamond|Master) (I|II|III)$|^Grandmaster$/,
    );
    expect(l.ffaSeason?.number).toBe(1);
    const p = PlayerProfileSchema.parse(
      stats.profile({ id: UID, username: "Pilot_One", created_at: Date.now() }),
    );
    expect(p.ffaRating?.tier).toBeDefined();
    const h = PublicPlayerGamesResponseSchema.parse(
      stats.games(UID, { filter: "ranked" }),
    );
    expect(h.results).toHaveLength(5);
  });
  it("ffa rating", () => {
    for (const id of ["gFfa0000", "gFfa0004"]) {
      const r = FfaGameRatingResponseSchema.safeParse(
        stats.gameRating(UID, id),
      );
      expect(r.success, String(r.error)).toBe(true);
    }
  });
});
