import { RankedType } from "@openfront/engine-api/game/GameTypes";
import { html } from "lit";
import { customElement, query, state } from "lit/decorators.js";
import { BaseModal } from "./components/BaseModal";
import "./components/leaderboard/LeaderboardClanTable";
import type { LeaderboardClanTable } from "./components/leaderboard/LeaderboardClanTable";
import "./components/leaderboard/LeaderboardPlayerList";
import type {
  LeaderboardPlayerList,
  PlayerLadder,
} from "./components/leaderboard/LeaderboardPlayerList";
import "./components/leaderboard/LeaderboardTribeTable";
import type { LeaderboardTribeTable } from "./components/leaderboard/LeaderboardTribeTable";
import "./components/OlProgressPanels";
import "./components/OlWatchPanels";
import type { OlWatchBoard } from "./components/OlWatchPanels";
import type { OlSeasonBoard } from "./components/OlProgressPanels";
import type {
  OlBountyBoard,
  OlTournamentBoard,
} from "./components/OlWeeklyPanels";
import { modalHeader } from "./components/ui/ModalHeader";
import { translateText } from "./Utils";

// OPENLINKD: no clans or tribe names, so the board is two tabs. "players" is
// the wins board (public and private games; the API serves it in the 1v1
// slot) and "playersFfa" is the Ranked FFA board (season, tiers, placed
// players only; the API serves it in the ffa slot).
const TAB_KEYS = ["players", "playersFfa"] as const;

// Tab key -> ladder. "players" predates the 2v2 ladder and stays the 1v1 tab
// so existing `#modal=leaderboard&tab=players` links keep working. The ladder
// tabs share one <leaderboard-player-list>: a page fetch returns every ladder.
const PLAYER_TABS: Record<string, PlayerLadder> = {
  players: RankedType.OneVOne,
  players2v2: RankedType.TwoVTwo,
  playersFfa: RankedType.FreeForAll,
};

@customElement("leaderboard-modal")
export class LeaderboardModal extends BaseModal {
  protected routerName = "leaderboard";

  @state()
  private clanDateRange: { start: string; end: string } | null = null;

  // The FFA tab keeps its Elo-era label until the board carries ratings, so
  // the label never runs ahead of what the tab shows.
  @state()
  private ffaRatingLive = false;

  @query("leaderboard-player-list")
  private playerList?: LeaderboardPlayerList;
  @query("leaderboard-clan-table")
  private clanTable?: LeaderboardClanTable;
  @query("leaderboard-tribe-table")
  private tribeTable?: LeaderboardTribeTable;
  @query("ol-season-board")
  private seasonBoard?: OlSeasonBoard;
  @query("ol-tournament-board")
  private tournamentBoard?: OlTournamentBoard;
  @query("ol-bounty-board")
  private bountyBoard?: OlBountyBoard;
  @query("ol-watch-board")
  private watchBoard?: OlWatchBoard;

  private loadToken = 0;
  private lastRankedType: PlayerLadder = RankedType.OneVOne;

  protected modalConfig() {
    return {
      tabs: [
        {
          key: "players",
          label: translateText("leaderboard_modal.players_tab"),
        },
        {
          key: "playersFfa",
          label: translateText(
            this.ffaRatingLive
              ? "leaderboard_modal.ffa_rating_tab"
              : "leaderboard_modal.ffa_elo_tab",
          ),
        },
        // OPENLINKD seasons: Caps earned this season (shop-api seasons.js).
        { key: "season", label: "Season" },
        // OPENLINKD phase 2: Saturday Showdown and bounties.
        { key: "tournament", label: "Tournament" },
        { key: "bounties", label: "Bounties" },
        // OPENLINKD phase 4: live games to spectate and recent replays.
        { key: "watch", label: "Watch" },
      ],
    };
  }

  private rankedTypeFor(tab: string): PlayerLadder | null {
    return PLAYER_TABS[tab] ?? null;
  }

  private tabComponent(tab: string) {
    if (this.rankedTypeFor(tab) !== null) return this.playerList;
    if (tab === "clans") return this.clanTable;
    if (tab === "season") return this.seasonBoard;
    if (tab === "tournament") return this.tournamentBoard;
    if (tab === "bounties") return this.bountyBoard;
    if (tab === "watch") return this.watchBoard;
    return this.tribeTable;
  }

