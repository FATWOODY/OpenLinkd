// OPENLINKD phase 2 panels: personal stats summary (account Stats tab and the
// public profile), class mastery with the title/border picker (account
// Mastery tab), the season board (leaderboard and account) and the season
// strip on the play page. All numbers come from shop-api, which counts only
// server-verified games.
import { LitElement, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { whenModalLoaded } from "../LazyModals";
import {
  type ClassSummary,
  type IdentityItem,
  type IdentityResponse,
  type SeasonResponse,
  type StatsSummary,
  fetchIdentity,
  fetchSeason,
  fetchSummary,
  pct,
  saveIdentity,
} from "../OlPhase2Api";
import { showToast } from "../Utils";
import { formatCountdown } from "./WeeklyRuleBanner";

const card = (label: string, value: string) =>
  html`<div class="rounded-xl border border-white/10 bg-white/5 px-3 py-2">
    <div class="text-[10px] font-bold uppercase tracking-wider text-white/45">
      ${label}
    </div>
    <div class="text-lg font-bold text-white tabular-nums">${value}</div>
  </div>`;

function masteryBar(c: ClassSummary) {
  const m = c.mastery;
  const span = m.next === null ? 1 : m.next - m.prev;
  const into = m.next === null ? 1 : m.xp - m.prev;
  const w = Math.max(0, Math.min(100, Math.round((into / span) * 100)));
  return html`<div class="flex items-center gap-2 min-w-0">
    <span
      class="shrink-0 text-[11px] font-bold tabular-nums"
      style="color:${c.color}"
      >M${m.level}</span
    >
    <div class="h-1.5 flex-1 rounded-full bg-white/10 overflow-hidden">
      <div class="h-full" style="width:${w}%;background:${c.color}"></div>
    </div>
    <span class="shrink-0 text-[10px] text-white/55 tabular-nums"
      >${
        m.next === null
          ? `${m.xp.toLocaleString()} XP, max`
          : `${m.xp.toLocaleString()} / ${m.next.toLocaleString()}`
      }</span
    >
  </div>`;
}

@customElement("ol-stats-summary")
export class OlStatsSummary extends LitElement {
  @property({ type: String }) publicId = "";
  @state() private data: StatsSummary | null = null;
  @state() private failed = false;
  private loadedFor = "";

  createRenderRoot() {
    return this;
  }

  protected updated(): void {
    if (this.publicId && this.publicId !== this.loadedFor) {
      this.loadedFor = this.publicId;
      const id = this.publicId;
      void fetchSummary(id).then((d) => {
        if (id !== this.publicId) return;
        this.data = d;
        this.failed = d === null;
      });
    }
  }

  render() {
    if (!this.publicId) return nothing;
    if (this.failed)
      return html`<p class="text-sm text-white/60 mb-4">
        Match summary could not load.
      </p>`;
    if (!this.data)
      return html`<p class="text-sm text-white/60 mb-4">
        Loading match summary...
      </p>`;
    const d = this.data;
    const fav = d.classes.find((c) => c.playerClass === d.favoriteClass);
    return html`<section class="ol-stats-summary mb-5 flex flex-col gap-3">
      <div class="flex items-baseline justify-between gap-2">
        <h3 class="text-sm font-bold uppercase tracking-wider text-white/85">
          Verified games
        </h3>
        <span class="text-[11px] text-white/50"
          >Public and private games the server recorded</span
        >
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
        ${card("Games", d.games.toLocaleString())}
        ${card("Wins", d.wins.toLocaleString())}
        ${card("Win rate", pct(d.winRate))}
        ${card("Favorite class", fav ? fav.name : "-")}
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
        ${card("Public games", d.public.games.toLocaleString())}
        ${card("Public win rate", pct(d.public.winRate))}
        ${card(
          "Avg place",
          d.public.avgPlacement === null ? "-" : `${d.public.avgPlacement}`,
        )}
        ${card("Public Caps", d.public.caps.toLocaleString())}
      </div>
      <div class="rounded-xl border border-white/10 overflow-hidden">
        <div
          class="grid grid-cols-[6.5rem_3rem_3rem_3.5rem_1fr] gap-2 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-white/45 bg-white/5"
        >
          <span>Class</span><span class="text-right">Games</span
          ><span class="text-right">Wins</span
          ><span class="text-right">Win %</span><span>Mastery</span>
        </div>
        ${d.classes.map(
          (c) =>
            html`<div
              class="grid grid-cols-[6.5rem_3rem_3rem_3.5rem_1fr] gap-2 items-center px-3 py-1.5 text-[12px] text-white border-t border-white/5"
              data-class=${c.playerClass}
            >
              <span class="font-semibold truncate" style="color:${c.color}"
                >${c.name}${c.playerClass === d.favoriteClass ? " ★" : ""}</span
              >
              <span class="text-right tabular-nums">${c.games}</span>
              <span class="text-right tabular-nums">${c.wins}</span>
              <span class="text-right tabular-nums">${pct(c.winRate)}</span>
              ${masteryBar(c)}
            </div>`,
        )}
      </div>
    </section>`;
  }
}

@customElement("ol-mastery-panel")
export class OlMasteryPanel extends LitElement {
  @property({ type: String }) username = "";
  @state() private data: IdentityResponse | null = null;
  @state() private failed = false;
  @state() private saving = false;

  createRenderRoot() {
    return this;
  }

  connectedCallback(): void {
    super.connectedCallback();
    void this.load();
  }

  private async load() {
    const d = await fetchIdentity();
    this.data = d;
    this.failed = d === null;
  }

  private async pick(kind: "title" | "border", id: string | null) {
    if (this.saving) return;
    this.saving = true;
    const r = await saveIdentity({ [kind]: id });
    this.saving = false;
    if ("error" in r) {
      showToast(`Could not save: ${r.error}`, "red", 4000);
      return;
    }
    this.data = r;
    showToast(
      "Saved. It shows next to your name in the next lobby you join.",
      "green",
      4000,
    );
  }

  private renderItem(i: IdentityItem, selected: boolean) {
    const need =
      i.source === "season"
        ? `Season ${i.season} top 10`
        : i.source === "mastery"
          ? `Mastery ${i.level}`
          : "an achievement";
    return html`<button
      class="ol-ident-item rounded-lg border px-2 py-1 text-[11px] font-semibold text-left transition
        ${
        selected
          ? "border-white bg-white/15"
          : i.unlocked
            ? "border-white/20 bg-white/5 hover:bg-white/10"
            : "border-white/5 bg-black/20 opacity-50 cursor-not-allowed"
      }"
      ?disabled=${!i.unlocked || this.saving}
      data-item=${i.id}
      title=${i.unlocked ? `Show ${i.label}` : `Unlocks at ${need}`}
      @click=${() => this.pick(i.kind, selected ? null : i.id)}
    >
      ${
        i.kind === "title"
          ? html`<span style="color:${i.color}">${i.label}</span>`
          : html`<span
                class="inline-block w-3 h-3 rounded-sm align-[-2px] mr-1"
                style="outline:1.5px solid ${i.color};outline-offset:1px"
              ></span
              ><span class="text-white/85">${i.label}</span>`
      }
      <span class="block text-[10px] font-normal text-white/50"
        >${i.unlocked ? (selected ? "Showing" : "Unlocked") : need}</span
      >
    </button>`;
  }

  render() {
    if (this.failed)
      return html`<p class="text-sm text-white/60">
        Mastery could not load. Sign in and try again.
      </p>`;
    if (!this.data)
      return html`<p class="text-sm text-white/60">Loading mastery...</p>`;
    const d = this.data;
    const sel = d.selected;
    const titleItem = d.items.find((i) => i.id === sel.title);
    const borderItem = d.items.find((i) => i.id === sel.border);
    const seasonItems = d.items.filter((i) => i.source === "season");
    // OPENLINKD winter batch: titles from achievements and events (only unlocked ones are listed).
    const badgeItems = d.items.filter(
      (i) =>
        i.source === "achievement" ||
        i.source === "event" ||
        i.source === "tournament",
    );
    return html`<div class="ol-mastery flex flex-col gap-4">
      <p class="text-[12px] text-white/60 leading-snug">
        Each class earns mastery XP from the XP of verified public and private
        games you play as that class. Mastery levels unlock titles and name
        borders for that class at
        ${d.thresholds.map((t) => t.toLocaleString()).join(", ")} XP. They are
        cosmetic only and change nothing in the game.
      </p>
      <div
        class="rounded-xl border border-white/10 bg-white/5 px-3 py-3 flex items-center gap-2 flex-wrap"
      >
        <span class="text-[11px] uppercase tracking-wider text-white/45"
          >Lobby preview</span
        >
        <span
          class="text-white text-sm font-semibold rounded-sm px-1"
          style=${
            borderItem
              ? `outline:1.5px solid ${borderItem.color};outline-offset:1px;box-shadow:0 0 6px ${borderItem.color}66`
              : ""
          }
          >${this.username || "You"}</span
        >
        ${
          titleItem
            ? html`<span
                class="inline-block px-1.5 rounded-full text-[10px] font-bold uppercase tracking-wide"
                style="color:${titleItem.color};border:1px solid ${titleItem.color}88;background:${titleItem.color}1a"
                >${titleItem.label}</span
              >`
            : nothing
        }
      </div>
      ${d.classes.map((c) => {
        const items = d.items.filter((i) => i.playerClass === c.playerClass);
        return html`<section
          class="rounded-xl border border-white/10 px-3 py-2 flex flex-col gap-2"
          data-mastery=${c.playerClass}
        >
          <div class="flex items-center justify-between gap-2">
            <span class="text-sm font-bold" style="color:${c.color}"
              >${c.name}</span
            >
            <span class="text-[11px] text-white/50"
              >${c.games} verified games</span
            >
          </div>
          ${masteryBar(c)}
          <div class="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
            ${items.map((i) =>
              this.renderItem(i, sel.title === i.id || sel.border === i.id),
            )}
          </div>
        </section>`;
      })}
      ${
        seasonItems.length
          ? html`<section
              class="rounded-xl border border-fuchsia-400/30 px-3 py-2 flex flex-col gap-2"
            >
              <span class="text-sm font-bold text-fuchsia-300"
                >Season rewards</span
              >
              <div class="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                ${seasonItems.map((i) =>
                  this.renderItem(i, sel.title === i.id || sel.border === i.id),
                )}
              </div>
            </section>`
          : nothing
      }
      ${
        badgeItems.length
          ? html`<section
              class="rounded-xl border border-sky-300/30 px-3 py-2 flex flex-col gap-2"
              data-badge-titles
            >
              <span class="text-sm font-bold text-sky-200"
                >Achievement and event titles</span
              >
              <div class="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                ${badgeItems.map((i) =>
                  this.renderItem(i, sel.title === i.id || sel.border === i.id),
                )}
              </div>
            </section>`
          : nothing
      }
    </div>`;
  }
}

