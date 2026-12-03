// OPENLINKD classes: change class while waiting in a lobby. Picking saves the
// choice (like the play-page picker) and tells the server, which uses the
// class held when the game starts.
import {
  PLAYER_CLASSES,
  type PlayerClass,
} from "@openfront/engine-api/game/PlayerClasses";
import { LitElement, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { unsafeSVG } from "lit/directives/unsafe-svg.js";
import { classDetailsText } from "../ClassDetails";
import {
  PLAYER_CLASS_CHANGED,
  savePlayerClass,
  savedPlayerClass,
} from "../PlayerClassChoice";
import { CLASS_META, classIconSvg } from "../PlayerClassMeta";
import { translateText } from "../Utils";

@customElement("lobby-class-pick")
export class LobbyClassPick extends LitElement {
  @property({ attribute: false }) onPick?: (c: PlayerClass) => void;
  @state() private saved: PlayerClass = savedPlayerClass();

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

  private pick(c: PlayerClass): void {
    if (c === this.saved) return;
    savePlayerClass(c);
    this.saved = c;
    this.onPick?.(c);
  }

  render() {
    if (!this.onPick) return nothing;
    return html`<section
      class="ol-lobby-class rounded-xl border border-white/10 bg-white/5 px-3 py-2"
      aria-label=${translateText("player_classes.title")}
    >
      <div class="flex items-center gap-2 pb-1.5">
        <span
          class="text-[10px] font-bold uppercase tracking-widest text-white/50"
          >Your class</span
        >
        <span class="text-[11px] text-white/40 truncate"
          >Change it any time before the game starts</span
        >
      </div>
      <div class="flex flex-wrap gap-1.5">
        ${PLAYER_CLASSES.map((c) => {
          const m = CLASS_META[c];
          const sel = c === this.saved;
          return html`<button
            class="flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] font-bold min-h-[36px] ${
              sel ? "text-white" : "text-white/80 hover:bg-white/10"
            }"
            style="border-color:${sel ? m.color : "rgba(255,255,255,0.15)"};${
              sel ? `background:${m.color}33` : ""
            }"
            data-lobby-class=${c}
            aria-pressed=${sel ? "true" : "false"}
            title=${classDetailsText(c)}
            @click=${() => this.pick(c)}
          >
            ${unsafeSVG(classIconSvg(c, 16))}
            ${translateText(`player_classes.${c}`)}
          </button>`;
        })}
      </div>
    </section>`;
  }
}
