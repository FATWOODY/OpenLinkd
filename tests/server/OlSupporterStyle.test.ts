// OPENLINKD phase 4: the Supporter lobby name color is set only by the
// lobby's creator, only before start, and only with an active Supporter
// subscription (checked against /users/@me). Display only.
import { GameType } from "@openfront/engine-api/game/GameTypes";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GameServer } from "../../src/server/GameServer";
import * as jwtModule from "../../src/server/jwt";
import { registerSupporterStyleRoute } from "../../src/server/Worker";
import { mockLogger as harnessLogger } from "../util/GameServerHarness";
import { testGameConfig } from "../util/Wire";

vi.mock("../../src/server/Logger", () => ({
  logger: {
    child: () => ({ error: vi.fn(), info: vi.fn(), warn: vi.fn() }),
  },
}));
vi.mock("../../src/server/PollingLoop", () => ({ startPolling: vi.fn() }));

const log = harnessLogger();
const CREATOR = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

function setup(gameType = GameType.Private) {
  let handler!: (req: any, res: any) => Promise<any>;
  const app = {
    post(p: string, h: any) {
      if (p === "/api/game/:id/supporter_style") handler = h;
    },
  };
  const game = new GameServer({
    id: "g1",
    log,
    createdAt: Date.now(),
    gameConfig: testGameConfig({ gameType }),
    creatorPersistentID: CREATOR,
  });
  const gm: any = { game: (id: string) => (id === "g1" ? game : null) };
  registerSupporterStyleRoute({ app: app as any, gm, log: log as any });
  const call = async (body: unknown, who = CREATOR) => {
    vi.spyOn(jwtModule, "verifyClientToken").mockResolvedValue({
      type: "success",
      persistentId: who,
      claims: null,
    } as any);
    const res: any = {
      statusCode: 200,
      body: undefined,
      status(c: number) {
        this.statusCode = c;
        return this;
      },
      json(d: unknown) {
        this.body = d;
        return this;
      },
    };
    await handler(
      {
        headers: { authorization: "Bearer t" },
        params: { id: "g1" },
        body,
      },
      res,
    );
    return res;
  };
  return { game, call };
}

const userMe = (tier: string | null) =>
  vi.spyOn(jwtModule, "getUserMe").mockResolvedValue({
    type: "success",
    response: {
      player: { subscription: tier === null ? null : { tier } },
    },
  } as any);

describe("supporter lobby color route", () => {
  afterEach(() => vi.restoreAllMocks());

  it("lets a supporter host set and clear the color", async () => {
    const { game, call } = setup();
    userMe("supporter");
    expect((await call({ color: "violet" })).statusCode).toBe(200);
    expect(game.supporterColor()).toBe("violet");
    expect(game.gameInfo().supporterColor).toBe("violet");
    expect((await call({ color: null })).statusCode).toBe(200);
    expect(game.supporterColor()).toBeUndefined();
  });

  it("refuses non-supporters, other players, bad colors and public games", async () => {
    const { game, call } = setup();
    userMe(null);
    expect((await call({ color: "gold" })).body).toEqual({
      error: "supporter_required",
    });
    userMe("supporter");
    expect((await call({ color: "gold" }, OTHER)).statusCode).toBe(403);
    expect((await call({ color: "#ff0000" })).statusCode).toBe(400);
    expect(game.supporterColor()).toBeUndefined();
    const pub = setup(GameType.Public);
    expect((await pub.call({ color: "gold" })).statusCode).toBe(409);
  });
});
