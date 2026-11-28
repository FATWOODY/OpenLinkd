// OPENLINKD classes: the "Choose your class" row on the play page.
import {
  ACCOUNT_FREE_CLASSES,
  DEFAULT_PLAYER_CLASS,
  PLAYER_CLASSES,
  SHOP_CLASSES,
  dailyFreeClass,
  type PlayerClass,
} from "@openfront/engine-api/game/PlayerClasses";
import { renderNumber } from "@openfront/engine-lib/Format";
import { LitElement, html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import { unsafeSVG } from "lit/directives/unsafe-svg.js";
import { purchaseWithCurrency } from "../Api";
import { broadcastFreshUserMe } from "../Cosmetics";
import { gamePortal } from "../GamePortal";
import {
  PLAYER_CLASS_CHANGED,
  classOwnership,
  savePlayerClass,
  savedPlayerClass,
} from "../PlayerClassChoice";
import { CLASS_META, CLASS_PRICE, classIconSvg } from "../PlayerClassMeta";
import { showToast, translateText } from "../Utils";

const LOCK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17 9h-1V7a4 4 0 0 0-8 0v2H7a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2zm-7-2a2 2 0 0 1 4 0v2h-4z"/></svg>`;
const CHECK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;

@customElement("class-picker")
export class ClassPicker extends LitElement {
  @state() private owned = new Set<PlayerClass>([DEFAULT_PLAYER_CLASS]);
  @state() private registered = false;
  @state() private saved: PlayerClass = savedPlayerClass();
  @state() private buying: PlayerClass | null = null;
  @state() private busy = false;

  createRenderRoot() {
    return this;
  }

  private readonly onUserMe = () => void this.refresh();
  private readonly onChanged = () => {
    this.saved = savedPlayerClass();
  };

  connectedCallback(): void {
    super.connectedCallback();
    document.addEventListener("userMeResponse", this.onUserMe);
    window.addEventListener(PLAYER_CLASS_CHANGED, this.onChanged);
    void this.refresh();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    document.removeEventListener("userMeResponse", this.onUserMe);
    window.removeEventListener(PLAYER_CLASS_CHANGED, this.onChanged);
  }

  private async refresh(): Promise<void> {
    try {
      const o = await classOwnership();
      this.owned = o.owned;
      this.registered = o.registered;
    } catch {
      // Keep what we had; Commander is always playable.
    }
    this.saved = savedPlayerClass();
  }

  private get selected(): PlayerClass {
    return this.owned.has(this.saved) ? this.saved : DEFAULT_PLAYER_CLASS;
  }

  private select(c: PlayerClass): void {
    if (!this.owned.has(c)) return;
    this.buying = null;
    savePlayerClass(c);
    this.saved = c;
  }

  private signIn(): void {
    if (gamePortal.isOnGamePortal()) {
      void gamePortal.showAuthPrompt();
      return;
    }
    window.showPage?.("page-account");
  }

  private async buy(c: PlayerClass, currency: "hard" | "soft"): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const r = await purchaseWithCurrency("class", c, currency);
      const name = translateText(`player_classes.${c}`);
      if (r.ok) {
        await broadcastFreshUserMe();
        await this.refresh();
        this.select(c);
        showToast(translateText("player_classes.bought", { name }), "green");
      } else if (r.code === "insufficient_balance") {
        const me = await broadcastFreshUserMe();
        const have =
          me === false
            ? 0
            : currency === "hard"
              ? (me.player.currency?.hard ?? 0)
              : (me.player.currency?.soft ?? 0);
        const price = currency === "hard" ? CLASS_PRICE.hard : CLASS_PRICE.soft;
        showToast(
          translateText("player_classes.not_enough", {
            currency: translateText(
              currency === "hard" ? "cosmetics.hard" : "cosmetics.soft",
            ),
            shortfall: renderNumber(Math.max(1, price - have)),
          }),
          "red",
          5000,
        );
      } else {
        showToast(translateText("store.purchase_failed"), "red");
      }
    } finally {
      this.busy = false;
    }
  }

  private renderButton(c: PlayerClass, color: string, daily: boolean) {
    const base =
      "w-full h-9 rounded-lg text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors";
    if (this.owned.has(c)) {
      if (this.selected === c) {
        return html`<button
          class="${base} text-black"
          style="background:${color}"
          aria-pressed="true"
        >
          ${unsafeSVG(CHECK_SVG)} ${translateText("player_classes.selected")}
        </button>`;
      }
      return html`<button
        class="${base} border text-white/90 hover:bg-white/10"
        style="border-color:${color}80"
        aria-pressed="false"
        @click=${() => this.select(c)}
      >
        ${translateText("player_classes.select")}
      </button>`;
    }
    const isShop = (SHOP_CLASSES as readonly string[]).includes(c);
    if (isShop && this.registered) {
      if (this.buying === c) {
        return html`<div class="flex gap-1">
          <button
            class="${base} flex-1 bg-white/10 hover:bg-white/20 text-white normal-case tracking-normal px-1"
            ?disabled=${this.busy}
            @click=${() => this.buy(c, "hard")}
          >
            ${renderNumber(CLASS_PRICE.hard)} Pu
          </button>
          <button
            class="${base} flex-1 bg-white/10 hover:bg-white/20 text-white normal-case tracking-normal px-1"
            ?disabled=${this.busy}
            @click=${() => this.buy(c, "soft")}
          >
            ${renderNumber(CLASS_PRICE.soft)} Caps
          </button>
        </div>`;
      }
      return html`<button
        class="${base} bg-white/5 border border-white/15 text-white/80 hover:bg-white/10"
        @click=${() => {
          this.buying = c;
        }}
      >
        ${unsafeSVG(LOCK_SVG)} ${translateText("player_classes.unlock_in_shop")}
      </button>`;
    }
    void daily;
    return html`<button
      class="${base} bg-white/5 border border-white/15 text-white/80 hover:bg-white/10"
      @click=${() => this.signIn()}
    >
      ${unsafeSVG(LOCK_SVG)}
      ${translateText(
        isShop
          ? "player_classes.unlock_in_shop"
          : "player_classes.sign_in_to_unlock",
      )}
    </button>`;
  }

  private renderCard(c: PlayerClass, daily: PlayerClass) {
    const m = CLASS_META[c];
    const owned = this.owned.has(c);
    const isSel = this.selected === c;
    const isDaily = c === daily;
    const tag = isDaily
      ? html`<span
          class="absolute top-2 right-2 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded text-black"
          style="background:#f5b82e"
          >${translateText("player_classes.free_today")}</span
        >`
      : c === DEFAULT_PLAYER_CLASS
        ? html`<span
            class="absolute top-2 right-2 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-white/10 text-white/70"
            >${translateText("player_classes.always_free")}</span
          >`
        : !owned
          ? html`<span
              class="absolute top-2 right-2 text-white/50"
              title=${translateText("player_classes.locked")}
              >${unsafeSVG(LOCK_SVG)}</span
            >`
          : nothing;
    return html`<div
      class="class-card relative snap-start shrink-0 w-[44%] min-[480px]:w-[30%] sm:w-auto flex flex-col gap-2 p-2.5 rounded-xl border bg-surface/90 transition-shadow"
      data-class=${c}
      style="border-color:${isSel ? m.color : "rgba(255,255,255,0.1)"};${isSel
        ? `box-shadow:0 0 0 1px ${m.color},0 0 18px ${m.color}40;`
        : ""}"
      @click=${(e: Event) => {
        if ((e.target as HTMLElement).closest("button")) return;
        if (owned) this.select(c);
      }}
    >
      ${tag}
      <div class="flex items-center gap-2 ${owned ? "" : "opacity-60"}">
        <span
          class="shrink-0 size-9 rounded-lg flex items-center justify-center"
          style="background:${m.color}22"
          >${unsafeSVG(classIconSvg(c, 22))}</span
        >
        <span
          class="text-sm font-bold uppercase tracking-wide truncate"
          style="color:${m.color}"
          >${translateText(`player_classes.${c}`)}</span
        >
      </div>
      <ul
        class="flex-1 text-[11px] leading-snug space-y-0.5 ${owned
          ? "text-white/80"
          : "text-white/50"}"
      >
        ${m.pros.map(
          (k) =>
            html`<li class="flex gap-1">
              <span class="text-emerald-400 font-bold">+</span
              ><span>${translateText(`player_classes.${k}`)}</span>
            </li>`,
        )}
        ${m.cons.map(
          (k) =>
            html`<li class="flex gap-1">
              <span class="text-red-400 font-bold">-</span
              ><span>${translateText(`player_classes.${k}`)}</span>
            </li>`,
        )}
      </ul>
      ${this.renderButton(c, m.color, isDaily)}
    </div>`;
  }

  render() {
    const daily = dailyFreeClass(Date.now());
    return html`<section
      class="px-2 lg:px-0 flex flex-col gap-2"
      aria-label=${translateText("player_classes.title")}
    >
      <div class="flex items-baseline justify-between gap-2 px-1">
        <h2
          class="text-xs font-bold uppercase tracking-[0.18em] text-white/80"
        >
          ${translateText("player_classes.title")}
        </h2>
        <span class="text-[10px] text-white/45 text-right"
          >${translateText("player_classes.ranked_note")}</span
        >
      </div>
      <div
        class="flex sm:grid sm:grid-cols-5 gap-2 overflow-x-auto sm:overflow-visible snap-x snap-mandatory pb-1 -mx-2 px-2 sm:mx-0 sm:px-0 [scrollbar-width:none]"
      >
        ${PLAYER_CLASSES.map((c) => this.renderCard(c, daily))}
      </div>
    </section>`;
  }
}

// Referenced so a future free-class change shows up in review here too.
void ACCOUNT_FREE_CLASSES;
