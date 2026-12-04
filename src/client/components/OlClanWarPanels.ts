// OPENLINKD phase 3: clan treasury and clan wars panels (shop-api
// clanwars.js). Treasury and Wars are tabs of a clan's detail view; the
// Wars list tab shows every running war and recent results.
import { LitElement, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { getUserMe, invalidateUserMe } from "../Api";
import {
  answerWar,
  ClanWarsResponse,
  declareWar,
  donate,
  errorText,
  fetchClanWars,
  fetchTreasury,
  fetchWarBoard,
  grant,
  TreasuryResponse,
  WarBoard,
  WarView,
} from "../OlClanWarApi";
import { showToast } from "../Utils";

const ct = (s: string | null) =>
  s
    ? new Date(s).toLocaleString("en-US", {
        timeZone: "America/Chicago",
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }) + " CT"
    : "";
const caps = (n: number) => `${n.toLocaleString()} Caps`;
const box = "rounded-xl border border-white/10 bg-white/5 p-3";
const input =
  "rounded-lg bg-black/30 border border-white/15 px-2 py-1 text-sm text-white w-24";
const btn =
  "rounded-lg px-3 py-1 text-xs font-bold uppercase tracking-wider disabled:opacity-40";

async function refreshMe() {
  invalidateUserMe();
  const me = await getUserMe();
  document.dispatchEvent(
    new CustomEvent("userMeResponse", {
      detail: me,
      bubbles: true,
      composed: true,
    }),
  );
}
const KIND: Record<string, string> = {
  donate: "Donation",
  grant: "Grant",
  war_stake: "War stake",
  war_refund: "War refund",
  war_pot: "War winnings",
  dissolve: "Clan ended",
};

@customElement("ol-clan-treasury")
export class OlClanTreasury extends LitElement {
  @property({ type: String }) clanTag = "";
  @state() private data: TreasuryResponse | null | undefined = undefined;
  @state() private busy = false;
  createRenderRoot() {
    return this;
  }
  protected updated(changed: Map<string, unknown>) {
    if (changed.has("clanTag") && this.clanTag) void this.load();
  }
  private async load() {
    const r = await fetchTreasury(this.clanTag);
    this.data = r.ok ? r.data : null;
  }
  private num(id: string) {
    return Math.floor(
      Number(this.querySelector<HTMLInputElement>(`#${id}`)?.value ?? 0),
    );
  }
  private async onDonate() {
    const amount = this.num("ol-tr-donate");
    if (!amount) return;
    if (
      !confirm(
        `Donate ${caps(amount)} to [${this.clanTag}]'s treasury? Only the leader can spend it.`,
      )
    )
      return;
    this.busy = true;
    const r = await donate(this.clanTag, amount);
    this.busy = false;
    if (!r.ok) return showToast(errorText(r), "red", 4000);
    this.data = r.data;
    showToast(`Donated ${caps(amount)}.`, "green", 3000);
    void refreshMe();
  }
  private async onGrant() {
    const name =
      this.querySelector<HTMLInputElement>("#ol-tr-grant-name")?.value.trim() ??
      "";
    const amount = this.num("ol-tr-grant");
    if (!name || !amount) return;
    if (!confirm(`Grant ${caps(amount)} from the treasury to ${name}?`)) return;
    this.busy = true;
    const r = await grant(this.clanTag, name, amount);
    this.busy = false;
    if (!r.ok) return showToast(errorText(r), "red", 4000);
    this.data = r.data;
    showToast(`Granted ${caps(amount)} to ${name}.`, "green", 3000);
  }
  render() {
    if (this.data === undefined)
      return html`<p class="text-sm text-white/50 p-4">Loading treasury...</p>`;
    if (this.data === null)
      return html`<p class="text-sm text-white/50 p-4">
        Could not load the treasury.
      </p>`;
    const d = this.data;
    const R = d.rules;
    return html`<div class="space-y-3" data-ol-treasury>
      <div class="${box} flex items-center justify-between">
        <div>
          <div
            class="text-[10px] font-bold uppercase tracking-wider text-white/45"
          >
            Clan treasury
          </div>
          <div
            class="text-2xl font-bold text-amber-300 tabular-nums"
            data-ol-treasury-balance
          >
            ${caps(d.balance)}
          </div>
        </div>
        <div class="text-xs text-white/50 max-w-[60%] text-right">
          Members donate Caps (${R.donate.min} to
          ${R.donate.max.toLocaleString()} each,
          ${R.donate.perUserDay.toLocaleString()} a day). The leader spends it
          on war stakes or grants to members of ${R.grant.memberMinDays}+ days.
          If the clan ends, the leader who ends it gets the rest.
        </div>
      </div>
      ${
        d.role
          ? html`<div class="${box} flex flex-wrap items-center gap-2">
              <span class="text-sm text-white">Donate</span>
              <input
                id="ol-tr-donate"
                class=${input}
                type="number"
                min=${R.donate.min}
                max=${R.donate.max}
                placeholder=${String(R.donate.min)}
              />
              <button
                class="${btn} bg-amber-400 text-black"
                ?disabled=${this.busy}
                @click=${this.onDonate}
                data-ol-donate
              >
                Donate
              </button>
            </div>`
          : html`<p class="text-xs text-white/50">Only members can donate.</p>`
      }
      ${
        d.role === "leader"
          ? html`<div class="${box} flex flex-wrap items-center gap-2">
              <span class="text-sm text-white">Grant to</span>
              <input
                id="ol-tr-grant-name"
                class="${input} w-36"
                type="text"
                placeholder="member name"
              />
              <input
                id="ol-tr-grant"
                class=${input}
                type="number"
                min=${R.grant.min}
                max=${R.grant.max}
                placeholder=${String(R.grant.min)}
              />
              <button
                class="${btn} bg-white/15 text-white"
                ?disabled=${this.busy}
                @click=${this.onGrant}
              >
                Grant
              </button>
            </div>`
          : nothing
      }
      ${
        d.log
          ? html`<div class="rounded-xl border border-white/10 overflow-hidden">
              <div
                class="px-3 py-2 bg-white/5 text-[10px] font-bold uppercase tracking-wider text-white/45"
              >
                Treasury log
              </div>
              ${
                d.log.length === 0
                  ? html`<p class="px-3 py-3 text-sm text-white/50">
                      Nothing yet.
                    </p>`
                  : d.log.map(
                      (l) =>
                        html`<div
                          class="grid grid-cols-[1fr_6rem] gap-2 px-3 py-2 text-sm border-t border-white/5"
                        >
                          <span class="truncate text-white/80"
                            >${KIND[l.kind] ?? l.kind}${l.username ? html` · <b>${l.username}</b>` : nothing}${l.note ? html` <span class="text-white/45">${l.note}</span>` : nothing}
                            <span class="text-white/35 text-xs">
                              ${ct(l.at)}</span
                            ></span
                          >
                          <span
                            class="text-right tabular-nums ${l.delta >= 0 ? "text-emerald-300" : "text-rose-300"}"
                            >${l.delta >= 0 ? "+" : ""}${l.delta.toLocaleString()}</span
                          >
                        </div>`,
                    )
              }
            </div>`
          : nothing
      }
    </div>`;
  }
}

function warCard(w: WarView, extra: unknown = nothing) {
  const live = w.status === "active";
  const tone = (side: "a" | "b") =>
    w.winner === (side === "a" ? w.a.tag : w.b.tag)
      ? "text-amber-300"
      : "text-white";
  const when = live
    ? w.phase === "live"
      ? `Ends ${ct(w.endsAt)}`
      : `Final ${ct(w.finalAt)}`
    : w.status === "pending"
      ? `Answer by ${ct(w.answerBy)}`
      : w.status === "done"
        ? w.winner
          ? `[${w.winner}] won${w.forfeit ? " by forfeit" : ""}`
          : "Draw, stakes refunded"
        : w.status;
  return html`<div class="${box}" data-ol-war=${w.id}>
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-3 text-lg font-bold">
        <span class=${tone("a")}
          >[${w.a.tag}]
          <span class="tabular-nums">${w.a.score ?? "-"}</span></span
        >
        <span class="text-white/40 text-sm">vs</span>
        <span class=${tone("b")}
          ><span class="tabular-nums">${w.b.score ?? "-"}</span>
          [${w.b.tag}]</span
        >
      </div>
      <div class="text-xs text-white/60 text-right">
        <div>${when}</div>
        <div>
          ${w.stake ? `Stake ${caps(w.stake)} each` : "No stake"} · ${w.hours} h
        </div>
      </div>
    </div>
    ${
      w.top && w.top.length
        ? html`<div class="mt-2 text-xs text-white/60">
            Top:
            ${w.top.slice(0, 5).map((p, i) => html`${i ? ", " : ""}<b class="text-white/85">${p.username}</b> [${p.clan}] ${p.points}`)}
          </div>`
        : nothing
    }
    ${extra}
  </div>`;
}

@customElement("ol-clan-wars")
export class OlClanWars extends LitElement {
  @property({ type: String }) clanTag = "";
  @state() private data: ClanWarsResponse | null | undefined = undefined;
  @state() private busy = false;
  createRenderRoot() {
    return this;
  }
  protected updated(changed: Map<string, unknown>) {
    if (changed.has("clanTag") && this.clanTag) void this.load();
  }
  private async load() {
    const r = await fetchClanWars(this.clanTag);
    this.data = r.ok ? r.data : null;
  }
  private async onDeclare() {
    const opp = (
      this.querySelector<HTMLInputElement>("#ol-war-opp")?.value ?? ""
    )
      .trim()
      .toUpperCase();
    const stake = Math.floor(
      Number(this.querySelector<HTMLInputElement>("#ol-war-stake")?.value ?? 0),
    );
    const hours = Number(
      this.querySelector<HTMLSelectElement>("#ol-war-hours")?.value ?? 48,
    );
    if (!opp) return;
    if (
      !confirm(
        `Challenge [${opp}] to a ${hours} h war${stake ? ` with ${caps(stake)} from your treasury (they match it, winner takes both)` : ""}?`,
      )
    )
      return;
    this.busy = true;
    const r = await declareWar(this.clanTag, opp, stake, hours);
    this.busy = false;
    if (!r.ok) return showToast(errorText(r), "red", 4000);
    showToast(`Challenge sent to [${opp}].`, "green", 3000);
    void this.load();
  }
  private async onAnswer(w: WarView, action: "accept" | "decline" | "cancel") {
    const msg =
      action === "accept"
        ? `Accept the war against [${w.a.tag}]${w.stake ? ` and put ${caps(w.stake)} from your treasury at stake` : ""}? It starts now and runs ${w.hours} h.`
        : action === "decline"
          ? `Decline the challenge from [${w.a.tag}]?`
          : "Cancel your challenge? The stake comes back.";
    if (!confirm(msg)) return;
    this.busy = true;
    const r = await answerWar(this.clanTag, w.id, action);
    this.busy = false;
    if (!r.ok) return showToast(errorText(r), "red", 4000);
    void this.load();
  }
  render() {
    if (this.data === undefined)
      return html`<p class="text-sm text-white/50 p-4">Loading wars...</p>`;
    if (this.data === null)
      return html`<p class="text-sm text-white/50 p-4">
        Could not load clan wars.
      </p>`;
    const d = this.data;
    const R = d.rules;
    const staff = d.role === "leader" || d.role === "officer";
    const w = d.current;
    const actions =
      w && staff && w.status === "pending"
        ? html`<div class="mt-2 flex gap-2">
            ${
              w.side === "b"
                ? html`<button
                      class="${btn} bg-emerald-400 text-black"
                      ?disabled=${this.busy}
                      @click=${() => this.onAnswer(w, "accept")}
                    >
                      Accept
                    </button>
                    <button
                      class="${btn} bg-white/15 text-white"
                      ?disabled=${this.busy}
                      @click=${() => this.onAnswer(w, "decline")}
                    >
                      Decline
                    </button>`
                : html`<button
                    class="${btn} bg-white/15 text-white"
                    ?disabled=${this.busy}
                    @click=${() => this.onAnswer(w, "cancel")}
                  >
                    Cancel challenge
                  </button>`
            }
          </div>`
        : nothing;
    return html`<div class="space-y-3" data-ol-clan-wars>
      <p class="text-xs text-white/50" data-ol-war-rules>
        A leader or officer challenges another clan, with an optional stake of
        up to ${caps(R.stakeMax)} from the treasury that the other clan matches.
        Wars run ${R.hours.join(", ")} hours with rosters frozen at the start.
        In public games where both rosters play: ${R.perAhead} point per enemy
        you finish ahead of, +${R.winBonus} for the win, first
        ${R.gamesPerPlayer} games per player. Final ${R.finalHours} h after the
        end: the winner takes both stakes and its scorers get the War Victor
        title. A tie refunds both. ${R.minMembers}+ members each, one war at a
        time, ${R.rematchDays} days between rematches. Record: ${d.record.wins}
        won.
      </p>
      ${
        w
          ? warCard(w, actions)
          : staff
            ? html`<div
                class="${box} flex flex-wrap items-center gap-2"
                data-ol-war-declare
              >
                <span class="text-sm text-white">Challenge</span>
                <input
                  id="ol-war-opp"
                  class="${input} w-20 uppercase"
                  type="text"
                  maxlength="5"
                  placeholder="TAG"
                />
                <span class="text-sm text-white/70">stake</span>
                <input
                  id="ol-war-stake"
                  class=${input}
                  type="number"
                  min="0"
                  max=${R.stakeMax}
                  placeholder="0"
                />
                <select id="ol-war-hours" class="${input} w-20">
                  ${R.hours.map((h) => html`<option value=${h} ?selected=${h === 48}>${h} h</option>`)}
                </select>
                <button
                  class="${btn} bg-rose-500 text-white"
                  ?disabled=${this.busy}
                  @click=${this.onDeclare}
                >
                  Declare war
                </button>
              </div>`
            : html`<p class="text-sm text-white/50">No war right now.</p>`
      }
      ${
        d.history.length
          ? html`<div
                class="text-[10px] font-bold uppercase tracking-wider text-white/45"
              >
                Past wars
              </div>
              ${d.history.map((h) => warCard(h))}`
          : nothing
      }
    </div>`;
  }
}

@customElement("ol-clan-war-board")
export class OlClanWarBoard extends LitElement {
  @state() private data: WarBoard | null | undefined = undefined;
  createRenderRoot() {
    return this;
  }
  connectedCallback(): void {
    super.connectedCallback();
    void fetchWarBoard().then((r) => (this.data = r.ok ? r.data : null));
  }
  render() {
    if (this.data === undefined)
      return html`<p class="text-sm text-white/50 p-4">
        Loading clan wars...
      </p>`;
    if (this.data === null)
      return html`<p class="text-sm text-white/50 p-4">
        Could not load clan wars.
      </p>`;
    const d = this.data;
    return html`<div class="space-y-3" data-ol-war-board>
      <p class="text-xs text-white/50">
        Clans challenge each other from their clan page (Wars tab). Points come
        from public games where both rosters play. Stakes only move between the
        two treasuries.
      </p>
      <div class="text-[10px] font-bold uppercase tracking-wider text-white/45">
        Running now
      </div>
      ${d.active.length ? d.active.map((w) => warCard(w)) : html`<p class="text-sm text-white/50">No wars running.</p>`}
      <div class="text-[10px] font-bold uppercase tracking-wider text-white/45">
        Recent results
      </div>
      ${d.recent.length ? d.recent.map((w) => warCard(w)) : html`<p class="text-sm text-white/50">None yet.</p>`}
    </div>`;
  }
}
