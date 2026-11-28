import { beforeEach, describe, expect, it, vi } from "vitest";

// Same boundary stubs as tests/UsernameInput.test.ts: the identity bar pulls
// in the whole client bootstrap, so keep the test on the component itself.
vi.mock("../../src/client/Api", () => ({
  getUserMe: vi.fn(async () => false),
  invalidateUserMe: vi.fn(),
}));
vi.mock("../../src/client/ClanApi", () => ({
  checkClanTagOwnership: vi.fn(async (tag: string) => ({ tag, error: null })),
}));
vi.mock("../../src/client/CrazyGamesSDK", () => ({
  crazyGamesSDK: {
    isOnCrazyGames: () => false,
    getUsername: async () => null,
    addAuthListener: () => {},
  },
}));
vi.mock("../../src/client/SteamSDK", () => ({
  steamSDK: { isOnSteam: () => false, getUser: async () => null },
}));
vi.mock("../../src/client/InGameModal", () => ({
  showInGameConfirm: vi.fn(async () => false),
  showInGameAlert: vi.fn(async () => true),
}));
// Echo keys (plus interpolations) so assertions read as i18n keys.
vi.mock("../../src/client/Utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/client/Utils")>()),
  translateText: (key: string, vars?: Record<string, unknown>) =>
    vars ? `${key}:${JSON.stringify(vars)}` : key,
}));

// Side-effect import registers <username-input>; vi.mock is hoisted above it.
import "../../src/client/UsernameInput";
import type { UsernameInput as UsernameInputEl } from "../../src/client/UsernameInput";

async function mount(): Promise<UsernameInputEl> {
  const el = document.createElement("username-input") as UsernameInputEl;
  document.body.appendChild(el);
  await el.updateComplete;
  return el;
}

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = "";
});

const me = (usernameBase: string) => ({
  user: { email: "p@example.test" },
  player: {
    publicId: "pub1",
    username: `${usernameBase}.1234`,
    usernameBase,
    usernameDiscriminator: "1234",
    usernameStatus: "unclaimed",
    flares: [],
    friends: [],
  },
});

describe("OPENLINKD: signed-in players use their account username", () => {
  it("locks the name to the account username and ignores the stored one", async () => {
    localStorage.setItem("username", "SomeoneElse");
    const el = await mount();
    expect(el.getUsername()).toBe("SomeoneElse");

    document.dispatchEvent(
      new CustomEvent("userMeResponse", { detail: me("Pilot_One") }),
    );
    await el.updateComplete;

    expect(el.getUsername()).toBe("Pilot_One");
    expect(el.isVerified()).toBe(false);
    expect(el.canPlay()).toBe(true);
    const chip = el.querySelector("#account-username-locked")!;
    expect(chip.textContent).toContain("Pilot_One");
    // No free-form field and no random-name button while signed in.
    expect(
      el.querySelector('input[aria-label="username.enter_username"]'),
    ).toBeNull();
    expect(el.querySelector('[aria-label="username.random_name"]')).toBeNull();
  });

  it("returns to the free-form name when signed out", async () => {
    localStorage.setItem("username", "GuestName");
    const el = await mount();
    document.dispatchEvent(
      new CustomEvent("userMeResponse", { detail: me("Pilot_One") }),
    );
    await el.updateComplete;
    document.dispatchEvent(new CustomEvent("userMeResponse", { detail: false }));
    await el.updateComplete;
    expect(el.getUsername()).toBe("GuestName");
    expect(el.querySelector("#account-username-locked")).toBeNull();
  });
});
