// OPENLINKD map skin card preview: a small original island drawn in the
// skin's ocean and terrain colors (SVG, no image assets).
import type { MapSkinAttributes } from "@openfront/shared/CosmeticSchemas";
import { html, LitElement, svg, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";

const HEX = /^#[0-9a-fA-F]{6}$/;
const safe = (c: string | undefined, fallback: string) =>
  c !== undefined && HEX.test(c) ? c : fallback;

// Nested island outlines, outermost (sand) to innermost (mountain).
const BANDS = [
  "M18 62 C14 40 30 22 52 20 C70 18 88 28 86 48 C85 64 74 80 56 82 C38 84 21 78 18 62 Z",
  "M26 60 C24 44 36 30 52 28 C66 27 79 35 78 49 C77 61 68 73 55 74 C41 75 28 70 26 60 Z",
  "M36 57 C35 46 43 37 53 36 C63 35 70 41 70 50 C70 59 63 66 54 66 C45 67 37 63 36 57 Z",
  "M46 53 C46 47 50 43 55 43 C60 43 63 47 62 52 C62 57 58 60 54 60 C50 60 46 57 46 53 Z",
];

@customElement("ol-map-skin-swatch")
export class OlMapSkinSwatch extends LitElement {
  @property({ attribute: false }) skin: MapSkinAttributes | null = null;

  createRenderRoot(): HTMLElement {
    return this;
  }

  render(): TemplateResult {
    const s = this.skin;
    if (s === null) return html``;
    const colors = [
      safe(s.sandColor, "#CCCB9E"),
      safe(s.plainsColor, "#BEDC8A"),
      safe(s.highlandColor, "#DCCB9E"),
      safe(s.mountainColor, "#e6e6e6"),
    ];
    return html`<div
      data-map-skin-swatch
      class="w-full h-full rounded-md overflow-hidden"
    >
      <svg
        viewBox="0 0 100 100"
        class="block w-full h-full"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        <rect width="100" height="100" fill=${safe(s.oceanColor, "#4785b5")} />
        <path
          d="M4 20 C14 16 20 24 30 20 M62 90 C72 86 80 94 92 90"
          stroke="#ffffff"
          stroke-opacity="0.25"
          stroke-width="1.2"
          fill="none"
        />
        ${BANDS.map((d, i) => svg`<path d=${d} fill=${colors[i]} />`)}
        <path
          d="M78 12 C84 10 90 14 88 20 C86 25 79 24 77 19 C76 16 76 13 78 12 Z"
          fill=${colors[0]}
        />
        <path
          d="M80 15 C83 14 86 16 85 19 C84 21 81 21 80 19 Z"
          fill=${colors[1]}
        />
      </svg>
    </div>`;
  }
}
