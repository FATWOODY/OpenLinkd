import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  GUEST_PROMPT_DISMISS_KEY,
  GUEST_PROMPT_QUIET_MS,
  guestPromptQuiet,
  showGuestPrompt,
} from "../../src/client/components/OlGuestPrompt";

describe("guest prompt", () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = "";
  });
  afterEach(() => {
    document.body.innerHTML = "";
    localStorage.clear();
  });

  it("shows the card with sign-up and sign-in, once", async () => {
    showGuestPrompt();
    showGuestPrompt();
    const els = document.querySelectorAll("ol-guest-prompt");
    expect(els).toHaveLength(1);
    await (els[0] as any).updateComplete;
    expect(els[0].textContent).toContain(
      "Save your progress and join the leaderboard",
    );
    expect(els[0].querySelector("[data-guest-prompt-signup]")).not.toBeNull();
    expect(els[0].querySelector("[data-guest-prompt-signin]")).not.toBeNull();
  });

  it("is not a modal: nothing blocks the page behind it", async () => {
    showGuestPrompt();
    const el = document.querySelector("ol-guest-prompt") as any;
    await el.updateComplete;
    const card = el.querySelector("[data-guest-prompt]") as HTMLElement;
    expect(card.getAttribute("aria-modal")).toBeNull();
    expect(el.querySelector(".inset-0")).toBeNull();
  });

  it("dismisses, and stays quiet for a week", async () => {
    showGuestPrompt();
    const el = document.querySelector("ol-guest-prompt") as any;
    await el.updateComplete;
    (el.querySelector("[data-guest-prompt-dismiss]") as HTMLElement).click();
    expect(document.querySelector("ol-guest-prompt")).toBeNull();
    const at = Number(localStorage.getItem(GUEST_PROMPT_DISMISS_KEY));
    expect(at).toBeGreaterThan(0);
    showGuestPrompt();
    expect(document.querySelector("ol-guest-prompt")).toBeNull();
    expect(guestPromptQuiet(localStorage, at + GUEST_PROMPT_QUIET_MS - 1)).toBe(
      true,
    );
    expect(guestPromptQuiet(localStorage, at + GUEST_PROMPT_QUIET_MS + 1)).toBe(
      false,
    );
  });
});
