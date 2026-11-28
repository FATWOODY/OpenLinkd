import { LitElement, html, nothing } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { getApiBase } from "../ApiBase";
import { getAuthHeader, peekAuthHeader } from "../Auth";

// OPENLINKD chat (OPE-14). One component for the three chats: the homepage
// shoutbox (room "home"), the pre-game lobby shoutbox ("lobby:<gameID>") and
// the in-game chat ("game:<gameID>", inside <ingame-chat>). Messages live in
// the shop API (shop-api/src/chat.js), which filters links and profanity and
// rate limits; text is rendered by Lit, so it is always HTML-escaped.
export interface ChatMessage {
  id: number;
  user: string;
  publicId: string | null;
  text: string;
  at: number;
}
interface ChatMe {
  signedIn: boolean;
  canPost: boolean;
  isAdmin: boolean;
}
const MAX_LEN = 200;
const COOLDOWN_MS = 5000;
const NAME_COLORS = [
  "text-emerald-300",
  "text-amber-300",
  "text-sky-300",
  "text-rose-300",
  "text-violet-300",
  "text-lime-300",
  "text-orange-300",
  "text-teal-300",
];
function nameColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return NAME_COLORS[Math.abs(h) % NAME_COLORS.length];
}
function clock(at: number): string {
  try {
    return new Date(at).toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

@customElement("ol-chat-box")
export class ChatBox extends LitElement {
  @property({ type: String }) room = "";
  @property({ type: String }) variant: "home" | "lobby" | "game" = "home";
  /** Poll interval; 0 stops polling. */
  @property({ type: Number }) pollMs = 5000;
  @state() private messages: ChatMessage[] = [];
  @state() private me: ChatMe = {
    signedIn: false,
    canPost: false,
    isAdmin: false,
  };
  @state() private draft = "";
  @state() private notice = "";
  @state() private sending = false;
  @state() private loaded = false;
  @query(".ol-chat-list") private list?: HTMLElement;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastId = 0;
  private loadedRoom = "";
  private cooldownUntil = 0;
  private wasSignedIn = false;
  private inFlight = false;

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    document.addEventListener("userMeResponse", this.onUserMe);
    this.schedule(0);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener("userMeResponse", this.onUserMe);
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  updated(changed: Map<string, unknown>) {
    if (changed.has("room") && this.room !== this.loadedRoom) {
      this.messages = [];
      this.lastId = 0;
      this.loaded = false;
      this.schedule(0);
    }
    if (changed.has("pollMs") && this.pollMs > 0) this.schedule(0);
  }

  private onUserMe = () => {
    this.lastId = 0;
    this.loadedRoom = "";
    this.schedule(0);
  };

  private schedule(ms: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.isConnected || !this.room) return;
    this.timer = setTimeout(() => void this.poll(), ms);
  }

  /** Reloads now (used when the in-game panel opens). */
  public refresh() {
    this.schedule(0);
  }

  private async authHeader(): Promise<string> {
    const peek = peekAuthHeader();
    if (peek) return peek;
    // Only ask the auth layer (which may refresh) at first load or when the
    // viewer was signed in; a guest's polls stay free of auth calls.
    if (!this.loaded || this.wasSignedIn) {
      try {
        return await getAuthHeader();
      } catch {
        return "";
      }
    }
    return "";
  }

  private async poll() {
    if (this.inFlight) return;
    const room = this.room;
    const hidden = document.hidden;
    if (!hidden) {
      this.inFlight = true;
      try {
        const auth = await this.authHeader();
        const after = this.loadedRoom === room ? this.lastId : 0;
        const res = await fetch(
          `${getApiBase()}/chat/messages?room=${encodeURIComponent(room)}&after=${after}`,
          { headers: auth ? { Authorization: auth } : {} },
        );
        if (res.ok && room === this.room) {
          const body = await res.json();
          this.apply(room, this.loadedRoom === room, body);
        }
      } catch {
        // Offline or the API restarting: try again next tick.
      } finally {
        this.inFlight = false;
      }
    }
    if (this.pollMs > 0) this.schedule(hidden ? this.pollMs * 3 : this.pollMs);
  }

  private apply(
    room: string,
    incremental: boolean,
    body: { messages: ChatMessage[]; deleted: number[]; me: ChatMe },
  ) {
    const atBottom = this.isNearBottom();
    const deleted = new Set(body.deleted ?? []);
    const base =
      !incremental ? [] : this.messages.filter((m) => !deleted.has(m.id));
    const fresh = (body.messages ?? []).filter((m) => !deleted.has(m.id));
    const added = !incremental ? 0 : fresh.length;
    this.messages = [...base, ...fresh].slice(-50);
    this.lastId = Math.max(this.lastId, ...this.messages.map((m) => m.id), 0);
    this.loadedRoom = room;
    this.me = body.me ?? this.me;
    this.wasSignedIn = this.me.signedIn;
    this.loaded = true;
    if (added > 0) {
      this.dispatchEvent(
        new CustomEvent("chat-new", {
          detail: { count: added },
          bubbles: true,
          composed: true,
        }),
      );
    }
    if (atBottom || !incremental) void this.scrollToBottom();
  }

  private isNearBottom(): boolean {
    const l = this.list;
    if (!l) return true;
    return l.scrollHeight - l.scrollTop - l.clientHeight < 40;
  }

  private async scrollToBottom() {
    await this.updateComplete;
    const l = this.list;
    if (l) l.scrollTop = l.scrollHeight;
  }

  private async send(e?: Event) {
    e?.preventDefault();
    const text = this.draft.trim();
    if (!text || this.sending) return;
    const wait = this.cooldownUntil - Date.now();
    if (wait > 0) {
      this.flash(`Wait ${Math.ceil(wait / 1000)} s between messages`);
      return;
    }
    this.sending = true;
    try {
      const auth = await getAuthHeader().catch(() => "");
      if (!auth) {
        this.flash("Sign in to chat");
        return;
      }
      const res = await fetch(`${getApiBase()}/chat/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: auth },
        body: JSON.stringify({ room: this.room, text }),
      });
      if (res.status === 201) {
        this.draft = "";
        this.cooldownUntil = Date.now() + COOLDOWN_MS;
        this.schedule(0);
      } else if (res.status === 429) {
        this.flash("Slow down: 1 message every 5 s");
      } else if (res.status === 401 || res.status === 403) {
        this.flash("Sign in with a verified account to chat");
      } else {
        this.flash("Message not sent");
      }
    } catch {
      this.flash("Message not sent");
    } finally {
      this.sending = false;
    }
  }

  private flash(msg: string) {
    this.notice = msg;
    setTimeout(() => {
      if (this.notice === msg) this.notice = "";
    }, 3000);
  }

  private async deleteMessage(id: number) {
    const auth = await getAuthHeader().catch(() => "");
    if (!auth) return;
    const res = await fetch(`${getApiBase()}/chat/delete`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: auth },
      body: JSON.stringify({ id }),
    }).catch(() => null);
    if (res?.ok) this.messages = this.messages.filter((m) => m.id !== id);
    else this.flash("Could not delete");
  }

  private onKey(e: KeyboardEvent) {
    // Keep game hotkeys from firing while typing in the in-game chat.
    e.stopPropagation();
    if (e.key === "Enter" && !e.shiftKey) void this.send(e);
  }

  private openSignIn() {
    (window as { showPage?: (p: string) => void }).showPage?.("page-account");
  }

  private renderMessage(m: ChatMessage) {
    const game = this.variant === "game";
    return html`<div
      class="group flex items-start gap-1.5 ${
        game ? "text-[12px] leading-snug" : "text-[13px] leading-snug"
      } break-words"
      data-chat-id=${m.id}
    >
      <span class="shrink-0 text-[10px] text-white/35 pt-[2px] tabular-nums"
        >${clock(m.at)}</span
      >
      <span class="min-w-0"
        ><span class="font-bold ${nameColor(m.user)}">${m.user}</span
        ><span class="text-white/40">: </span
        ><span class="text-white/90">${m.text}</span></span
      >
      ${
        this.me.isAdmin
          ? html`<button
              class="ml-auto shrink-0 px-1 text-red-300/70 hover:text-red-300 text-xs"
              title="Delete message"
              aria-label="Delete message"
              @click=${() => void this.deleteMessage(m.id)}
            >
              ✕
            </button>`
          : nothing
      }
    </div>`;
  }

  private renderInput() {
    if (!this.loaded) return nothing;
    if (!this.me.signedIn || !this.me.canPost) {
      const label =
        this.variant === "home"
          ? "Sign in to post in the shoutbox"
          : "Sign in to chat";
      return html`<div class="pt-1.5 text-[12px] text-white/50">
        ${
          this.variant === "game"
            ? label
            : html`<button
                class="underline decoration-dotted hover:text-white"
                @click=${this.openSignIn}
              >
                ${label}
              </button>`
        }
      </div>`;
    }
    const left = MAX_LEN - this.draft.length;
    return html`<form
      class="flex items-center gap-1.5 pt-1.5"
      @submit=${this.send}
    >
      <input
        class="ol-chat-input min-w-0 flex-1 rounded-md bg-black/40 border border-white/10 px-2 ${
          this.variant === "game" ? "py-1 text-[12px]" : "py-1.5 text-[13px]"
        } text-white placeholder-white/35 focus:outline-none focus:border-emerald-400/60"
        type="text"
        maxlength=${MAX_LEN}
        placeholder=${
          this.variant === "home"
            ? "Say something to everyone..."
            : this.variant === "lobby"
              ? "Chat with this lobby..."
              : "Message players in this game..."
        }
        .value=${this.draft}
        @input=${(e: Event) =>
          (this.draft = (e.target as HTMLInputElement).value)}
        @keydown=${this.onKey}
        @keyup=${(e: Event) => e.stopPropagation()}
        @keypress=${(e: Event) => e.stopPropagation()}
        aria-label="Chat message"
      />
      ${
        left <= 40
          ? html`<span class="text-[10px] text-white/40 tabular-nums"
              >${left}</span
            >`
          : nothing
      }
      <button
        type="submit"
        class="shrink-0 rounded-md bg-emerald-600/80 hover:bg-emerald-500 disabled:opacity-40 px-2.5 ${
          this.variant === "game" ? "py-1 text-[11px]" : "py-1.5 text-[12px]"
        } font-bold uppercase tracking-wider text-white"
        ?disabled=${this.sending || !this.draft.trim()}
      >
        Send
      </button>
    </form>`;
  }

  render() {
    const h =
      this.variant === "home"
        ? "h-[104px] sm:h-[120px]"
        : this.variant === "lobby"
          ? "h-[120px]"
          : "h-[132px] sm:h-[160px]";
    return html`<div class="ol-chat flex flex-col">
      <div
        class="ol-chat-list ${h} overflow-y-auto custom-scrollbar pr-1 space-y-0.5"
      >
        ${
          this.loaded && this.messages.length === 0
            ? html`<div class="text-[12px] text-white/35 italic pt-1">
                ${
                  this.variant === "home"
                    ? "No shouts yet. Say hi!"
                    : "No messages yet."
                }
              </div>`
            : this.messages.map((m) => this.renderMessage(m))
        }
      </div>
      ${
        this.notice
          ? html`<div class="pt-1 text-[11px] text-amber-300">
              ${this.notice}
            </div>`
          : nothing
      }
      ${this.renderInput()}
    </div>`;
  }
}