@customElement("ol-season-board")
export class OlSeasonBoard extends LitElement {
  @state() private data: SeasonResponse | null = null;
  @state() private failed = false;
  @state() private nowMs = Date.now();
  private timer: ReturnType<typeof setInterval> | null = null;

  createRenderRoot() {
    return this;
  }

  connectedCallback(): void {
    super.connectedCallback();
    void this.load();
    this.timer = setInterval(() => {
      this.nowMs = Date.now();
      if (this.data && this.nowMs >= this.data.endsAt) void this.load();
    }, 1000);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  public async ensureLoaded(): Promise<void> {
    if (!this.data) await this.load();
  }

  private async load() {
    const d = await fetchSeason();
    if (d) this.data = d;
    this.failed = d === null;
  }

  render() {
    if (this.failed && !this.data)
      return html`<p class="text-sm text-white/60 p-4">
        The season board could not load.
      </p>`;
    if (!this.data)
      return html`<p class="text-sm text-white/60 p-4">Loading season...</p>`;
    const d = this.data;
    const ends = new Date(d.endsAt).toLocaleString("en-US", {
      timeZone: "America/Chicago",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
    return html`<div
      class="ol-season flex flex-col gap-3 p-4 overflow-y-auto h-full"
    >
      <div class="flex items-baseline justify-between gap-2 flex-wrap">
        <h3 class="text-lg font-bold text-fuchsia-300">${d.name}</h3>
        <span class="text-[12px] text-white/70 tabular-nums"
          >Ends in ${formatCountdown(d.endsAt - this.nowMs)} (${ends} CT)</span
        >
      </div>
      <p class="text-[12px] text-white/60 leading-snug">
        Ranks the Caps you earn this season from verified public and private
        games and challenges. Single-player Caps do not count, and your Caps
        balance is never reset. When the season ends, the top ${d.topN} get the
        ${d.reward}. Seasons last 6 weeks and start on a Monday at midnight,
        Central time.
      </p>
      ${
        d.me
          ? html`<div
              class="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white"
            >
              You:
              <b class="tabular-nums">${d.me.caps.toLocaleString()} Caps</b
              >${d.me.rank ? html`, rank <b>#${d.me.rank}</b>` : ", not ranked yet"}
            </div>`
          : nothing
      }
      <div class="rounded-xl border border-white/10 overflow-hidden">
        ${
          d.top.length === 0
            ? html`<p class="px-3 py-3 text-sm text-white/60">
                No season Caps earned yet. Finish a public game to get on the
                board.
              </p>`
            : d.top.map(
                (r) =>
                  html`<div
                    class="flex items-center gap-3 px-3 py-1.5 text-[13px] border-t border-white/5 first:border-t-0 ${
                      r.rank <= d.topN ? "bg-fuchsia-500/5" : ""
                    }"
                    data-rank=${r.rank}
                  >
                    <span class="w-8 text-right tabular-nums text-white/60"
                      >#${r.rank}</span
                    >
                    <span class="flex-1 truncate text-white"
                      >${r.username}</span
                    >
                    <span class="tabular-nums font-bold text-amber-300"
                      >${r.caps.toLocaleString()}</span
                    >
                  </div>`,
              )
        }
      </div>
      ${
        d.previous && d.previous.winners.length
          ? html`<div class="text-[12px] text-white/60">
              Season ${d.previous.season} top ${d.topN}:
              ${d.previous.winners.map((w) => w.username).join(", ")}
            </div>`
          : nothing
      }
    </div>`;
  }
}

@customElement("season-strip")
export class SeasonStrip extends LitElement {
  @state() private data: SeasonResponse | null = null;
  @state() private nowMs = Date.now();
  private timer: ReturnType<typeof setInterval> | null = null;

  createRenderRoot() {
    return this;
  }

  connectedCallback(): void {
    super.connectedCallback();
    void fetchSeason().then((d) => (this.data = d));
    this.timer = setInterval(() => (this.nowMs = Date.now()), 30_000);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private open() {
    whenModalLoaded("leaderboard-modal", () =>
      document
        .querySelector<
          HTMLElement & { open(a?: Record<string, unknown>): void }
        >("leaderboard-modal")
        ?.open({ tab: "season" }),
    );
  }

  render() {
    const d = this.data;
    if (!d) return nothing;
    const lead = d.top[0];
    return html`<button
      class="ol-season-strip w-full mt-2 rounded-xl border border-fuchsia-400/30 bg-fuchsia-500/10 px-3 py-1.5 flex items-center gap-2 text-left hover:bg-fuchsia-500/15"
      @click=${() => this.open()}
    >
      <span class="text-[12px] font-bold text-fuchsia-300 shrink-0"
        >${d.name}</span
      >
      <span class="text-[11px] text-white/70 tabular-nums shrink-0"
        >ends in ${formatCountdown(d.endsAt - this.nowMs)}</span
      >
      <span class="text-[11px] text-white/60 truncate flex-1 min-w-0"
        >${
          d.me?.rank
            ? `You are #${d.me.rank}`
            : lead
              ? `Leader: ${lead.username}`
              : `Top ${d.topN} win a season border`
        }</span
      >
      <span class="text-[11px] text-white/80 shrink-0">Board ›</span>
    </button>`;
  }
}
