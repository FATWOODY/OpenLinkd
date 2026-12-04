// OPENLINKD winter batch: the Achievements tab, the Winter 2026 event panel
// and its main-menu banner with a countdown. All data comes from the server
// (OlWinterApi); badge icons are simple original SVG shapes drawn here.
import { LitElement, html, nothing, svg, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { getUserMe, invalidateUserMe } from "../Api";
import {
  type AchievementsResponse,
  claimEventReward,
  type EventResponse,
  fetchAchievements,
  fetchEvent,
} from "../OlWinterApi";
import { showToast } from "../Utils";
import { formatCountdown } from "./WeeklyRuleBanner";

/** Dec 31 2026 11:59:59 PM Central is the last second (exclusive end). */
export const WINTER_2026_ENDS_AT = Date.UTC(2027, 0, 1, 6, 0, 0);

const ICONS: Record<string, string> = {
  crown: "M5 17h14l1-9-4.5 3L12 5l-3.5 6L4 8z M5 19h14v2H5z",
  flag: "M6 3h2v18H6z M8 4h10l-2.5 4L18 12H8z",
  dove: "M3 13c3-1 5-4 6-8 2 3 2 6 1 8 3-1 6-1 11 0-3 2-6 4-10 4l-2 3-1-3c-2 0-4-1-5-4z",
  phoenix:
    "M12 3c1 3 4 4 4 8a4 4 0 0 1-8 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-4 0-7z M4 12c2 0 4 2 4 5H4z M20 12c-2 0-4 2-4 5h4z",
  skull:
    "M12 3a7 7 0 0 0-7 7c0 3 2 4 2 6h10c0-2 2-3 2-6a7 7 0 0 0-7-7z M9 9a1.6 1.6 0 1 0 0 3.2A1.6 1.6 0 0 0 9 9z M15 9a1.6 1.6 0 1 0 0 3.2A1.6 1.6 0 0 0 15 9z M8 17h8v3H8z",
  star: "M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z",
  snowflake:
    "M11 2h2v20h-2z M2 11h20v2H2z M4.2 5.6l1.4-1.4 14.2 14.2-1.4 1.4z M18.4 4.2l1.4 1.4L5.6 19.8l-1.4-1.4z",
};

/** A hexagon badge with the achievement's icon; dimmed when locked. */
export function badgeIcon(
  icon: string,
  color: string,
  earned: boolean,
  size = 44,
): TemplateResult {
  const fill = earned ? color : "#475569";
  return html`<svg
    width=${size}
    height=${size}
    viewBox="0 0 48 48"
    aria-hidden="true"
    style=${earned ? `filter:drop-shadow(0 0 6px ${color}66)` : "opacity:.55"}
  >
    ${svg`<polygon points="24,2 44,13 44,35 24,46 4,35 4,13" fill="${fill}22" stroke="${fill}" stroke-width="2.5"/>
    <g transform="translate(12 12)"><path d="${ICONS[icon] ?? ICONS.star}" fill="${fill}"/></g>`}
  </svg>`;
}

const fmtDate = (ms: number | null) =>
  ms === null
    ? ""
    : new Date(ms).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      });

@customElement("ol-achievements-panel")
export class OlAchievementsPanel extends LitElement {
  @property({ type: String }) publicId = "";
  @state() private data: AchievementsResponse | null = null;
  @state() private failed = false;

  createRenderRoot() {
    return this;
  }

  connectedCallback(): void {
    super.connectedCallback();
    void this.load();
  }

  private async load() {
    const d = await fetchAchievements(this.publicId || undefined);
    this.data = d;
    this.failed = d === null;
  }

