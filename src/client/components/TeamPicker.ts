import { ColoredTeams, Team } from "@openfront/engine-api/game/GameTypes";
import { TeamCountConfig } from "@openfront/engine-api/Schemas";
import {
  teamPickCap,
  teamPickTeamCount,
} from "@openfront/engine-lib/game/TeamAssignment";
import { ClientInfo } from "@openfront/shared/WireSchemas";
import { LitElement, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { themeProvider } from "../theme/ThemeProvider";
import { getTranslatedPlayerTeamLabel } from "../Utils";

// OPENLINKD team color picker (OPE-16) for team lobbies with 2 to 7 colored
// teams (not ranked, not matchmade). Picking sends "team_pick"; the server
// enforces the cap and everyone else is auto-filled around the picks.
const ORDER: Team[] = [
  ColoredTeams.Red,
  ColoredTeams.Blue,
  ColoredTeams.Yellow,
  ColoredTeams.Green,
  ColoredTeams.Purple,
  ColoredTeams.Orange,
  ColoredTeams.Teal,
];

@customElement("team-picker")
export class TeamPicker extends LitElement {
  @property({ attribute: false }) teamCount: TeamCountConfig | undefined;
  @property({ attribute: false }) clients: ClientInfo[] = [];
  @property({ type: String }) currentClientID = "";
  @property({ attribute: false }) onPick?: (teamIndex: number | null) => void;

  createRenderRoot() {
    return this;
  }

  private color(team: Team): string {
    try {
      return themeProvider.current().teamColor(team).toHex();
    } catch {
      return "#888";
    }
  }

  render() {
    const n = teamPickTeamCount(this.teamCount);
    if (n === null || !this.onPick) return nothing;
    const players = this.clients.filter((c) => !c.spectator);
    const me = players.find((c) => c.clientID === this.currentClientID);
    if (!me) return nothing;
    const cap = teamPickCap(players.length, n);
    const mine = me.teamIndex ?? null;
    const teams = ORDER.slice(0, n);
    return html`<section
      class="ol-team-picker rounded-xl border border-white/10 bg-white/5 px-3 py-2"
      aria-label="Pick your team"
    >
      <div class="flex items-center gap-2 pb-1.5">
        <span
          class="text-[10px] font-bold uppercase tracking-widest text-white/50"
          >Pick your team</span
        >
        <span class="text-[11px] text-white/40 truncate"
          >Friends on the same color are allies</span
        >
      </div>
      <div class="flex flex-wrap gap-1.5">
        ${teams.map((team, i) => {
          const count = players.filter((c) => c.teamIndex === i).length;
          const selected = mine === i;
          const full = !selected && count >= cap;
          return html`<button
            class="ol-team-swatch flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] font-bold min-h-[36px] ${
              selected
                ? "border-white bg-white/15 text-white"
                : full
                  ? "border-white/10 text-white/30 cursor-not-allowed"
                  : "border-white/15 text-white/85 hover:bg-white/10"
            }"
            data-team-index=${i}
            ?disabled=${full}
            aria-pressed=${selected ? "true" : "false"}
            title=${full ? "Team is full" : `Join ${team}`}
            @click=${() => this.onPick?.(selected ? null : i)}
          >
            <span
              class="inline-block w-3.5 h-3.5 rounded-full border-2 border-white/80"
              style="background:${this.color(team)}"
            ></span>
            <span>${getTranslatedPlayerTeamLabel(team, null)}</span>
            <span class="text-[10px] font-normal text-white/50"
              >${count}/${cap}</span
            >
          </button>`;
        })}
        <button
          class="ol-team-swatch rounded-lg border px-2.5 py-1.5 text-[12px] font-bold min-h-[36px] ${
            mine === null
              ? "border-white bg-white/15 text-white"
              : "border-white/15 text-white/70 hover:bg-white/10"
          }"
          data-team-index="auto"
          aria-pressed=${mine === null ? "true" : "false"}
          @click=${() => this.onPick?.(null)}
        >
          Auto
        </button>
      </div>
    </section>`;
  }
}
