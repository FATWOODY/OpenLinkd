import { describe, expect, it, vi } from "vitest";

vi.mock("../../src/server/ServerEnv", () => ({
  ServerEnv: { apiFetchBase: () => "http://shop:8080", apiKey: () => "k" },
}));

import {
  JoinUsernameSchema,
  UsernameSchema,
} from "@openfront/engine-api/Schemas";
import { guestSafeUsername, guestVariant } from "../../src/server/AccountNames";

const answer = (body: unknown, ok = true) =>
  vi.fn(async () => ({ ok, json: async () => body }) as unknown as Response);

describe("OPENLINKD guest names", () => {
  it("keeps a free name", async () => {
    const f = answer({ taken: false });
    expect(await guestSafeUsername("AnonOtter3", f)).toBe("AnonOtter3");
    expect(f).toHaveBeenCalledWith(
      "http://shop:8080/internal/username-taken?name=AnonOtter3",
      expect.objectContaining({ headers: { "x-api-key": "k" } }),
    );
  });
  it("suffixes a registered name so a guest cannot wear it", async () => {
    expect(await guestSafeUsername("Pilot_One", answer({ taken: true }))).toBe(
      "Pilot_One guest",
    );
  });
  it("stays within 20 characters and never matches an account name", () => {
    const v = guestVariant("ABCDEFGHIJKLMNOPQRST");
    expect(v.length).toBeLessThanOrEqual(20);
    expect(/^[A-Za-z0-9_]+$/.test(v)).toBe(false);
  });
  it("stays parseable on the wire, so lobby and game updates still decode", () => {
    for (const n of ["Pilot_One", "abc", "ABCDEFGHIJKLMNOPQRST"]) {
      const v = guestVariant(n);
      expect(JoinUsernameSchema.safeParse(v).success).toBe(true);
      expect(UsernameSchema.safeParse(v).success).toBe(true);
    }
  });
  it("fails open when the shop is unreachable", async () => {
    const f = vi.fn(async () => {
      throw new Error("down");
    });
    expect(await guestSafeUsername("Pilot_One", f as never)).toBe("Pilot_One");
    expect(await guestSafeUsername("Pilot_One", answer({}, false))).toBe(
      "Pilot_One",
    );
  });
});
