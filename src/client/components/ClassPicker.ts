// OPENLINKD classes: the "Choose your class" row on the play page.
import {
  PLAYER_CLASSES,
  type PlayerClass,
} from "@openfront/engine-api/game/PlayerClasses";
import { LitElement, html } from "lit";
import { customElement, state } from "lit/decorators.js";
import { unsafeSVG } from "lit/directives/unsafe-svg.js";
import { classDetails, classDetailsText } from "../ClassDetails";
import {
  PLAYER_CLASS_CHANGED,
  savePlayerClass,
  savedPlayerClass,
} from "../PlayerClassChoice";
import { CLASS_META, classIconSvg } from "../PlayerClassMeta";
import { translateText } from "../Utils";

// Every class is free for every player (no locks, no shop, no rotation).
const CHECK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;

@customElement("class-picker")
export class ClassPicker extends LitElement {
  @state() private saved: PlayerClass = savedPlayerClass();
  @state() private detailsOpen = true;

  createRenderRoot() {
    return this;
  }

  private readonly onChanged = () => {
    this.saved = savedPlayerClass();
  };

  connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener(PLAYER_CLASS_CHANGED, this.onChanged);
    this.saved = savedPlayerClass();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener(PLAYER_CLASS_CHANGED, this.onChanged);
  }

  private get selected(): PlayerClass {
    return this.saved;
  }

  private select(c: PlayerClass): void {
    savePlayerClass(c);
    this.saved = c;
  }

  private renderButton(c: PlayerClass, color: string) {
    const base =
      "w-full h-9 rounded-lg text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors";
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

  private renderCard(c: PlayerClass) {
    const m = CLASS_META[c];
    const isSel = this.selected === c;
    return html`<div
      class="class-card relative snap-start shrink-0 w-[44%] min-[480px]:w-[30%] sm:w-auto flex flex-col gap-2 p-2.5 rounded-xl border bg-surface/90 transition-shadow"
      data-class=${c}
      title=${`${translateText(`player_classes.${c}`)}\n${classDetailsText(c)}`}
      style="border-color:${isSel ? m.color : "rgba(255,255,255,0.1)"};${
        isSel ? `box-shadow:0 0 0 1px ${m.color},0 0 18px ${m.color}40;` : ""
      }"
      @click=${(e: Event) => {
        if ((e.target as HTMLElement).closest("button")) return;
        this.select(c);
      }}
    >
      <div class="flex items-center gap-2">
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
      <ul class="flex-1 text-[11px] leading-snug space-y-0.5 text-white/80">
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
      ${this.renderButton(c, m.color)}
    </div>`;
  }

  // Full perk list with the real numbers, for the selected class.
  private renderDetails(c: PlayerClass) {
    const m = CLASS_META[c];
    const lines = classDetails(c);
    return html`<div
      class="ol-class-details rounded-xl border bg-surface/90 px-3 py-2"
      style="border-color:${m.color}55"
      data-details-class=${c}
    >
      <button
        class="w-full flex items-center justify-between gap-2 text-left"
        aria-expanded=${this.detailsOpen ? "true" : "false"}
        @click=${() => (this.detailsOpen = !this.detailsOpen)}
      >
        <span class="text-[11px] font-bold uppercase tracking-wider"
          ><span style="color:${m.color}"
            >${translateText(`player_classes.${c}`)}</span
          >
          <span class="text-white/60">perks in detail</span></span
        >
        <span class="text-[11px] text-white/50"
          >${this.detailsOpen ? "Hide" : "Show"}</span
        >
      </button>
      ${
        this.detailsOpen
          ? html`<ul
                class="mt-1.5 grid gap-1 sm:grid-cols-2 text-[11px] leading-snug"
              >
                ${lines.map(
                  (l) =>
                    html`<li class="flex gap-1.5" data-perk=${l.name}>
                      <span
                        class="font-bold ${
                          l.kind === "minus"
                            ? "text-red-400"
                            : l.kind === "plus"
                              ? "text-emerald-400"
                              : "text-white/50"
                        }"
                        >${l.kind === "minus" ? "-" : l.kind === "plus" ? "+" : "="}</span
                      >
                      <span class="text-white/80"
                        ><b class="text-white">${l.name}:</b> ${l.text}</span
                      >
                    </li>`,
                )}
              </ul>
              <p class="mt-1.5 text-[10px] text-white/45">
                Markets, Barracks and Trophy Hall are passive class bonuses, not
                buildings. You can change class in the lobby until the game
                starts. 10 ticks = 1 second.
              </p>`
          : ""
      }
    </div>`;
  }

  render() {
    return html`<section
      class="px-2 lg:px-0 flex flex-col gap-2"
      aria-label=${translateText("player_classes.title")}
    >
      <div class="flex items-baseline justify-between gap-2 px-1">
        <h2 class="text-xs font-bold uppercase tracking-[0.18em] text-white/80">
          ${translateText("player_classes.title")}
        </h2>
        <span class="text-[10px] text-white/45 text-right"
          >${translateText("player_classes.ranked_note")}</span
        >
      </div>
      <div
        class="flex sm:grid sm:grid-cols-5 gap-2 overflow-x-auto sm:overflow-visible snap-x snap-mandatory pb-1 -mx-2 px-2 sm:mx-0 sm:px-0 [scrollbar-width:none]"
      >
        ${PLAYER_CLASSES.map((c) => this.renderCard(c))}
      </div>
      ${this.renderDetails(this.selected)}
    </section>`;
  }
}
