// OPENLINKD: after a guest wins a game, a small dismissible card offers to
// save their progress with an account. It never blocks play: it is not a
// modal, it sits in a corner, sign-in opens in a new tab so a running game
// is left alone, and a dismissal keeps it quiet for a week.
import { html, LitElement } from "lit";
import { customElement } from "lit/decorators.js";
import { ClientEnv } from "../ClientEnv";

export const GUEST_PROMPT_DISMISS_KEY = "ol.guestPrompt.dismissedAt";
export const GUEST_PROMPT_QUIET_MS = 7 * 24 * 60 * 60 * 1000;
const AUTO_HIDE_MS = 60_000;

export function guestPromptQuiet(
  storage: Pick<Storage, "getItem"> | undefined,
  now = Date.now(),
): boolean {
  try {
    const at = Number(storage?.getItem(GUEST_PROMPT_DISMISS_KEY));
    return Number.isFinite(at) && at > 0 && now - at < GUEST_PROMPT_QUIET_MS;
  } catch {
    return false;
  }
}

/** Shows the prompt once (idempotent), unless the guest dismissed it lately. */
export function showGuestPrompt(): void {
  if (typeof document === "undefined") return;
  if (document.querySelector("ol-guest-prompt")) return;
  if (guestPromptQuiet(globalThis.localStorage)) return;
  document.body.appendChild(document.createElement("ol-guest-prompt"));
}

@customElement("ol-guest-prompt")
export class OlGuestPrompt extends LitElement {
  private timer: ReturnType<typeof setTimeout> | null = null;

  createRenderRoot() {
    return this;
  }

  connectedCallback(): void {
    super.connectedCallback();
    this.timer = setTimeout(() => this.remove(), AUTO_HIDE_MS);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.timer) clearTimeout(this.timer);
  }

  private dismiss = (): void => {
    try {
      globalThis.localStorage?.setItem(
        GUEST_PROMPT_DISMISS_KEY,
        String(Date.now()),
      );
    } catch {
      // Storage can be unavailable (private mode): it simply won't be remembered.
    }
    this.remove();
  };

  private openAccount = (): void => {
    window.open(
      `${ClientEnv.shareOrigin()}/#modal=account`,
      "_blank",
      "noopener",
    );
  };

  render() {
    return html`<div
      data-guest-prompt
      role="dialog"
      aria-label="Save your progress"
      class="fixed bottom-4 left-1/2 -translate-x-1/2 w-[min(92vw,26rem)] rounded-2xl border border-amber-300/40 bg-slate-900/95 p-4 shadow-2xl"
      style="z-index: 10050"
    >
      <button
        type="button"
        data-guest-prompt-dismiss
        class="absolute right-2 top-2 h-7 w-7 rounded-full text-white/60 hover:bg-white/10 hover:text-white"
        aria-label="Dismiss"
        @click=${this.dismiss}
      >
        ×
      </button>
      <p class="pr-6 text-base font-bold text-white">
        Save your progress and join the leaderboard
      </p>
      <p class="mt-1 text-xs text-white/60">
        You are playing as a guest. A free account keeps your stats and ranks
        you on the board. You can keep playing as a guest too.
      </p>
      <div class="mt-3 flex gap-2">
        <button
          type="button"
          data-guest-prompt-signup
          class="flex-1 rounded-lg bg-amber-400 px-3 py-2 text-sm font-bold text-black hover:bg-amber-300"
          @click=${this.openAccount}
        >
          Sign up
        </button>
        <button
          type="button"
          data-guest-prompt-signin
          class="flex-1 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm font-bold text-white hover:bg-white/20"
          @click=${this.openAccount}
        >
          Sign in
        </button>
      </div>
    </div>`;
  }
}
