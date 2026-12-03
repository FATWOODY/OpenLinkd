// OPENLINKD phase 3: presence heartbeat and lobby invite toasts. Every 60 s
// (and soon after the page moves between menu, lobby and game) a signed-in
// player tells shop-api where they are; the answer carries pending lobby
// invites and the unread count for the bell. Signed out, nothing is sent.
import { html, LitElement, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import { ClientEnv } from "./ClientEnv";
import { derivePresence } from "./OlPresenceState";
import {
  dismissLobbyInvite,
  heartbeat,
  isError,
  type LobbyInvite,
  type Unread,
} from "./OlSocialApi";

export const OL_SOCIAL_EVENT = "ol-social-updated";
export interface OlSocialSnapshot {
  invites: LobbyInvite[];
  unread: Unread | null;
}
let latest: OlSocialSnapshot = { invites: [], unread: null };
export const latestSocial = (): OlSocialSnapshot => latest;

let started = false;
let lastKey = "";
let lastSent = 0;
let inFlight = false;

function publish(s: OlSocialSnapshot): void {
  latest = s;
  window.dispatchEvent(
    new CustomEvent<OlSocialSnapshot>(OL_SOCIAL_EVENT, { detail: s }),
  );
}

export async function sendHeartbeat(force = false): Promise<void> {
  if (inFlight || document.hidden) return;
  const p = derivePresence(
    window.location.pathname,
    document.body.classList.contains("in-game"),
  );
  const key = `${p.status}:${p.lobbyId ?? ""}`;
  const now = Date.now();
  if (!force && key === lastKey && now - lastSent < 60_000) return;
  if (now - lastSent < 12_000) return;
  inFlight = true;
  lastSent = now;
  try {
    const r = await heartbeat(p.status, p.lobbyId);
    if (isError(r)) {
      if (r.status === 401) publish({ invites: [], unread: null });
      return;
    }
    lastKey = key;
    publish({ invites: r.invites, unread: r.unread });
  } finally {
    inFlight = false;
  }
}

export function startPresence(): void {
  if (started) return;
  started = true;
  if (!document.querySelector("ol-invite-toasts")) {
    document.body.appendChild(document.createElement("ol-invite-toasts"));
  }
  // Cheap local check every 5 s; a request only when the state changed (at
  // most every 12 s) or a minute passed.
  window.setInterval(() => void sendHeartbeat(), 5_000);
  document.addEventListener("visibilitychange", () => void sendHeartbeat());
  document.addEventListener("userMeResponse", () => {
    lastSent = 0;
    void sendHeartbeat(true);
  });
}

/** Re-send now (after an invite was answered, a friend added, and so on). */
export function refreshSocial(): void {
  lastSent = 0;
  void sendHeartbeat(true);
}

@customElement("ol-invite-toasts")
export class OlInviteToasts extends LitElement {
  @state() private invites: LobbyInvite[] = [];
  @state() private hidden_ = new Set<number>();
  createRenderRoot() {
    return this;
  }
  private onUpdate = (e: Event) => {
    this.invites = (e as CustomEvent<OlSocialSnapshot>).detail.invites;
  };
  private rerender = () => this.requestUpdate();
  connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener(OL_SOCIAL_EVENT, this.onUpdate);
    document.addEventListener("game-starting", this.rerender);
    document.addEventListener("menu-restored", this.rerender);
    this.invites = latest.invites;
  }
  disconnectedCallback(): void {
    window.removeEventListener(OL_SOCIAL_EVENT, this.onUpdate);
    document.removeEventListener("game-starting", this.rerender);
    document.removeEventListener("menu-restored", this.rerender);
    super.disconnectedCallback();
  }
  private async dismiss(inv: LobbyInvite) {
    this.hidden_ = new Set([...this.hidden_, inv.id]);
    await dismissLobbyInvite(inv.id);
  }
  private async join(inv: LobbyInvite) {
    await this.dismiss(inv);
    window.location.assign(ClientEnv.gamePath(inv.gameId));
  }
  render() {
    if (document.body.classList.contains("in-game")) return nothing;
    const here = derivePresence(window.location.pathname, false).lobbyId;
    const shown = this.invites
      .filter((i) => !this.hidden_.has(i.id) && i.gameId !== here)
      .slice(0, 3);
    if (shown.length === 0) return nothing;
    return html`<div
      class="fixed bottom-4 right-4 z-[10001] flex flex-col gap-2 w-[min(22rem,calc(100vw-2rem))]"
      role="status"
      aria-live="polite"
    >
      ${shown.map(
        (inv) =>
          html`<div
            data-lobby-invite
            class="rounded-xl border border-sky-400/40 bg-zinc-900/95 shadow-xl p-3 flex items-center gap-3 backdrop-blur"
          >
            <div class="min-w-0 flex-1">
              <div class="text-xs text-white/50">Lobby invite</div>
              <div class="text-sm font-semibold text-white truncate">
                ${inv.from.username ?? inv.from.publicId} invited you to their
                lobby
              </div>
            </div>
            <button
              class="px-3 py-1.5 text-xs font-bold uppercase rounded-lg bg-sky-600 hover:bg-sky-500 text-white"
              @click=${() => void this.join(inv)}
            >
              Join
            </button>
            <button
              class="px-2 py-1.5 text-xs font-bold rounded-lg bg-white/10 hover:bg-white/20 text-white/70"
              aria-label="Dismiss invite"
              @click=${() => void this.dismiss(inv)}
            >
              ✕
            </button>
          </div>`,
      )}
    </div>`;
  }
}
