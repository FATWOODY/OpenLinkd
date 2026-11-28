import { LitElement, html, nothing } from "lit";
import { customElement, query, state } from "lit/decorators.js";
import "../../components/ChatBox";
import type { ChatBox } from "../../components/ChatBox";

// OPENLINKD in-game chat (OPE-14). Folded by default to a small corner button
// with an unread count; opens to a small see-through panel. Bottom-left on
// desktop, under the top-left HUD buttons on phones, so it never sits on the
// build bar, control panel or unit bar. Mute stops the unread count and the
// background polling. Not shown in single-player games or replays.
const MUTE_KEY = "ol.ingameChat.muted";

@customElement("ingame-chat")
export class InGameChat extends LitElement {
  @state() private gameID: string | null = null;
  @state() private open = false;
  @state() private unread = 0;
  @state() private muted = false;
  @query("ol-chat-box") private box?: ChatBox;
  private watch: ReturnType<typeof setInterval> | null = null;

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    this.muted = localStorage.getItem(MUTE_KEY) === "1";
  }

  /** Called by the game renderer when a multiplayer match starts. */
  public start(gameID: string) {
    this.gameID = gameID;
    this.open = false;
    this.unread = 0;
    if (this.watch) clearInterval(this.watch);
    // Leaving the match drops the in-game class; fold away and stop.
    this.watch = setInterval(() => {
      if (!document.body.classList.contains("in-game")) this.stop();
    }, 2000);
  }

  public stop() {
    this.gameID = null;
    this.open = false;
    this.unread = 0;
    if (this.watch) clearInterval(this.watch);
    this.watch = null;
  }

  private toggle() {
    this.open = !this.open;
    if (this.open) {
      this.unread = 0;
      this.box?.refresh();
    }
  }

  private toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem(MUTE_KEY, this.muted ? "1" : "0");
    if (this.muted) this.unread = 0;
  }

  private onNew(e: Event) {
    if (this.open || this.muted) return;
    this.unread += (e as CustomEvent<{ count: number }>).detail?.count ?? 1;
  }

  render() {
    if (!this.gameID) return nothing;
    const pollMs = this.open ? 4000 : this.muted ? 0 : 12000;
    return html`<div
      class="ol-ingame-chat fixed z-[900] pointer-events-none left-[calc(env(safe-area-inset-left)+8px)] top-[calc(env(safe-area-inset-top)+50px)] lg:top-auto lg:bottom-[calc(env(safe-area-inset-bottom)+12px)] flex flex-col lg:flex-col-reverse items-start gap-1.5"
    >
      <button
        class="ol-ingame-chat-toggle pointer-events-auto relative w-9 h-9 rounded-lg bg-gray-900/55 hover:bg-gray-900/80 border border-white/10 text-white/80 flex items-center justify-center backdrop-blur-[2px]"
        title=${this.open ? "Hide chat" : "Open chat"}
        aria-label=${this.open ? "Hide chat" : "Open chat"}
        @click=${this.toggle}
      >
        <svg
          viewBox="0 0 24 24"
          class="w-5 h-5"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            d="M8 10h8M8 14h5M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.3A8 8 0 1 1 21 12z"
          />
        </svg>
        ${
          this.muted
            ? html`<span
                class="absolute -bottom-1 -right-1 text-[9px] leading-none px-1 py-0.5 rounded bg-gray-700 text-white/70"
                >off</span
              >`
            : this.unread > 0
              ? html`<span
                  class="ol-ingame-chat-unread absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center"
                  >${this.unread > 99 ? "99+" : this.unread}</span
                >`
              : nothing
        }
      </button>
      <div
        class="ol-ingame-chat-panel pointer-events-auto ${
          this.open ? "block" : "hidden"
        } w-[min(78vw,300px)] lg:w-[320px] rounded-lg bg-gray-900/60 border border-white/10 backdrop-blur-[2px] px-2 py-1.5"
      >
        <div class="flex items-center gap-2 pb-1">
          <span
            class="text-[10px] font-bold uppercase tracking-widest text-white/60"
            >Game chat</span
          >
          <button
            class="ml-auto text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded ${
              this.muted
                ? "bg-amber-500/25 text-amber-200"
                : "bg-white/10 text-white/60"
            } hover:text-white"
            @click=${this.toggleMute}
            title="Mute: no unread count while folded"
          >
            ${this.muted ? "Muted" : "Mute"}
          </button>
          <button
            class="text-white/60 hover:text-white text-sm px-1"
            aria-label="Hide chat"
            @click=${this.toggle}
          >
            ✕
          </button>
        </div>
        <ol-chat-box
          room=${`game:${this.gameID}`}
          variant="game"
          .pollMs=${pollMs}
          @chat-new=${this.onNew}
        ></ol-chat-box>
      </div>
    </div>`;
  }
}
