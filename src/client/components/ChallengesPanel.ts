// OPENLINKD challenges: the list in the account modal (Challenges tab) and a
// hidden toaster on the play page that announces finished challenges.
import { LitElement, html } from "lit";
import { customElement, state } from "lit/decorators.js";
import {
  type ChallengePeriod,
  type ChallengesResponse,
  fetchChallenges,
  takeNewlyCompleted,
} from "../ChallengesApi";
import { showToast } from "../Utils";
import { formatCountdown } from "./WeeklyRuleBanner";

@customElement("challenges-panel")
export class ChallengesPanel extends LitElement {
  @state() private data: ChallengesResponse | null = null;
  @state() private signedIn = false;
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
      if (
        this.data &&
        this.nowMs >= Math.min(this.data.daily.endsAt, this.data.weekly.endsAt)
      ) {
        void this.load();
      }
    }, 1000);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async load(): Promise<void> {
    const r = await fetchChallenges();
    if (!r) {
      this.failed = true;
      return;
    }
    this.failed = false;
    this.data = r.data;
    this.signedIn = r.signedIn;
    if (r.signedIn) toastCompleted(r.data);
  }

  private renderPeriod(label: string, p: ChallengePeriod) {
    return html`<section class="flex flex-col gap-2" data-period=${p.period}>
      <div class="flex items-baseline justify-between gap-2">
        <h3 class="text-sm font-bold uppercase tracking-wider text-white/85">
          ${label}
        </h3>
        <span class="text-[11px] text-white/50 tabular-nums"
          >New in ${formatCountdown(p.endsAt - this.nowMs)}</span
        >
      </div>
      ${p.challenges.map((c) => {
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
          data-challenge=${c.id}
        >
          <div class="flex items-center justify-between gap-2">
            <span class="text-[13px] font-semibold text-white"
              >${c.completed ? "✓ " : ""}${c.title}</span
            >
            <span class="shrink-0 text-[12px] font-bold text-amber-300"
              >+${c.reward.toLocaleString()} Caps</span
            >
          </div>
          <div class="mt-1.5 flex items-center gap-2">
            <div class="h-1.5 flex-1 rounded-full bg-white/10 overflow-hidden">
              <div
                class="h-full ${c.completed ? "bg-emerald-400" : "bg-amber-400"}"
                style="width:${pctDone}%"
              ></div>
            </div>
            <span class="text-[11px] text-white/60 tabular-nums"
              >${
                c.completed
                  ? "Paid"
                  : `${c.progress.toLocaleString()} / ${c.target.toLocaleString()}`
              }</span
            >
          </div>
        </div>`;
      })}
    </section>`;
  }

  render() {
    if (this.failed && !this.data) {
      return html`<p class="text-sm text-white/60">
        Challenges could not load. Try again later.
      </p>`;
    }
    if (!this.data) {
      return html`<p class="text-sm text-white/60">Loading challenges...</p>`;
    }
    return html`<div class="ol-challenges flex flex-col gap-5">
      <p class="text-[12px] text-white/60 leading-snug">
        Finish a challenge to get its Caps right away. Only public games count
        (Ranked included), counted from the server's verified results after each
        game. Daily challenges reset at midnight and weekly ones on Monday at
        midnight, Central time.
        ${this.signedIn ? "" : "Sign in to track progress."}
      </p>
      ${this.renderPeriod("Daily", this.data.daily)}
      ${this.renderPeriod("Weekly", this.data.weekly)}
    </div>`;
  }
}

function toastCompleted(data: ChallengesResponse): void {
  const fresh = takeNewlyCompleted(data);
  fresh.forEach((c, i) => {
    setTimeout(
      () =>
        showToast(
          `Challenge complete: ${c.title}. +${c.reward.toLocaleString()} Caps`,
          "green",
          5000,
        ),
      i * 1200,
    );
  });
}

/** Play page: toast finished challenges after a game, without any UI. */
@customElement("challenge-toaster")
export class ChallengeToaster extends LitElement {
  private timer: ReturnType<typeof setInterval> | null = null;
  private last = 0;

  createRenderRoot() {
    return this;
  }

  private readonly check = () => {
    if (document.visibilityState !== "visible") return;
    if (Date.now() - this.last < 20_000) return;
    this.last = Date.now();
    void fetchChallenges().then((r) => {
      if (r?.signedIn) toastCompleted(r.data);
    });
  };

  connectedCallback(): void {
    super.connectedCallback();
    // After the page settles (auth restores first).
    setTimeout(this.check, 5000);
    this.timer = setInterval(this.check, 120_000);
    document.addEventListener("visibilitychange", this.check);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.timer) clearInterval(this.timer);
    document.removeEventListener("visibilitychange", this.check);
  }

  render() {
    return html``;
  }
}
