import { ColoredTeams } from "@openfront/engine-api/game/GameTypes";
import type { OlScenarioPick } from "@openfront/engine-api/Schemas";
import { assetUrl } from "@openfront/shared/AssetUrls";
import type { ClientInfo } from "@openfront/shared/WireSchemas";
import { html, LitElement, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import {
  nationId,
  scenarioById,
  TEAM_SCENARIOS,
} from "../scenario/HistoricalScenarios";
import { themeProvider } from "../theme/ThemeProvider";

// OPENLINKD team wars in a private lobby. The host picks a historical team
// scenario; everyone picks a nation (one player each, sent as a team_pick
// index into the lobby's nations). Unpicked players are seated on the side
// with fewer humans at the start, and the AI plays every free nation.
// Side i is the scenario's i-th team (resolveTeamsList: Red, then Blue).
const SIDE_TEAMS = [ColoredTeams.Red, ColoredTeams.Blue];
const SIDE_TEAM = ["Red team", "Blue team"];

function sideColor(i: number): string {
  try {
    return themeProvider.current().teamColor(SIDE_TEAMS[i]).toHex();
  } catch {
    return "#888";
  }
}

@customElement("ol-team-war-panel")
export class OlTeamWarPanel extends LitElement {
  @property({ attribute: false }) pick: OlScenarioPick | null | undefined;
  @property({ attribute: false }) clients: ClientInfo[] = [];
  @property({ type: String }) currentClientID = "";
  @property({ type: Boolean }) host = false;
  @property({ type: Boolean }) building = false;
  @property({ type: String }) error = "";
  @property({ type: Boolean }) locked = false;
  @property({ attribute: false }) onScenario?: (id: string | null) => void;
  @property({ attribute: false }) onPick?: (index: number | null) => void;

  createRenderRoot() {
    return this;
  }

  private renderHostChoice() {
    const current = this.pick?.id ?? null;
    const option = (id: string | null, label: string, sub: string) =>
      html`<button
        class="rounded-lg border px-2.5 py-1.5 text-left text-[12px] min-h-[36px] ${
          current === id
            ? "border-amber-300 bg-amber-500/20 text-white"
            : "border-white/15 text-white/80 hover:bg-white/10"
        }"
        data-ol-war=${id ?? "off"}
        ?disabled=${this.building || this.locked}
        @click=${() => this.onScenario?.(id)}
      >
        <div class="font-bold">${label}</div>
        <div class="text-[10px] text-white/50">${sub}</div>
      </button>`;
    return html`<div class="flex flex-wrap gap-1.5">
      ${option(null, "Off", "Normal lobby")}
      ${TEAM_SCENARIOS.map((s) =>
        option(s.id, s.title, `${s.year} · ${s.sides!.join(" vs ")}`),
      )}
    </div>`;
  }

  private renderNations(pick: OlScenarioPick) {
    const s = scenarioById(pick.id);
    if (s === undefined || s.sides === undefined) {
      return html`<p class="text-[12px] text-red-300">
        This lobby's scenario isn't in your version. Reload the page.
      </p>`;
    }
    const players = this.clients.filter((c) => !c.spectator);
    const me = players.find((c) => c.clientID === this.currentClientID);
    const mine = me?.teamIndex ?? null;
    const byId = new Map(s.nations.map((h) => [nationId(s, h.key), h]));
    return html`<p class="pb-2 text-[12px] text-white/70">${s.blurb}</p>
      <div class="grid gap-2 sm:grid-cols-2">
        ${s.sides.map(
          (side, sideIndex) =>
            html`<div
              class="rounded-lg border border-white/10 bg-black/20 p-2"
              data-ol-side=${sideIndex}
            >
              <div class="flex items-center gap-2 pb-1.5">
                <span
                  class="inline-block h-3 w-3 rounded-full"
                  style="background:${sideColor(sideIndex)}"
                ></span>
                <span class="text-[12px] font-bold text-white">${side}</span>
                <span class="text-[10px] text-white/40"
                  >${SIDE_TEAM[sideIndex] ?? ""}</span
                >
              </div>
              <div class="flex flex-col gap-1">
                ${pick.nations.map((n, i) => {
                  if (n.side !== sideIndex) return nothing;
                  const h = byId.get(n.id);
                  const holder = players.find((c) => c.teamIndex === i);
                  const selected = mine === i;
                  const taken = holder !== undefined && !selected;
                  return html`<button
                    class="flex items-center gap-2 rounded-md border px-2 py-1 text-left text-[12px] min-h-[32px] ${
                      selected
                        ? "border-white bg-white/15 text-white"
                        : taken
                          ? "border-white/10 text-white/40 cursor-not-allowed"
                          : "border-white/15 text-white/85 hover:bg-white/10"
                    }"
                    data-ol-nation=${i}
                    aria-pressed=${selected ? "true" : "false"}
                    ?disabled=${taken || !this.onPick || me === undefined}
                    @click=${() => this.onPick?.(selected ? null : i)}
                  >
                    ${
                      h?.flag
                        ? html`<img
                            class="h-3.5 w-5 object-cover"
                            src=${assetUrl(`flags/${h.flag}.svg`)}
                            alt=""
                          />`
                        : html`<span class="inline-block h-3.5 w-5"></span>`
                    }
                    <span class="font-semibold">${h?.name ?? n.id}</span>
                    <span class="ml-auto text-[10px] text-white/50"
                      >${holder ? holder.username : "AI"}</span
                    >
                  </button>`;
                })}
              </div>
            </div>`,
        )}
      </div>
      <div class="flex items-center gap-2 pt-2">
        <button
          class="rounded-md border px-2.5 py-1 text-[12px] font-bold ${
            mine === null
              ? "border-white bg-white/15 text-white"
              : "border-white/15 text-white/70 hover:bg-white/10"
          }"
          data-ol-nation="auto"
          ?disabled=${!this.onPick || me === undefined}
          @click=${() => this.onPick?.(null)}
        >
          Auto
        </button>
        <span class="text-[11px] text-white/40"
          >Auto seats you on the side with fewer players. Nations nobody picks
          are played by the AI, allied with their side. No rewards or rating in
          team wars.</span
        >
      </div>`;
  }

  render() {
    const pick = this.pick ?? null;
    if (!this.host && pick === null) return nothing;
    return html`<section
      class="ol-team-war rounded-xl border border-white/10 bg-white/5 px-3 py-2"
      aria-label="Team war scenario"
    >
      <div class="flex items-center gap-2 pb-1.5">
        <span
          class="text-[10px] font-bold uppercase tracking-widest text-white/50"
          >Team war</span
        >
        <span class="text-[11px] text-white/40 truncate"
          >Historical sides on a prepared map</span
        >
        ${
          this.building
            ? html`<span class="ml-auto text-[11px] text-amber-300"
                >Building the map…</span
              >`
            : nothing
        }
      </div>
      ${this.host ? this.renderHostChoice() : nothing}
      ${
        this.error
          ? html`<p class="pt-1 text-[12px] text-red-300">${this.error}</p>`
          : nothing
      }
      ${
        pick !== null
          ? html`<div class="pt-2">${this.renderNations(pick)}</div>`
          : nothing
      }
    </section>`;
  }
}