  protected onOpen(): void {
    this.loadActiveTabData();
  }

  protected onTabEnter(): void {
    // The player list is one element shared by the ladder tabs, so it needs a
    // ranked type even while another tab is up: keep showing the last one.
    this.lastRankedType =
      this.rankedTypeFor(this.activeTab) ?? this.lastRankedType;
    this.loadActiveTabData();
  }

  private loadActiveTabData() {
    const token = ++this.loadToken;

    const active = this.activeTab;

    const run = async () => {
      if (token !== this.loadToken) return;

      if (this.rankedTypeFor(active) !== null) {
        await this.playerList?.ensureLoaded();
        if (token !== this.loadToken) return;
        this.playerList?.handleTabActivated();
      } else {
        await this.tabComponent(active)?.ensureLoaded();
      }

      queueMicrotask(() => {
        if (token !== this.loadToken) return;
        for (const key of TAB_KEYS) {
          if (key !== active) void this.tabComponent(key)?.ensureLoaded();
        }
      });
    };

    void (async () => {
      if (!this.tabComponent(active)) {
        await this.updateComplete;
      }
      await run();
    })();
  }

  private handleClanDateRangeChange(
    event: CustomEvent<{ start: string; end: string }>,
  ) {
    this.clanDateRange = event.detail;
  }

  protected renderHeaderSlot() {
    let dateRange = html``;
    if (this.clanDateRange) {
      const start = new Date(this.clanDateRange.start).toLocaleDateString();
      const end = new Date(this.clanDateRange.end).toLocaleDateString();
      dateRange = html`<span
        class="text-sm font-normal text-white/40 ml-2 wrap-break-words"
        >(${start} - ${end})</span
      >`;
    }
    const refreshTime = html`<span
      class="text-sm font-normal text-white/40 ml-2 wrap-break-words italic"
      >(${translateText("leaderboard_modal.refresh_time")})</span
    >`;

    return modalHeader({
      titleContent: html`
        <div class="flex flex-wrap items-center gap-2">
          <span
            class="text-white text-xl sm:text-2xl font-bold uppercase tracking-widest"
          >
            ${translateText("leaderboard_modal.title")}
          </span>
          ${this.activeTab === "clans" ? dateRange : ""}
          ${
            this.rankedTypeFor(this.activeTab) !== null ||
            this.activeTab === "tribes"
              ? refreshTime
              : ""
          }
        </div>
      `,
      onBack: () => this.close(),
      ariaLabel: translateText("common.close"),
    });
  }

  protected renderBody() {
    return html`
      <div class="flex-1 min-h-0 h-full">
        <leaderboard-player-list
          class=${
            this.rankedTypeFor(this.activeTab) !== null ? "h-full" : "hidden"
          }
          .rankedType=${
            this.rankedTypeFor(this.activeTab) ?? this.lastRankedType
          }
          @ffa-rating-live=${() => (this.ffaRatingLive = true)}
        ></leaderboard-player-list>
        <leaderboard-clan-table
          class=${this.activeTab === "clans" ? "h-full" : "hidden"}
          @date-range-change=${(
            event: CustomEvent<{ start: string; end: string }>,
          ) => this.handleClanDateRangeChange(event)}
        ></leaderboard-clan-table>
        <leaderboard-tribe-table
          class=${this.activeTab === "tribes" ? "h-full" : "hidden"}
        ></leaderboard-tribe-table>
        <ol-season-board
          class=${this.activeTab === "season" ? "block h-full" : "hidden"}
        ></ol-season-board>
        <ol-tournament-board
          class=${this.activeTab === "tournament" ? "block h-full overflow-y-auto" : "hidden"}
        ></ol-tournament-board>
        <ol-bounty-board
          class=${this.activeTab === "bounties" ? "block h-full overflow-y-auto" : "hidden"}
        ></ol-bounty-board>
        <ol-watch-board
          class=${this.activeTab === "watch" ? "block h-full overflow-y-auto" : "hidden"}
        ></ol-watch-board>
      </div>
    `;
  }
}
