import { GameEnv } from "@openfront/shared/configuration/Env";
import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyClientToken } from "../../src/server/jwt";
import { ServerEnv } from "../../src/server/ServerEnv";

const GUEST_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("OPENLINKD guest multiplayer tokens", () => {
  it("accepts a persistent-id token in prod when ALLOW_GUEST_MULTIPLAYER is on", async () => {
    vi.spyOn(ServerEnv, "env").mockReturnValue(GameEnv.Prod);
    vi.spyOn(ServerEnv, "allowGuestMultiplayer").mockReturnValue(true);
    const result = await verifyClientToken(GUEST_ID);
    expect(result).toEqual({
      type: "success",
      persistentId: GUEST_ID,
      claims: null,
    });
  });

  it("rejects a persistent-id token in prod when the switch is off", async () => {
    vi.spyOn(ServerEnv, "env").mockReturnValue(GameEnv.Prod);
    vi.spyOn(ServerEnv, "allowGuestMultiplayer").mockReturnValue(false);
    const result = await verifyClientToken(GUEST_ID);
    expect(result).toEqual({
      type: "error",
      message: "persistent ID not allowed in production",
    });
  });

  it("still accepts a persistent-id token in dev without the switch", async () => {
    vi.spyOn(ServerEnv, "env").mockReturnValue(GameEnv.Dev);
    vi.spyOn(ServerEnv, "allowGuestMultiplayer").mockReturnValue(false);
    const result = await verifyClientToken(GUEST_ID);
    expect(result).toEqual({
      type: "success",
      persistentId: GUEST_ID,
      claims: null,
    });
  });
});
