// OPENLINKD: the home screen's live strip. "Players online" is the visitors on
// the home screen plus the clients connected to games, counted by the game
// workers and summed by the master (GET /api/online). The countdown is the
// soonest scheduled public lobby (Free For All or Teams) against the server's
// clock. Nothing here is estimated: when the server can't be reached the
// numbers are simply left out.
import { html, LitElement } from "lit";
import { customElement, state } from "lit/decorators.js";
import { ClientEnv } from "../ClientEnv";
import { copyToClipboard, showToast } from "../Utils";

export interface OnlineSnapshot {
  players: number;
  menu: number;
  inGame: number;
  next: { startsAt: number; type: string; gameID: string } | null;
  serverTime: number;
}

export async function fetchOnline(): Promise<OnlineSnapshot | null> {
  try {
    const res = await fetch("/api/online", {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return null;
    const j = (await res.json()) as Partial<OnlineSnapshot>;
    if (typeof j.players !== "number" || typeof j.serverTime !== "number") {
      return null;
    }
    return j as OnlineSnapshot;
  } catch {
    return null;
  }
}

const MODE_LABEL: Record<string, string> = {
  ffa: "Free For All",
  team: "Teams",
};

/** m:ss for a countdown in ms; "Starting now" once it is over. */
export function formatCountdown(ms: number): string {
  if (ms <= 0) return "Starting now";
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function playersLabel(n: number): string {
  return `${n} ${n === 1 ? "player" : "players"} online`;
}

@customElement("ol-online-strip")
export class OlOnlineStrip extends LitElement {
  @state() private snap: OnlineSnapshot | null = null;
  @state() private now = Date.now();
  private offset = 0;
  private poll: ReturnType<typeof setInterval> | null = null;
  private tick: ReturnType<typeof setInterval> | null = null;

  createRenderRoot() {
    return this;
  }

  connectedCallback(): void {
    super.connectedCallback();
    const load = () =>
      void fetchOnline().then((s) => {
        this.snap = s;
        if (s) this.offset = s.serverTime - Date.now();
      });
    load();
    this.poll = setInterval(load, 15_000);
    this.tick = setInterval(() => (this.now = Date.now()), 1000);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.poll) clearInterval(this.poll);
    if (this.tick) clearInterval(this.tick);
  }

  private async invite(): Promise<void> {
    const url = ClientEnv.shareOrigin();
    const text = "Play OPENLINKD with me. It's a free strategy game.";
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: "OPENLINKD", text, url });
        return;
      }
    } catch (e) {
      // The player closed the share sheet: nothing to do.
      if ((e as { name?: string }).name === "AbortError") return;
    }
    try {
      await copyToClipboard(url);
      showToast("Invite link copied. Send it to a friend.", "green");
    } catch {
      showToast("Could not copy the link", "red");
    }
  }

  render() {
    const s = this.snap;
    const next = s?.next ?? null;
    const left = next ? next.startsAt - (this.now + this.offset) : null;
    return html`<div
      class="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2"
      data-online-strip
    >
      ${
        s
          ? html`<span class="flex items-center gap-2 text-sm text-white">
                <span
                  class="inline-block h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]"
                ></span>
                <b data-online-count>${playersLabel(s.players)}</b>
              </span>
              <span class="text-sm text-white/80" data-online-next>
                ${
                  left === null
                    ? "No public lobby is counting down yet"
                    : html`Next public lobby
                        (${MODE_LABEL[next?.type ?? ""] ?? "Public"}):
                        <b class="tabular-nums text-white"
                          >${formatCountdown(left)}</b
                        >`
                }
              </span>`
          : html`<span class="text-sm text-white/70"
              >Live player count unavailable right now</span
            >`
      }
      <span class="flex-1"></span>
      <button
        type="button"
        data-invite-home
        class="shrink-0 rounded-lg border border-amber-200/70 bg-gradient-to-t from-amber-600 to-amber-400 px-4 py-2 text-sm font-extrabold uppercase tracking-wider text-black shadow-[0_0_14px_rgba(251,191,36,0.45)] hover:from-amber-500 hover:to-amber-300"
        @click=${() => void this.invite()}
      >
        Invite friends
      </button>
    </div>`;
  }
}
