// OPENLINKD phase 4: the Watch tab (live public games to spectate and
// recent public replays), the historical scenario picker, and a main-menu
// strip for both.
import { Difficulty } from "@openfront/engine-api/game/GameTypes";
import { LitElement, html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import { ClientEnv } from "../ClientEnv";
import { whenModalLoaded } from "../LazyModals";
import {
  fetchLiveGames,
  fetchReplays,
  type LiveGame,
  minutes,
  modeLabel,
  type ReplayRow,
} from "../OlWatchApi";
import { fallbackPlayerName } from "../PlayerName";
import {
  HISTORICAL_SCENARIOS,
  TEAM_SCENARIOS,
  type HistoricalScenario,
} from "../scenario/HistoricalScenarios";
import type { UsernameInput } from "../UsernameInput";
import { currentPagePath, showToast } from "../Utils";

const ct = (ms: number) =>
  new Date(ms).toLocaleString("en-US", {
    timeZone: "America/Chicago",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }) + " CT";

type Modal = HTMLElement & {
  open(a?: Record<string, unknown>): void;
  close?(): void;
};

function openLeaderboard(tab: string) {
  whenModalLoaded("leaderboard-modal", () =>
    document.querySelector<Modal>("leaderboard-modal")?.open({ tab }),
  );
}

/** Opens a game's page the way a shared link does (Main.handleUrl). */
function goToGame(gameID: string, spectate: boolean) {
  document.querySelector<Modal>("leaderboard-modal")?.close?.();
  const path = currentPagePath(ClientEnv.gamePath(gameID));
  history.pushState({ join: gameID }, "", spectate ? `${path}?spectate` : path);
  window.dispatchEvent(
    new CustomEvent("join-changed", {
      detail: { gameId: encodeURIComponent(gameID) },
    }),
  );
}

/** Whether this build can play the replay (the engine is deterministic). */
function replayPlayable(r: ReplayRow): boolean {
  const commit = ClientEnv.gitCommit();
  return commit === "DEV" || r.gitCommit === commit;
}

@customElement("ol-watch-board")
export class OlWatchBoard extends LitElement {
  @state() private live: LiveGame[] | null = null;
  @state() private liveFailed = false;
  @state() private serverOffset = 0;
  @state() private replays: ReplayRow[] | null = null;
  @state() private replaysFailed = false;
  @state() private nowMs = Date.now();
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastLoad = 0;

  createRenderRoot() {
    return this;
  }
  connectedCallback(): void {
    super.connectedCallback();
    this.timer = setInterval(() => {
      this.nowMs = Date.now();
      // Live list refreshes while the tab is on screen.
      if (this.offsetParent !== null && Date.now() - this.lastLoad > 15_000)
        void this.loadLive();
    }, 1000);
  }
  disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.timer) clearInterval(this.timer);
  }
  public async ensureLoaded(): Promise<void> {
    await Promise.all([this.loadLive(), this.loadReplays()]);
  }
  private async loadLive() {
    this.lastLoad = Date.now();
    const r = await fetchLiveGames();
    this.liveFailed = r === null;
    if (r) {
      this.live = r.games;
      this.serverOffset = r.serverTime - Date.now();
    }
  }
  private async loadReplays() {
    const r = await fetchReplays();
    this.replaysFailed = r === null;
    if (r) this.replays = r;
  }

  private liveRow(g: LiveGame) {
    const inFor = this.nowMs + this.serverOffset - g.startedAt;
    return html`<li
      class="flex items-center gap-3 rounded-lg bg-white/5 px-3 py-2"
      data-live-game=${g.gameID}
    >
      <span
        class="h-2 w-2 shrink-0 rounded-full bg-red-500 animate-pulse"
      ></span>
      <div class="min-w-0 flex-1">
        <div class="truncate text-sm font-semibold text-white">
          ${g.map} · ${modeLabel(g.mode, g.teams)}
        </div>
        <div class="text-xs text-white/60">
          ${g.players} player${g.players === 1 ? "" : "s"} · ${minutes(inFor)}
          in
        </div>
      </div>
      <button
        class="shrink-0 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-white hover:bg-sky-500"
        @click=${() => goToGame(g.gameID, true)}
      >
        Spectate
      </button>
    </li>`;
  }

  private replayRow(r: ReplayRow) {
    return html`<li
      class="flex items-center gap-3 rounded-lg bg-white/5 px-3 py-2"
      data-replay=${r.gameID}
    >
      <div class="min-w-0 flex-1">
        <div class="truncate text-sm font-semibold text-white">
          ${r.map ?? "Unknown map"} · ${modeLabel(r.mode, r.teams)}
        </div>
        <div class="truncate text-xs text-white/60">
          ${ct(r.start)} · ${minutes(r.duration * 1000)} · ${r.players}
          player${r.players === 1 ? "" : "s"}${r.winner ? ` · won by ${r.winner}` : ""}
        </div>
      </div>
      ${
        replayPlayable(r)
          ? html`<button
              class="shrink-0 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-white hover:bg-white/20"
              @click=${() => goToGame(r.gameID, false)}
            >
              Watch replay
            </button>`
          : html`<span
              class="shrink-0 rounded-lg border border-white/10 px-3 py-1.5 text-[11px] uppercase tracking-wider text-white/40"
              title="Recorded on an earlier version of the game. A replay plays only on the version that recorded it."
              data-replay-old
            >
              Older version
            </span>`
      }
    </li>`;
  }

  render() {
    const live = this.live ?? [];
    return html`<div class="flex flex-col gap-5 p-3 sm:p-4" data-watch-board>
      <section>
        <div class="mb-2 flex items-center gap-2">
          <h3
            class="text-sm font-bold uppercase tracking-[0.16em] text-red-300"
          >
            Live now
          </h3>
          <span class="text-xs text-white/50"
            >Public games in progress. Spectators watch, they don't play.</span
          >
          <button
            class="ml-auto text-xs text-white/60 hover:text-white"
            @click=${() => void this.ensureLoaded()}
          >
            Refresh
          </button>
        </div>
        ${
          this.liveFailed && this.live === null
            ? html`<p class="text-sm text-white/60">
                Couldn't load live games.
              </p>`
            : this.live === null
              ? html`<p class="text-sm text-white/60">Loading…</p>`
              : live.length === 0
                ? html`<p class="text-sm text-white/60" data-live-empty>
                    No public games are running right now. Check back soon, or
                    start one from Play.
                  </p>`
                : html`<ul class="flex flex-col gap-2">
                    ${live.map((g) => this.liveRow(g))}
                  </ul>`
        }
      </section>
      <section>
        <div class="mb-2 flex items-center gap-2">
          <h3
            class="text-sm font-bold uppercase tracking-[0.16em] text-sky-300"
          >
            Recent replays
          </h3>
          <span class="text-xs text-white/50"
            >Finished public games, newest first. Each plays on the game version
            that recorded it.</span
          >
        </div>
        ${
          this.replaysFailed && this.replays === null
            ? html`<p class="text-sm text-white/60">Couldn't load replays.</p>`
            : this.replays === null
              ? html`<p class="text-sm text-white/60">Loading…</p>`
              : this.replays.length === 0
                ? html`<p class="text-sm text-white/60" data-replays-empty>
                    No public replays yet.
                  </p>`
                : html`<ul class="flex flex-col gap-2">
                    ${this.replays.map((r) => this.replayRow(r))}
                  </ul>`
        }
      </section>
    </div>`;
  }
}

const DIFFICULTIES = [
  Difficulty.Easy,
  Difficulty.Medium,
  Difficulty.Hard,
  Difficulty.Impossible,
];

/** The historical scenario picker, opened over the menu. */
@customElement("ol-scenario-picker")
export class OlScenarioPicker extends LitElement {
  @state() private scenario: HistoricalScenario = HISTORICAL_SCENARIOS[1];
  @state() private nation = "";
  @state() private difficulty: Difficulty = Difficulty.Medium;
  @state() private busy = false;
  @state() private error = "";

  createRenderRoot() {
    return this;
  }
  static show() {
    let el = document.querySelector<OlScenarioPicker>("ol-scenario-picker");
    if (!el) {
      el = document.createElement("ol-scenario-picker") as OlScenarioPicker;
      document.body.appendChild(el);
    }
    el.pick(el.scenario);
    return el;
  }
  private pick(s: HistoricalScenario) {
    this.scenario = s;
    this.error = "";
    const playable = s.nations.filter((n) => n.playable);
    if (!playable.some((n) => n.key === this.nation))
      this.nation = playable[0]?.key ?? "";
  }
  private close() {
    if (this.busy) return;
    this.remove();
  }
  private async start() {
    if (this.busy || !this.nation) return;
    this.busy = true;
    this.error = "";
    try {
      const { historicalScenarioStart } =
        await import("../scenario/HistoricalScenarioStart");
      const input = document.querySelector(
        "username-input",
      ) as UsernameInput | null;
      const name = input?.resolvedName() ?? fallbackPlayerName();
      const detail = await historicalScenarioStart(
        this.scenario,
        this.nation,
        this.difficulty,
        { username: name.name, clanTag: input?.getClanTag() ?? null },
      );
      this.busy = false;
      this.remove();
      document.dispatchEvent(
        new CustomEvent("join-lobby", {
          detail,
          bubbles: true,
          composed: true,
        }),
      );
    } catch (e) {
      console.error("historical scenario failed:", e);
      this.error = "Couldn't build this scenario. Try again, or pick another.";
      this.busy = false;
      showToast(this.error, "red");
    }
  }
  render() {
    const s = this.scenario;
    return html`<div
      class="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 p-3"
      data-scenario-picker
      @click=${(e: Event) => {
        if (e.target === e.currentTarget) this.close();
      }}
    >
      <div
        class="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-slate-900 text-white shadow-2xl"
      >
        <div class="flex items-center gap-3 border-b border-white/10 px-4 py-3">
          <span class="text-lg font-bold uppercase tracking-widest"
            >Historical scenarios</span
          >
          <span class="text-xs text-white/50"
            >Single player. Team wars also play in a private lobby.</span
          >
          <button
            class="ml-auto rounded px-2 text-xl text-white/60 hover:text-white"
            aria-label="Close"
            ?disabled=${this.busy}
            @click=${() => this.close()}
          >
            ×
          </button>
        </div>
        <div class="flex flex-col gap-4 overflow-y-auto p-4">
          <div class="grid gap-2 sm:grid-cols-4">
            ${[...HISTORICAL_SCENARIOS, ...TEAM_SCENARIOS].map(
              (x) =>
                html`<button
                  class="rounded-xl border px-3 py-2 text-left ${
                    x.id === s.id
                      ? "border-amber-300 bg-amber-500/20"
                      : "border-white/10 bg-white/5 hover:bg-white/10"
                  }"
                  data-scenario=${x.id}
                  ?disabled=${this.busy}
                  @click=${() => this.pick(x)}
                >
                  <div class="text-2xl font-black text-amber-200">
                    ${x.year}${
                      x.sides
                        ? html`<span
                            class="ml-1 align-middle text-[10px] font-bold uppercase tracking-wider text-sky-300"
                            >Team war</span
                          >`
                        : nothing
                    }
                  </div>
                  <div class="text-sm font-semibold">${x.title}</div>
                </button>`,
            )}
          </div>
          <p class="text-sm text-white/80">${s.blurb}</p>
          <div>
            <div
              class="mb-1 text-xs font-bold uppercase tracking-wider text-white/60"
            >
              Play as
            </div>
            <div class="flex flex-wrap gap-2">
              ${s.nations
                .filter((n) => n.playable)
                .map(
                  (n) =>
                    html`<button
                      class="rounded-lg border px-3 py-1.5 text-sm ${
                        n.key === this.nation
                          ? "border-sky-300 bg-sky-500/30"
                          : "border-white/10 bg-white/5 hover:bg-white/10"
                      }"
                      data-nation=${n.key}
                      title=${s.sides?.[n.side ?? 0] ?? ""}
                      ?disabled=${this.busy}
                      @click=${() => (this.nation = n.key)}
                    >
                      ${n.name}
                    </button>`,
                )}
            </div>
            <div class="mt-2 text-xs text-white/50">
              Also on the map:
              ${s.nations
                .filter((n) => !n.playable)
                .map((n) => n.name)
                .join(", ")}.
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-3">
            <label
              class="text-xs font-bold uppercase tracking-wider text-white/60"
              >AI difficulty</label
            >
            <select
              class="rounded-lg border border-white/10 bg-slate-800 px-2 py-1 text-sm"
              ?disabled=${this.busy}
              @change=${(e: Event) =>
                (this.difficulty = (e.target as HTMLSelectElement)
                  .value as Difficulty)}
            >
              ${DIFFICULTIES.map(
                (d) =>
                  html`<option value=${d} ?selected=${d === this.difficulty}>
                    ${d}
                  </option>`,
              )}
            </select>
            <button
              class="ml-auto rounded-xl bg-amber-500 px-5 py-2 text-sm font-bold uppercase tracking-wider text-black hover:bg-amber-400 disabled:opacity-60"
              data-scenario-start
              ?disabled=${this.busy || !this.nation}
              @click=${() => void this.start()}
            >
              ${this.busy ? "Building the map…" : "Start"}
            </button>
          </div>
          ${
            this.error
              ? html`<p class="text-sm text-red-300">${this.error}</p>`
              : nothing
          }
          <p class="text-xs text-white/40">
            Borders are approximate: each power starts with the land nearest the
            regions it held that year. Every nation starts with set troops and
            gold by its weight that year. Single player games give the usual
            single player rewards only.
          </p>
        </div>
      </div>
    </div>`;
  }
}

@customElement("watch-strip")
export class WatchStrip extends LitElement {
  @state() private liveCount: number | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  createRenderRoot() {
    return this;
  }
  connectedCallback(): void {
    super.connectedCallback();
    const load = () =>
      void fetchLiveGames().then(
        (r) => (this.liveCount = r?.games.length ?? null),
      );
    load();
    this.timer = setInterval(load, 30_000);
  }
  disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.timer) clearInterval(this.timer);
  }
  render() {
    const n = this.liveCount;
    return html`<div class="mt-2 flex gap-2">
      <button
        class="flex-1 min-w-0 rounded-xl border border-sky-400/30 bg-sky-500/10 px-3 py-1.5 flex items-center gap-2 text-left hover:bg-sky-500/20"
        data-watch-strip
        @click=${() => openLeaderboard("watch")}
      >
        <span
          class="shrink-0 text-[10px] font-bold uppercase tracking-[0.16em] text-sky-300"
          >Watch</span
        >
        <span class="min-w-0 flex-1 truncate text-[12px] text-white/85"
          >${
            n === null
              ? "Spectate live games and watch replays"
              : n === 0
                ? "No live games right now · recent replays"
                : `${n} live game${n === 1 ? "" : "s"} to spectate · replays`
          }</span
        >
        <span class="shrink-0 text-[11px] text-white/60">›</span>
      </button>
      <button
        class="shrink-0 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-200 hover:bg-amber-500/20"
        data-scenarios-strip
        @click=${() => OlScenarioPicker.show()}
      >
        Historical scenarios ›
      </button>
    </div>`;
  }
}
