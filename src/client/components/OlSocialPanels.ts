// OPENLINKD phase 3 panels: invite friends from a lobby, the clan create
// form and clan invites (Clans > My clan), and the clan leaderboard.
import type { FriendEntry } from "@openfront/shared/ApiSchemas";
import { html, LitElement, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { fetchFriends } from "../FriendsApi";
import { refreshSocial } from "../OlPresence";
import { presenceDot, presenceLabel } from "../OlPresenceState";
import {
  answerClanInvite,
  type ClanBoard,
  type ClanInvite,
  createClan,
  fetchClanBoard,
  fetchClanInvites,
  inviteToClan,
  isError,
  sendLobbyInvite,
} from "../OlSocialApi";
import { shareGame } from "../utilities/ShareGame";
import { showToast } from "../Utils";

const btn =
  "px-3 py-1.5 text-xs font-bold uppercase tracking-wider rounded-lg transition-colors disabled:opacity-50 disabled:pointer-events-none";
const input =
  "px-3 py-2 bg-white/5 border border-white/10 rounded-lg text-white text-sm placeholder-white/30 focus:outline-none focus:ring-2 focus:ring-malibu-blue/50";

type Presence = { status: keyof typeof presenceLabel; lobbyId: string | null };
const presenceOf = (f: FriendEntry): Presence =>
  ((f as FriendEntry & { presence?: Presence }).presence ?? {
    status: "offline",
    lobbyId: null,
  }) as Presence;

/** Lobby modals: invite an online friend with one click (the link itself is the copy button). */
@customElement("ol-invite-friends")
export class OlInviteFriends extends LitElement {
  @property({ type: String }) gameId = "";
  @state() private friends: FriendEntry[] | null = null;
  @state() private sent = new Set<string>();
  @state() private open = false;
  createRenderRoot() {
    return this;
  }
  private async load() {
    const r = await fetchFriends(1, 100);
    this.friends = r ? r.results : [];
  }
  private async toggle() {
    this.open = !this.open;
    if (this.open) await this.load();
  }
  private async invite(f: FriendEntry) {
    const r = await sendLobbyInvite(f.publicId, this.gameId);
    if (isError(r)) return showToast(r.error, "red");
    this.sent = new Set([...this.sent, f.publicId]);
    showToast(`Invite sent to ${f.username ?? f.publicId}`, "green");
  }
  render() {
    if (!this.gameId) return nothing;
    const list = (this.friends ?? []).filter(
      (f) => presenceOf(f).status !== "offline",
    );
    return html`<div
      class="rounded-xl border border-amber-300/50 bg-amber-400/10 p-4 space-y-3 shadow-[0_0_18px_rgba(251,191,36,0.15)]"
      data-ol-invite-friends
    >
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-lg font-extrabold text-white flex-1"
          >Invite friends</span
        >
        <button
          class="px-4 py-2 text-sm font-extrabold uppercase tracking-wider rounded-lg border border-amber-200/70 bg-gradient-to-t from-amber-600 to-amber-400 text-black hover:from-amber-500 hover:to-amber-300"
          data-ol-invite-copy
          @click=${() => void shareGame(this.gameId)}
        >
          Copy invite link
        </button>
        <button
          class="${btn} bg-sky-600 hover:bg-sky-500 text-white"
          @click=${() => void this.toggle()}
        >
          ${this.open ? "Hide friends" : "Online friends"}
        </button>
      </div>
      ${
        this.open
          ? this.friends === null
            ? html`<p class="text-xs text-white/50">Loading friends...</p>`
            : list.length === 0
              ? html`<p class="text-xs text-white/50">
                  No friends online right now. Copy the lobby link instead.
                </p>`
              : html`<div class="space-y-1.5 max-h-48 overflow-y-auto">
                  ${list.map((f) => {
                    const p = presenceOf(f);
                    const here =
                      p.status === "lobby" && p.lobbyId === this.gameId;
                    return html`<div
                      class="flex items-center gap-2 rounded-lg bg-white/5 px-2 py-1.5"
                    >
                      <span
                        class="w-2 h-2 rounded-full ${presenceDot[p.status]}"
                      ></span>
                      <span class="text-sm text-white truncate flex-1"
                        >${f.username ?? f.publicId}</span
                      >
                      <span class="text-[10px] text-white/40"
                        >${here ? "In this lobby" : presenceLabel[p.status]}</span
                      >
                      <button
                        class="${btn} bg-sky-600 hover:bg-sky-500 text-white"
                        ?disabled=${here || this.sent.has(f.publicId)}
                        @click=${() => void this.invite(f)}
                      >
                        ${this.sent.has(f.publicId) ? "Sent" : "Invite"}
                      </button>
                    </div>`;
                  })}
                </div>`
          : nothing
      }
    </div>`;
  }
}

/** Clans > My clan: pending invites, the create form, and invite-by-username for leaders and officers. */
@customElement("ol-clan-extras")
export class OlClanExtras extends LitElement {
  @property({ type: String }) clanTag = "";
  @property({ type: String }) role = "";
  @state() private invites: ClanInvite[] = [];
  @state() private showCreate = false;
  @state() private busy = false;
  @state() private tag = "";
  @state() private name = "";
  @state() private description = "";
  @state() private isOpen = true;
  @state() private inviteName = "";
  createRenderRoot() {
    return this;
  }
  connectedCallback(): void {
    super.connectedCallback();
    void this.loadInvites();
  }
  private async loadInvites() {
    const r = await fetchClanInvites();
    this.invites = isError(r) ? [] : r.results;
  }
  private changed() {
    this.dispatchEvent(
      new CustomEvent("ol-clans-changed", { bubbles: true, composed: true }),
    );
    refreshSocial();
  }
  private async answer(inv: ClanInvite, accept: boolean) {
    this.busy = true;
    const r = await answerClanInvite(inv.tag, accept);
    this.busy = false;
    if (isError(r)) return showToast(r.error, "red");
    showToast(
      accept ? `You joined [${inv.tag}] ${inv.name}` : "Invite declined",
      "green",
    );
    await this.loadInvites();
    this.changed();
  }
  private async create(e: Event) {
    e.preventDefault();
    this.busy = true;
    const r = await createClan({
      tag: this.tag.trim(),
      name: this.name.trim(),
      description: this.description.trim(),
      isOpen: this.isOpen,
    });
    this.busy = false;
    if (isError(r)) return showToast(r.error, "red");
    showToast(`Clan [${r.tag}] created`, "green");
    this.showCreate = false;
    this.changed();
  }
  private async invite(e: Event) {
    e.preventDefault();
    const name = this.inviteName.trim();
    if (!name) return;
    this.busy = true;
    const r = await inviteToClan(this.clanTag, name);
    this.busy = false;
    if (isError(r))
      return showToast(
        r.status === 404 ? "No player with that name." : r.error,
        "red",
      );
    showToast(`Invited ${r.username}`, "green");
    this.inviteName = "";
  }
  private renderInvites() {
    if (this.invites.length === 0 || this.clanTag) return nothing;
    return html`<div
      class="rounded-xl border border-sky-400/30 bg-sky-500/10 p-4 space-y-2"
      data-ol-clan-invites
    >
      <div class="text-sm font-bold text-sky-300">Clan invites</div>
      ${this.invites.map(
        (inv) =>
          html`<div
            class="flex flex-wrap items-center gap-2 rounded-lg bg-white/5 px-3 py-2"
          >
            <span class="text-sm text-white flex-1 min-w-0 truncate">
              <b>[${inv.tag}]</b> ${inv.name}
              <span class="text-white/40 text-xs">
                ${inv.memberCount}
                members${inv.invitedBy ? `, invited by ${inv.invitedBy}` : ""}
              </span>
            </span>
            <button
              class="${btn} bg-green-600 hover:bg-green-500 text-white"
              ?disabled=${this.busy}
              @click=${() => void this.answer(inv, true)}
            >
              Join
            </button>
            <button
              class="${btn} bg-white/10 hover:bg-white/20 text-white/70"
              ?disabled=${this.busy}
              @click=${() => void this.answer(inv, false)}
            >
              Decline
            </button>
          </div>`,
      )}
    </div>`;
  }
  private renderCreate() {
    if (this.clanTag) return nothing;
    if (!this.showCreate) {
      return html`<button
        class="${btn} w-full py-3 bg-white/10 hover:bg-white/15 text-white border border-white/10"
        @click=${() => (this.showCreate = true)}
      >
        Create a clan
      </button>`;
    }
    return html`<form
      class="rounded-xl border border-white/10 bg-white/5 p-4 space-y-3"
      data-ol-clan-create
      @submit=${(e: Event) => void this.create(e)}
    >
      <div class="text-sm font-bold text-white">Create a clan</div>
      <div class="flex flex-col sm:flex-row gap-2">
        <input
          class="${input} sm:w-28 uppercase"
          placeholder="Tag"
          maxlength="5"
          required
          .value=${this.tag}
          @input=${(e: Event) => (this.tag = (e.target as HTMLInputElement).value.replace(/[^A-Za-z0-9]/g, ""))}
        />
        <input
          class="${input} flex-1"
          placeholder="Clan name"
          maxlength="35"
          required
          .value=${this.name}
          @input=${(e: Event) => (this.name = (e.target as HTMLInputElement).value)}
        />
      </div>
      <textarea
        class="${input} w-full"
        rows="2"
        maxlength="200"
        placeholder="Description (optional)"
        .value=${this.description}
        @input=${(e: Event) => (this.description = (e.target as HTMLTextAreaElement).value)}
      ></textarea>
      <label class="flex items-center gap-2 text-sm text-white/70">
        <input
          type="checkbox"
          .checked=${this.isOpen}
          @change=${(e: Event) => (this.isOpen = (e.target as HTMLInputElement).checked)}
        />
        Anyone can join (otherwise players request to join)
      </label>
      <p class="text-[11px] text-white/40">
        Tag: 2 to 5 letters or numbers, shown next to members' names. Name: 3 to
        35 characters. One clan per player.
      </p>
      <div class="flex gap-2 justify-end">
        <button
          type="button"
          class="${btn} bg-white/10 hover:bg-white/20 text-white/70"
          @click=${() => (this.showCreate = false)}
        >
          Cancel
        </button>
        <button
          type="submit"
          class="${btn} bg-malibu-blue hover:bg-aquarius text-white"
          ?disabled=${this.busy || this.tag.length < 2 || this.name.trim().length < 3}
        >
          Create
        </button>
      </div>
    </form>`;
  }
  private renderInviteBox() {
    if (!this.clanTag || (this.role !== "leader" && this.role !== "officer"))
      return nothing;
    return html`<form
      class="rounded-xl border border-white/10 bg-white/5 p-4 space-y-2"
      data-ol-clan-invite
      @submit=${(e: Event) => void this.invite(e)}
    >
      <div class="text-sm font-bold text-white">
        Invite a player to [${this.clanTag}]
      </div>
      <div class="flex gap-2">
        <input
          class="${input} flex-1"
          placeholder="Username"
          maxlength="20"
          .value=${this.inviteName}
          @input=${(e: Event) => (this.inviteName = (e.target as HTMLInputElement).value)}
        />
        <button
          type="submit"
          class="${btn} bg-malibu-blue hover:bg-aquarius text-white"
          ?disabled=${this.busy || !this.inviteName.trim()}
        >
          Invite
        </button>
      </div>
      <p class="text-[11px] text-white/40">
        Invites last 7 days and skip the join request.
      </p>
    </form>`;
  }
  render() {
    return html`<div class="space-y-3">
      ${this.renderInvites()} ${this.renderInviteBox()} ${this.renderCreate()}
    </div>`;
  }
}

/** Clan leaderboard: members' Caps this season and lifetime wins, verified games only. */
@customElement("ol-clan-board")
export class OlClanBoard extends LitElement {
  @state() private data: ClanBoard | null | undefined = undefined;
  createRenderRoot() {
    return this;
  }
  connectedCallback(): void {
    super.connectedCallback();
    void fetchClanBoard().then((r) => (this.data = isError(r) ? null : r));
  }
  private select(tag: string) {
    this.dispatchEvent(
      new CustomEvent("clan-select", {
        detail: { tag },
        bubbles: true,
        composed: true,
      }),
    );
  }
  render() {
    if (this.data === undefined)
      return html`<p class="text-sm text-white/50 p-4">
        Loading clan leaderboard...
      </p>`;
    if (this.data === null)
      return html`<p class="text-sm text-white/50 p-4">
        Could not load the clan leaderboard.
      </p>`;
    const d = this.data;
    return html`<div class="space-y-3" data-ol-clan-board>
      <p class="text-xs text-white/50">
        ${d.seasonName}: Caps members earned this season, then lifetime wins.
        Verified public and private games only.
      </p>
      ${
        d.clans.length === 0
          ? html`<p class="text-sm text-white/50 py-6 text-center">
              No clans yet. Create the first one in My clans.
            </p>`
          : html`<div class="rounded-xl border border-white/10 overflow-hidden">
              <div
                class="grid grid-cols-[2.5rem_1fr_4rem_5rem_4rem] gap-2 px-3 py-2 bg-white/5 text-[10px] font-bold uppercase tracking-wider text-white/45"
              >
                <span>#</span><span>Clan</span
                ><span class="text-right">Members</span
                ><span class="text-right">Season Caps</span
                ><span class="text-right">Wins</span>
              </div>
              ${d.clans.map(
                (c) =>
                  html`<button
                    class="w-full grid grid-cols-[2.5rem_1fr_4rem_5rem_4rem] gap-2 px-3 py-2 text-left text-sm text-white border-t border-white/5 hover:bg-white/5"
                    @click=${() => this.select(c.tag)}
                  >
                    <span class="tabular-nums text-white/60">${c.rank}</span>
                    <span class="truncate"><b>[${c.tag}]</b> ${c.name}</span>
                    <span class="text-right tabular-nums"
                      >${c.memberCount}</span
                    >
                    <span class="text-right tabular-nums"
                      >${c.seasonCaps.toLocaleString()}</span
                    >
                    <span class="text-right tabular-nums"
                      >${c.wins.toLocaleString()}</span
                    >
                  </button>`,
              )}
            </div>`
      }
    </div>`;
  }
}