  render() {
    if (this.failed)
      return html`<p class="text-sm text-white/60">
        Achievements could not load. Sign in and try again.
      </p>`;
    if (!this.data)
      return html`<p class="text-sm text-white/60">Loading achievements...</p>`;
    const d = this.data;
    // Event badges show only once earned (they cannot be earned later).
    const list = d.achievements.filter(
      (a) => !a.event || a.earned || Date.now() < WINTER_2026_ENDS_AT,
    );
    return html`<div class="ol-achievements flex flex-col gap-3">
      <div class="flex items-baseline justify-between gap-2">
        <p class="text-[12px] text-white/60 leading-snug">
          Permanent badges from the server's verified results of public games
          (Ranked included, 60 s or longer), including your past games. Each
          badge also unlocks a name title you can pick in Mastery.
        </p>
        <span
          class="shrink-0 text-sm font-bold text-white tabular-nums"
          data-ach-count
          >${d.earned} / ${list.length}</span
        >
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        ${list.map(
          (a) =>
            html`<div
              class="flex items-center gap-3 rounded-xl border px-3 py-2 ${
                a.earned
                  ? "border-white/20 bg-white/5"
                  : "border-white/5 bg-black/20"
              }"
              data-achievement=${a.id}
              data-earned=${a.earned ? "1" : "0"}
            >
              ${badgeIcon(a.icon, a.color, a.earned)}
              <div class="min-w-0">
                <div
                  class="text-[13px] font-bold"
                  style="color:${a.earned ? a.color : "#94a3b8"}"
                >
                  ${a.name}
                </div>
                <div class="text-[11px] text-white/60 leading-snug">
                  ${a.desc}
                </div>
                <div class="text-[10px] text-white/40">
                  ${a.earned ? `Earned ${fmtDate(a.achievedAt)}` : "Locked"}
                </div>
              </div>
            </div>`,
        )}
      </div>
    </div>`;
  }
}

@customElement("ol-winter-event")
export class OlWinterEvent extends LitElement {
  @state() private data: EventResponse | null = null;
  @state() private signedIn = false;
  @state() private failed = false;
  @state() private claiming = false;

  createRenderRoot() {
    return this;
  }

  connectedCallback(): void {
    super.connectedCallback();
    void this.load();
  }

  private async load() {
    const r = await fetchEvent();
    this.failed = r === null;
    if (r) {
      this.data = r.data;
      this.signedIn = r.signedIn;
    }
  }

  private async claim() {
    if (this.claiming) return;
    this.claiming = true;
    const r = await claimEventReward();
    this.claiming = false;
    if ("error" in r) {
      showToast(r.error, "red", 4000);
      return;
    }
    showToast(
      "Snowfall map skin claimed. Equip it in your Inventory.",
      "green",
      5000,
    );
    invalidateUserMe();
    const me = await getUserMe();
    document.dispatchEvent(
      new CustomEvent("userMeResponse", {
        detail: me,
        bubbles: true,
        composed: true,
      }),
    );
    void this.load();
  }

  render() {
    if (this.failed && !this.data)
      return html`<p class="text-sm text-white/60">
        The event could not load. Try again later.
      </p>`;
    if (!this.data)
      return html`<p class="text-sm text-white/60">Loading event...</p>`;
    const d = this.data;
    const free = d.freeReward;
    return html`<div class="ol-winter-event flex flex-col gap-3">
      <p class="text-[12px] text-white/70 leading-snug">
        December 2026 only, until Dec 31 at 11:59 PM Central. Public games
        (Ranked included, 60 s or longer) count from Dec 1, from the server's
        verified results. Finish all ${d.challenges.length} challenges for the
        exclusive
        <b style="color:${d.badge?.color ?? "#7dd3fc"}"
          >${d.badge?.name ?? "Winter 2026"}</b
        >
        badge and title. Rewards are cosmetic or Caps only.
        ${this.signedIn ? "" : "Sign in to take part."}
      </p>
      <div
        class="flex items-center justify-between gap-2 rounded-xl border border-sky-300/40 bg-sky-400/10 px-3 py-2"
      >
        <div>
          <div class="text-[13px] font-bold text-sky-100">
            Free: ${free.name}
          </div>
          <div class="text-[11px] text-white/60">
            Snowy land and an icy sea, only your view. Free to claim in
            December.
          </div>
        </div>
        ${
          free.claimed
            ? html`<span class="text-[12px] font-bold text-emerald-300"
                >Claimed</span
              >`
            : html`<button
                class="shrink-0 rounded-lg bg-sky-500 hover:bg-sky-400 px-3 py-1.5 text-[12px] font-bold text-white disabled:opacity-50"
                data-winter-claim
                ?disabled=${!this.signedIn || !d.live || this.claiming}
                @click=${() => this.claim()}
              >
                ${this.signedIn ? "Claim" : "Sign in"}
              </button>`
        }
      </div>
      ${d.challenges.map((c) => {
        const pctDone = Math.min(
          100,
          Math.round((c.progress / c.target) * 100),
        );
        return html`<div
          class="rounded-xl border ${
            c.completed
              ? "border-emerald-400/50 bg-emerald-500/10"
              : "border-white/10 bg-white/5"
          } px-3 py-2"
          data-event-challenge=${c.id}
        >
          <div class="flex items-center justify-between gap-2">
            <span class="text-[13px] font-semibold text-white"
              >${c.completed ? "✓ " : ""}${c.title}</span
            >
            <span class="shrink-0 text-[12px] font-bold text-amber-300"
              >+${c.reward.toLocaleString()}
              Caps${
                c.flareName
                  ? html` + <span class="text-rose-300">${c.flareName}</span>`
                  : nothing
              }</span
            >
          </div>
          <div class="mt-1.5 flex items-center gap-2">
            <div class="h-1.5 flex-1 rounded-full bg-white/10 overflow-hidden">
              <div
                class="h-full ${c.completed ? "bg-emerald-400" : "bg-sky-400"}"
                style="width:${pctDone}%"
              ></div>
            </div>
            <span class="text-[11px] text-white/60 tabular-nums"
              >${
                c.completed
                  ? c.paid
                    ? "Paid"
                    : "Done"
                  : `${c.progress.toLocaleString()} / ${c.target.toLocaleString()}`
              }</span
            >
          </div>
        </div>`;
      })}
      ${
        d.badgeEarned
          ? html`<div
              class="flex items-center gap-2 text-[13px] font-bold"
              style="color:${d.badge?.color}"
            >
              ${badgeIcon("snowflake", d.badge?.color ?? "#7dd3fc", true, 32)}
              Winter 2026 badge earned. Pick the title in Mastery.
            </div>`
          : nothing
      }
    </div>`;
  }
}

