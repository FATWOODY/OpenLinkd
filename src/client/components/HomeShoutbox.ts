import { LitElement, html } from "lit";
import { customElement, state } from "lit/decorators.js";
import "./ChatBox";

// OPENLINKD homepage shoutbox (OPE-14), under the NEWS banner. Open by
// default on wide screens, folded to its header on phones; the choice is
// remembered.
const KEY = "ol.shoutbox.open";

@customElement("home-shoutbox")
export class HomeShoutbox extends LitElement {
  @state() private open = true;

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    const saved = localStorage.getItem(KEY);
    this.open =
      saved === null
        ? (window.matchMedia?.("(min-width: 1024px)").matches ?? false)
        : saved === "1";
  }

  private toggle() {
    this.open = !this.open;
    localStorage.setItem(KEY, this.open ? "1" : "0");
  }

  render() {
    return html`<section
      class="bg-surface/90 border-y border-white/10 sm:border sm:rounded-xl px-3 py-2"
      aria-label="Shoutbox"
    >
      <button
        class="w-full flex items-center gap-2 text-left"
        @click=${this.toggle}
        aria-expanded=${this.open ? "true" : "false"}
      >
        <span
          class="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold uppercase tracking-widest"
          >Shoutbox</span
        >
        <span class="text-[11px] text-white/45 truncate"
          >Chat with everyone on OPENLINKD</span
        >
        <span class="ml-auto text-white/50 text-xs"
          >${this.open ? "▾" : "▸"}</span
        >
      </button>
      <ol-chat-box
        class="${this.open ? "block" : "hidden"} pt-1.5"
        room="home"
        variant="home"
        .pollMs=${this.open ? 5000 : 0}
      ></ol-chat-box>
    </section>`;
  }
}
