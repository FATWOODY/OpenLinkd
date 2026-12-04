// OPENLINKD phase 2: the Saturday Showdown tournament page and the bounty
// board (Leaderboard tabs), plus a main-menu strip with the countdown.
import { LitElement, html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import { getUserMe, invalidateUserMe } from "../Api";
import { whenModalLoaded } from "../LazyModals";
import {
  type BountyBoard,
  errorText,
  fetchBounties,
  fetchTournament,
  placeBounty,
  type TournamentResponse,
  tournamentEntry,
} from "../OlWeeklyApi";
import { showToast } from "../Utils";
import { formatCountdown } from "./WeeklyRuleBanner";

const ct = (ms: number) =>
  new Date(ms).toLocaleString("en-US", {
    timeZone: "America/Chicago",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }) + " CT";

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

function openLeaderboard(tab: string) {
  whenModalLoaded("leaderboard-modal", () =>
    document
      .querySelector<HTMLElement & { open(a?: Record<string, unknown>): void }>(
        "leaderboard-modal",
      )
      ?.open({ tab }),
  );
}

@customElement("ol-tournament-board")
export class OlTournamentBoard extends LitElement {
  @state() private data: TournamentResponse | null = null;
  @state() private signedIn = false;
  @state() private failed = false;
  @state() private busy = false;
  @state() private nowMs = Date.now();
  private timer: ReturnType<typeof setInterval> | null = null;

  createRenderRoot() {
    return this;
  }
  connectedCallback(): void {
    super.connectedCallback();
    this.timer = setInterval(() => (this.nowMs = Date.now()), 1000);
  }
  disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.timer) clearInterval(this.timer);
  }
  public async ensureLoaded(): Promise<void> {
    await this.load();
  }
  private async load() {
    const r = await fetchTournament();
    this.failed = r === null;
    if (r) {
      this.data = r.data;
      this.signedIn = r.signedIn;
    }
  }
  private async entry(join: boolean) {
    if (this.busy) return;
    this.busy = true;
    const r = await tournamentEntry(join);
    this.busy = false;
    if (!r.ok) return showToast(errorText(r.error), "red", 4000);
    this.data = r.data;
    showToast(
      join ? "You're signed up. Good luck Saturday!" : "You withdrew.",
      "green",
      4000,
    );
  }

  render() {
    if (this.failed && !this.data)
      return html`<p class="p-4 text-sm text-white/60">
        The tournament could not load. Try again later.
      </p>`;
    if (!this.data)
      return html`<p class="p-4 text-sm text-white/60">
        Loading tournament...
      </p>`;
    const d = this.data;
    const r = d.rules;
    const status =
      d.phase === "signup"
        ? `Starts in ${formatCountdown(d.startsAt - this.nowMs)}`
        : d.phase === "live"
          ? `LIVE, ends in ${formatCountdown(d.endsAt - this.nowMs)}`
          : `Results final in ${formatCountdown(d.finalAt - this.nowMs)}`;
    const me = d.me;
    return html`<div class="ol-tournament flex flex-col gap-3 p-4 text-white">
      <div
        class="rounded-xl border border-amber-400/40 bg-gradient-to-r from-amber-500/20 to-transparent px-3 py-3 flex flex-wrap items-center gap-3"
      >
        <div class="min-w-0 flex-1">
          <div class="text-lg font-black">${d.name}</div>
          <div class="text-[12px] text-white/70">
            ${ct(d.startsAt)} to ${ct(d.endsAt).replace(/^.*, /, "")}, rounds
            are Ranked FFA games
          </div>
        </div>
        <div class="text-right">
          <div class="text-sm font-bold tabular-nums" data-tourney-status>
            ${status}
          </div>
          <div class="text-[11px] text-white/60">
            ${d.entrants} signed up · prize pool
            ${d.prizePool > 0 ? `${d.prizePool.toLocaleString()} Caps` : "needs 2+ scorers"}
          </div>
        </div>
        ${
          !this.signedIn
            ? html`<span class="text-[12px] text-white/70"
                >Sign in to enter.</span
              >`
            : me?.signedUp
              ? html`<span class="text-[12px] font-bold text-emerald-300"
                    >✓ Entered</span
                  >${
                    d.phase === "signup"
                      ? html`<button
                          class="rounded-lg bg-white/10 hover:bg-white/20 px-3 py-1.5 text-[12px] font-bold"
                          ?disabled=${this.busy}
                          @click=${() => this.entry(false)}
                        >
                          Withdraw
                        </button>`
                      : nothing
                  }`
              : d.phase !== "finishing"
                ? html`<button
                    class="rounded-lg bg-amber-500 hover:bg-amber-400 px-4 py-2 text-sm font-black text-black"
                    data-tourney-signup
                    ?disabled=${this.busy}
                    @click=${() => this.entry(true)}
                  >
                    Sign up
                  </button>`
                : nothing
        }
      </div>
      <p class="text-[12px] text-white/65 leading-snug">
        Every rated Ranked FFA game you start between 8 and 10 PM Central, after
        signing up, scores: ${r.pointsPerAhead} points per signed-in player you
        finish ahead of, +${r.winBonus} for the win, +1 per player or nation
        eliminated (max ${r.elimCap}). Your best ${r.bestOf} games count. Ties
        go to more wins, then to whoever got there first. Results are final at
        11 PM. With ${r.minScorers}+ scorers the house pays
        ${r.pool.base.toLocaleString()} + ${r.pool.perScorer.toLocaleString()}
        Caps per scorer (max ${r.pool.max.toLocaleString()}), split
        ${r.split.map((s) => `${Math.round(s * 100)}%`).join(" / ")}. The winner
        holds the Reigning Champion title for a week and keeps the Tournament
        Champion badge. Verified email required.
      </p>
      ${
        d.champion
          ? html`<div
              class="rounded-lg border border-amber-400/30 px-3 py-2 text-sm"
              data-tourney-champion
            >
              Reigning Champion:
              <b class="text-amber-300">${d.champion.username}</b>
              <span class="text-white/50">(${d.champion.tid})</span>
            </div>`
          : nothing
      }
      <section>
        <h3
          class="text-sm font-bold uppercase tracking-wider text-white/80 mb-1"
        >
          ${d.phase === "signup" ? "Standings (from 8 PM)" : "Standings"}
          ${me?.rank ? html`<span class="text-amber-300"> · you: #${me.rank}, ${me.points} pts</span>` : nothing}
        </h3>
        ${
          d.standings.length
            ? html`<table class="w-full text-[13px]" data-tourney-standings>
                <thead class="text-white/50 text-[11px] uppercase">
                  <tr>
                    <th class="text-left">#</th>
                    <th class="text-left">Player</th>
                    <th class="text-right">Points</th>
                    <th class="text-right">Wins</th>
                    <th class="text-right">Games</th>
                  </tr>
                </thead>
                <tbody>
                  ${d.standings.map(
                    (s) =>
                      html`<tr class="border-t border-white/5">
                        <td>${s.rank}</td>
                        <td class="truncate max-w-[220px]">${s.username}</td>
                        <td class="text-right font-bold">${s.points}</td>
                        <td class="text-right">${s.wins}</td>
                        <td class="text-right text-white/60">
                          ${s.counted}/${s.played}
                        </td>
                      </tr>`,
                  )}
                </tbody>
              </table>`
            : html`<p class="text-[12px] text-white/50">No scores yet.</p>`
        }
      </section>
      ${
        d.previous
          ? html`<section data-tourney-previous>
              <h3
                class="text-sm font-bold uppercase tracking-wider text-white/80 mb-1"
              >
                Last week (${d.previous.id})
              </h3>
              ${
                d.previous.pool === 0
                  ? html`<p class="text-[12px] text-white/50">
                      No contest (fewer than ${r.minScorers} scorers).
                    </p>`
                  : d.previous.results
                      .slice(0, 3)
                      .map(
                        (x) =>
                          html`<div class="text-[13px]">
                            ${x.place}. ${x.username}: ${x.points} pts,
                            +${x.prize.toLocaleString()} Caps
                          </div>`,
                      )
              }
            </section>`
          : nothing
      }
    </div>`;
  }
}

@customElement("ol-bounty-board")
export class OlBountyBoard extends LitElement {
  @state() private data: BountyBoard | null = null;
  @state() private signedIn = false;
  @state() private failed = false;
  @state() private busy = false;
  private amounts = new Map<string, number>();

  createRenderRoot() {
    return this;
  }
  public async ensureLoaded(): Promise<void> {
    await this.load();
  }
  private async load() {
    const r = await fetchBounties();
    this.failed = r === null;
    if (r) {
      this.data = r.data;
      this.signedIn = r.signedIn;
    }
  }
  private async place(publicId: string, name: string) {
    const d = this.data;
    if (!d || this.busy) return;
    const amount = this.amounts.get(publicId) ?? d.rules.min;
    if (
      !confirm(
        `Put ${amount.toLocaleString()} Caps on ${name}? The Caps leave your balance now and come back if nobody collects within ${d.rules.days} days.`,
      )
    )
      return;
    this.busy = true;
    const r = await placeBounty(publicId, amount);
    this.busy = false;
    if (!r.ok) return showToast(errorText(r.error), "red", 4000);
    showToast(`Bounty placed on ${name}.`, "green", 4000);
    void refreshMe();
    await this.load();
  }

  render() {
    if (this.failed && !this.data)
      return html`<p class="p-4 text-sm text-white/60">
        Bounties could not load. Try again later.
      </p>`;
    if (!this.data)
      return html`<p class="p-4 text-sm text-white/60">Loading bounties...</p>`;
    const d = this.data;
    const r = d.rules;
    return html`<div class="ol-bounties flex flex-col gap-3 p-4 text-white">
      <p class="text-[12px] text-white/65 leading-snug">
        Put ${r.min.toLocaleString()} to ${r.max.toLocaleString()} Caps on one
        of the Most Wanted (top ${r.wantedSize} by public wins in the last
        ${r.wantedWindowDays} days, plus the Reigning Champion). Your Caps are
        held until someone signed in eliminates them in a public game, who
        collects. You can't target yourself, friends or clanmates, you never
        collect your own bounty, and nobody collects from a friend or clanmate.
        Unclaimed bounties are refunded after ${r.days} days. Up to
        ${r.maxActivePerStaker} active at a time. Verified email required.
        ${this.signedIn ? "" : "Sign in to place one."}
      </p>
      <section>
        <h3
          class="text-sm font-bold uppercase tracking-wider text-white/80 mb-1"
        >
          Most Wanted
        </h3>
        ${
          d.wanted.length === 0
            ? html`<p class="text-[12px] text-white/50">
                Nobody yet: win public games to make the list.
              </p>`
            : d.wanted.map(
                (w) =>
                  html`<div
                    class="flex items-center gap-2 border-t border-white/5 py-1.5 text-[13px]"
                    data-wanted=${w.publicId ?? ""}
                  >
                    <span class="w-6 text-white/50">${w.rank}</span>
                    <span class="flex-1 min-w-0 truncate font-semibold"
                      >${w.username}${
                        w.champion
                          ? html` <span class="text-amber-300 text-[11px]"
                              >Champion</span
                            >`
                          : nothing
                      }</span
                    >
                    <span class="text-white/50 text-[12px]"
                      >${w.wins ?? "-"} wins</span
                    >
                    <span
                      class="w-28 text-right font-bold text-rose-300"
                      data-bounty-total
                      >${w.bounty ? `${w.bounty.toLocaleString()} Caps` : "-"}</span
                    >
                    ${
                      this.signedIn && w.canTarget && w.publicId
                        ? html`<input
                              type="number"
                              min=${r.min}
                              max=${r.max}
                              step="100"
                              .value=${String(r.min)}
                              class="w-24 rounded bg-black/40 border border-white/15 px-2 py-1 text-[12px]"
                              aria-label="Bounty amount"
                              @input=${(e: Event) =>
                                this.amounts.set(
                                  w.publicId!,
                                  Math.round(
                                    Number(
                                      (e.target as HTMLInputElement).value,
                                    ),
                                  ),
                                )}
                            /><button
                              class="rounded bg-rose-600 hover:bg-rose-500 px-2 py-1 text-[12px] font-bold"
                              ?disabled=${this.busy}
                              @click=${() => this.place(w.publicId!, w.username)}
                            >
                              Place
                            </button>`
                        : nothing
                    }
                  </div>`,
              )
        }
      </section>
      ${
        d.mine && d.mine.length
          ? html`<section>
              <h3
                class="text-sm font-bold uppercase tracking-wider text-white/80 mb-1"
              >
                Your bounties
              </h3>
              ${d.mine.map(
                (b) =>
                  html`<div class="text-[12px] text-white/75">
                    ${b.amount.toLocaleString()} Caps on ${b.target}:
                    ${
                      b.status === "active"
                        ? `active until ${ct(b.expiresAt)}`
                        : b.status === "paid"
                          ? `collected by ${b.collector}`
                          : "refunded"
                    }
                  </div>`,
              )}
            </section>`
          : nothing
      }
      ${
        this.signedIn && d.collected
          ? html`<div class="text-[12px] text-emerald-300">
              You have collected ${d.collected.toLocaleString()} Caps in
              bounties.
            </div>`
          : nothing
      }
      <section>
        <h3
          class="text-sm font-bold uppercase tracking-wider text-white/80 mb-1"
        >
          Recently collected
        </h3>
        ${
          d.recent.length
            ? d.recent.map(
                (x) =>
                  html`<div class="text-[12px] text-white/75">
                    ${x.collector} took ${x.amount.toLocaleString()} Caps for
                    ${x.target}
                  </div>`,
              )
            : html`<p class="text-[12px] text-white/50">None yet.</p>`
        }
      </section>
    </div>`;
  }
}

@customElement("tournament-strip")
export class TournamentStrip extends LitElement {
  @state() private data: TournamentResponse | null = null;
  @state() private nowMs = Date.now();
  private timer: ReturnType<typeof setInterval> | null = null;

  createRenderRoot() {
    return this;
  }
  connectedCallback(): void {
    super.connectedCallback();
    void fetchTournament().then((r) => (this.data = r?.data ?? null));
    this.timer = setInterval(() => {
      this.nowMs = Date.now();
      if (this.data && this.nowMs >= this.data.finalAt)
        void fetchTournament().then((r) => (this.data = r?.data ?? null));
    }, 1000);
  }
  disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.timer) clearInterval(this.timer);
  }
  render() {
    const d = this.data;
    if (!d) return nothing;
    const live = d.phase === "live";
    const text =
      d.phase === "signup"
        ? `Sat 8 PM CT · starts in ${formatCountdown(d.startsAt - this.nowMs)}`
        : live
          ? `LIVE · play Ranked FFA · ends in ${formatCountdown(d.endsAt - this.nowMs)}`
          : `Results at 11 PM CT · ${formatCountdown(d.finalAt - this.nowMs)}`;
    return html`<div class="mt-2 flex gap-2">
      <button
        class="ol-tourney-strip flex-1 min-w-0 rounded-xl border ${live ? "border-amber-300 bg-amber-500/25" : "border-amber-400/30 bg-amber-500/10"} px-3 py-1.5 flex items-center gap-2 text-left hover:bg-amber-500/20"
        data-tourney-strip
        @click=${() => openLeaderboard("tournament")}
      >
        <span
          class="shrink-0 text-[10px] font-bold uppercase tracking-[0.16em] text-amber-300"
          >Tournament</span
        >
        <span class="min-w-0 flex-1 truncate text-[12px] text-white/85"
          >${d.name} · ${text}</span
        >
        <span class="shrink-0 text-[11px] text-white/60"
          >${d.entrants} in${d.me?.signedUp ? " · ✓ you" : ""} ›</span
        >
      </button>
      <button
        class="shrink-0 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-rose-200 hover:bg-rose-500/20"
        data-bounty-strip
        @click=${() => openLeaderboard("bounties")}
      >
        Bounties ›
      </button>
    </div>`;
  }
}
