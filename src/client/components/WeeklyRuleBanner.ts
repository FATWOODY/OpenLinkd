// OPENLINKD weekly rule rotation: the main-menu banner with this week's rule
// for public FFA lobbies and a countdown to the next Monday 00:00 Central.
// The schedule is shared with the game server (@openfront/shared/WeeklyRule).
import {
  weeklyRuleAt,
  type WeeklyRuleWindow,
} from "@openfront/shared/WeeklyRule";
import { LitElement, html } from "lit";
import { customElement, state } from "lit/decorators.js";

export function formatCountdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  const sec = s % 60;
  return `${h}h ${m}m ${sec}s`;
}

@customElement("weekly-rule-banner")
export class WeeklyRuleBanner extends LitElement {
  @state() private win: WeeklyRuleWindow = weeklyRuleAt();
  @state() private nowMs = Date.now();
  private timer: ReturnType<typeof setInterval> | null = null;

  createRenderRoot() {
    return this;
  }

  connectedCallback(): void {
    super.connectedCallback();
    this.tick();
    this.timer = setInterval(() => this.tick(), 1000);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private tick(): void {
    this.nowMs = Date.now();
    if (this.nowMs >= this.win.endsAt) this.win = weeklyRuleAt(this.nowMs);
  }

  render() {
    const { rule, endsAt } = this.win;
    return html`<section
      class="ol-weekly-rule mx-2 lg:mx-0 flex items-center gap-3 rounded-xl border border-amber-400/40 bg-gradient-to-r from-amber-500/15 via-surface/90 to-surface/90 px-3 py-2"
      aria-label="Weekly rule"
      data-rule=${rule.id}
    >
      <span
        class="shrink-0 text-[10px] font-bold uppercase tracking-[0.18em] text-amber-300"
        >This week</span
      >
      <div class="min-w-0 flex-1">
        <div class="text-sm font-bold text-white truncate">
          ${rule.title}
          <span class="font-normal text-white/50 text-[11px]"
            >in public FFA lobbies</span
          >
        </div>
        <div class="text-[11px] text-white/70 leading-snug">
          ${rule.description}
        </div>
      </div>
      <div class="shrink-0 text-right">
        <div class="text-[10px] uppercase tracking-wider text-white/45">
          Next rule in
        </div>
        <div
          class="text-xs font-bold tabular-nums text-white/90"
          data-countdown
        >
          ${formatCountdown(endsAt - this.nowMs)}
        </div>
      </div>
    </section>`;
  }
}
