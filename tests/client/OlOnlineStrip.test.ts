import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchOnline,
  formatCountdown,
  playersLabel,
} from "../../src/client/components/OlOnlineStrip";

describe("online strip helpers", () => {
  it("formats a countdown as m:ss and says when it is over", () => {
    expect(formatCountdown(75_000)).toBe("1:15");
    expect(formatCountdown(61_001)).toBe("1:02");
    expect(formatCountdown(9_000)).toBe("0:09");
    expect(formatCountdown(0)).toBe("Starting now");
    expect(formatCountdown(-5)).toBe("Starting now");
  });

  it("pluralises the player count", () => {
    expect(playersLabel(1)).toBe("1 player online");
    expect(playersLabel(0)).toBe("0 players online");
    expect(playersLabel(12)).toBe("12 players online");
  });
});

describe("fetchOnline", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("returns the server's snapshot", async () => {
    const snap = { players: 4, menu: 3, inGame: 1, next: null, serverTime: 5 };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => snap })),
    );
    expect(await fetchOnline()).toEqual(snap);
  });

  it("fails closed on an error, a bad status or a malformed body", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("down");
      }),
    );
    expect(await fetchOnline()).toBeNull();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false })),
    );
    expect(await fetchOnline()).toBeNull();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({ players: "x" }) })),
    );
    expect(await fetchOnline()).toBeNull();
  });
});
