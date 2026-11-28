import { afterEach, describe, expect, it, vi } from "vitest";

// OPENLINKD: BOOTSTRAP_CONFIG.apiBase points the client at the self-hosted
// shop API and turns on the self-hosted shop behaviour.
const env = vi.hoisted(() => ({ apiBase: undefined as string | undefined }));
vi.mock("../../src/client/ClientEnv", () => ({
  ClientEnv: {
    jwtAudience: () => "openlinkd.com",
    apiBase: () => env.apiBase,
  },
}));

import { getApiBase, selfHostedShop } from "../../src/client/ApiBase";

afterEach(() => {
  env.apiBase = undefined;
});

describe("OPENLINKD api base", () => {
  it("keeps https://api.<audience> without an override", () => {
    expect(getApiBase()).toBe("https://api.openlinkd.com");
    expect(selfHostedShop()).toBe(false);
  });

  it("uses the page's apiBase and enables the self-hosted shop", () => {
    env.apiBase = "https://openlinkd.com/api-shop";
    expect(getApiBase()).toBe("https://openlinkd.com/api-shop");
    expect(selfHostedShop()).toBe(true);
  });
});
