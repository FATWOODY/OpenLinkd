import { afterEach, describe, expect, it } from "vitest";
import { ServerEnv } from "../../src/server/ServerEnv";

// OPENLINKD: API_PUBLIC_BASE is the JWT issuer; API_INTERNAL_BASE is where
// the game server itself reaches the shop API.
const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

describe("OPENLINKD ServerEnv api bases", () => {
  it("uses API_PUBLIC_BASE as issuer and fetch base", () => {
    process.env.DOMAIN = "openlinkd.com";
    process.env.API_PUBLIC_BASE = "https://openlinkd.com/api-shop/";
    delete process.env.API_INTERNAL_BASE;
    expect(ServerEnv.jwtIssuer()).toBe("https://openlinkd.com/api-shop");
    expect(ServerEnv.apiFetchBase()).toBe("https://openlinkd.com/api-shop");
  });

  it("prefers API_INTERNAL_BASE for server-side fetches only", () => {
    process.env.DOMAIN = "openlinkd.com";
    process.env.API_PUBLIC_BASE = "https://openlinkd.com/api-shop";
    process.env.API_INTERNAL_BASE = "http://shop:8080";
    expect(ServerEnv.jwtIssuer()).toBe("https://openlinkd.com/api-shop");
    expect(ServerEnv.apiFetchBase()).toBe("http://shop:8080");
  });
});

describe("OPENLINKD ServerEnv.allowGuestMultiplayer", () => {
  it("is off unless ALLOW_GUEST_MULTIPLAYER is 1, true, or yes", () => {
    delete process.env.ALLOW_GUEST_MULTIPLAYER;
    expect(ServerEnv.allowGuestMultiplayer()).toBe(false);
    process.env.ALLOW_GUEST_MULTIPLAYER = "0";
    expect(ServerEnv.allowGuestMultiplayer()).toBe(false);
    process.env.ALLOW_GUEST_MULTIPLAYER = "true";
    expect(ServerEnv.allowGuestMultiplayer()).toBe(true);
    process.env.ALLOW_GUEST_MULTIPLAYER = "YES";
    expect(ServerEnv.allowGuestMultiplayer()).toBe(true);
    process.env.ALLOW_GUEST_MULTIPLAYER = "1";
    expect(ServerEnv.allowGuestMultiplayer()).toBe(true);
  });
});