const FLAKES = Array.from({ length: 18 }, (_, i) => ({
  left: (i * 37) % 100,
  delay: (i * 0.7) % 6,
  dur: 5 + ((i * 13) % 5),
  size: 2 + (i % 3),
}));

@customElement("ol-winter-banner")
export class OlWinterBanner extends LitElement {
  @state() private nowMs = Date.now();
  @state() private open = false;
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
    this.timer = null;
  }

  render() {
    const left = WINTER_2026_ENDS_AT - this.nowMs;
    if (left <= 0) return nothing;
    return html`<section
      class="ol-winter-banner relative mx-2 lg:mx-0 overflow-hidden rounded-xl border border-sky-300/50 bg-gradient-to-r from-sky-500/25 via-indigo-900/60 to-surface/90"
      aria-label="Winter 2026 event"
    >
      <style>
        @keyframes ol-snow {
          from {
            transform: translateY(-8px);
          }
          to {
            transform: translateY(90px);
          }
        }
        .ol-snowflake {
          position: absolute;
          top: -6px;
          border-radius: 9999px;
          background: #fff;
          opacity: 0.7;
          animation: ol-snow linear infinite;
          pointer-events: none;
        }
        @media (prefers-reduced-motion: reduce) {
          .ol-snowflake {
            display: none;
          }
        }
      </style>
      ${FLAKES.map(
        (f) =>
          html`<span
            class="ol-snowflake"
            style="left:${f.left}%;width:${f.size}px;height:${f.size}px;animation-duration:${f.dur}s;animation-delay:-${f.delay}s"
          ></span>`,
      )}
      <button
        class="relative w-full flex items-center gap-3 px-3 py-2 text-left"
        data-winter-toggle
        @click=${() => (this.open = !this.open)}
        aria-expanded=${this.open ? "true" : "false"}
      >
        ${badgeIcon("snowflake", "#7dd3fc", true, 30)}
        <div class="min-w-0 flex-1">
          <div class="text-sm font-bold text-white truncate">
            Winter 2026 event
          </div>
          <div class="text-[11px] text-sky-100/80 truncate">
            Free Snowfall map skin, Holly Burst nuke, exclusive badge
          </div>
        </div>
        <div class="shrink-0 text-right">
          <div class="text-[10px] uppercase tracking-[0.16em] text-sky-200/80">
            Ends in
          </div>
          <div
            class="text-sm font-bold text-white tabular-nums"
            data-winter-countdown
          >
            ${formatCountdown(left)}
          </div>
        </div>
        <span class="shrink-0 text-white/70 text-xs"
          >${this.open ? "▲" : "▼"}</span
        >
      </button>
      ${
        this.open
          ? html`<div class="relative px-3 pb-3">
              <ol-winter-event></ol-winter-event>
            </div>`
          : nothing
      }
    </section>`;
  }
}
