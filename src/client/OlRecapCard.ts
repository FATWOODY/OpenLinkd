// OPENLINKD end-of-game recap card: a shareable PNG drawn on a canvas in the
// browser (nothing uploaded). It shows the result, class, eliminations, land
// held, map and length, with OPENLINKD branding and the game's public link
// (openlinkd.com/game/<id>, the same page the share button copies).
import { PlayerType } from "@openfront/engine-api/game/GameTypes";
import type { PlayerClass } from "@openfront/engine-api/game/PlayerClasses";
import { html, LitElement, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import { ClientEnv } from "./ClientEnv";
import { CLASS_META } from "./PlayerClassMeta";
import { copyToClipboard, showToast, translateText } from "./Utils";
import type { GameView } from "./view";

export interface RecapData {
  username: string;
  won: boolean;
  place: number | null;
  of: number;
  playerClass: PlayerClass;
  className: string;
  eliminations: number;
  tribes: number;
  landPct: number;
  map: string;
  mode: string;
  minutes: number;
  gameId: string;
  url: string;
  dateLabel: string;
  winter: boolean;
}

const ordinal = (n: number) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
};

/** What the card shows, read from the finished game as this client saw it. */
export function recapFrom(game: GameView, won: boolean): RecapData | null {
  const me = game.myPlayer();
  if (!me) return null;
  const rivals = game.players().filter((p) => p.type() !== PlayerType.Bot);
  const myId = me.clientID();
  const killed = game
    .players()
    .filter((p) => myId !== null && !p.isAlive() && p.killedBy() === myId);
  const eliminations = killed.filter((p) => p.type() !== PlayerType.Bot).length;
  const tribes = killed.length - eliminations;
  let place: number | null = won ? 1 : me.deathPosition();
  if (place === null) {
    const alive = rivals
      .filter((p) => p.isAlive())
      .sort((a, b) => b.numTilesOwned() - a.numTilesOwned());
    const i = alive.findIndex((p) => p.id() === me.id());
    place = i >= 0 ? i + 1 : null;
  }
  const land = game.numLandTiles();
  const cfg = game.config().gameConfig();
  const gameId = game.gameID();
  const cls = me.playerClass();
  const now = new Date();
  return {
    username: me.displayName(),
    won,
    place,
    of: rivals.length,
    playerClass: cls,
    className: translateText(`player_classes.${cls}`),
    eliminations,
    tribes,
    landPct: land > 0 ? (me.numTilesOwned() / land) * 100 : 0,
    map: String(cfg.gameMap ?? ""),
    mode: String(cfg.gameMode ?? ""),
    minutes: Math.max(0, Math.round(game.ticks() / 600)),
    gameId,
    url: `${ClientEnv.shareOrigin()}${ClientEnv.gamePath(gameId)}`,
    dateLabel: now.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    }),
    winter: now.getTime() < Date.UTC(2027, 0, 1, 6) && now.getMonth() === 11,
  };
}

/** Draw the 1200x630 card. Original art: gradients, text and simple shapes. */
export function drawRecap(d: RecapData): HTMLCanvasElement {
  const W = 1200;
  const H = 630;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const font = (w: number, s: number) =>
    `${w} ${s}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, d.winter ? "#0b2545" : "#0b1220");
  bg.addColorStop(1, d.winter ? "#13315c" : "#1e1b4b");
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  // Faint hex grid for texture.
  g.strokeStyle = "rgba(255,255,255,0.04)";
  g.lineWidth = 1;
  for (let y = 0; y < H + 60; y += 52) {
    for (let x = (y / 52) % 2 ? 30 : 0; x < W + 60; x += 60) {
      g.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 3) * k + Math.PI / 6;
        const px = x + 26 * Math.cos(a);
        const py = y + 26 * Math.sin(a);
        if (k === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
      g.stroke();
    }
  }
  if (d.winter) {
    g.fillStyle = "rgba(255,255,255,0.55)";
    // Deterministic scatter (no Math.random: the same game draws the same card).
    const rnd = (n: number) => {
      const v = Math.sin(n * 12.9898) * 43758.5453;
      return v - Math.floor(v);
    };
    for (let i = 0; i < 90; i++) {
      const x = rnd(i + 1) * W;
      const y = rnd(i + 101) * H;
      g.beginPath();
      g.arc(x, y, 1 + (i % 3), 0, Math.PI * 2);
      g.fill();
    }
  }
  const accent = d.won ? "#fbbf24" : CLASS_META[d.playerClass].color;
  // Header: wordmark and date.
  g.fillStyle = "#ffffff";
  g.font = font(900, 40);
  g.textBaseline = "alphabetic";
  g.fillText("OPENLINKD", 60, 82);
  g.fillStyle = "rgba(255,255,255,0.6)";
  g.font = font(500, 22);
  const sub = d.winter ? `Winter 2026 · ${d.dateLabel}` : d.dateLabel;
  g.textAlign = "right";
  g.fillText(sub, W - 60, 80);
  g.textAlign = "left";
  // Result.
  const placeText = d.won
    ? "VICTORY"
    : d.place
      ? `${ordinal(d.place)} PLACE`
      : "DEFEAT";
  g.fillStyle = accent;
  g.font = font(900, 104);
  g.fillText(placeText, 60, 220);
  g.fillStyle = "rgba(255,255,255,0.85)";
  g.font = font(600, 30);
  const who =
    d.username.length > 28 ? `${d.username.slice(0, 27)}…` : d.username;
  const ofText = d.place && d.of > 1 ? ` · ${ordinal(d.place)} of ${d.of}` : "";
  g.fillText(`${who}${ofText}`, 64, 268);
  // Class chip.
  const cc = CLASS_META[d.playerClass].color;
  g.font = font(800, 24);
  const chipW = g.measureText(d.className.toUpperCase()).width + 40;
  g.fillStyle = `${cc}33`;
  g.strokeStyle = cc;
  g.lineWidth = 2;
  g.beginPath();
  g.roundRect(60, 292, chipW, 44, 22);
  g.fill();
  g.stroke();
  g.fillStyle = cc;
  g.fillText(d.className.toUpperCase(), 80, 323);
  // Stat tiles.
  const stats: [string, string][] = [
    ["Eliminations", String(d.eliminations)],
    [
      "Land held",
      `${d.landPct < 10 ? d.landPct.toFixed(1) : Math.round(d.landPct)}%`,
    ],
    ["Map", d.map || "-"],
    ["Length", `${d.minutes} min`],
  ];
  const tw = (W - 120 - 3 * 20) / 4;
  stats.forEach(([label, value], i) => {
    const x = 60 + i * (tw + 20);
    const y = 380;
    g.fillStyle = "rgba(255,255,255,0.07)";
    g.strokeStyle = "rgba(255,255,255,0.15)";
    g.lineWidth = 1.5;
    g.beginPath();
    g.roundRect(x, y, tw, 130, 18);
    g.fill();
    g.stroke();
    g.fillStyle = "rgba(255,255,255,0.6)";
    g.font = font(600, 20);
    g.fillText(label.toUpperCase(), x + 22, y + 40);
    g.fillStyle = "#ffffff";
    let size = 52;
    g.font = font(800, size);
    while (g.measureText(value).width > tw - 44 && size > 20) {
      size -= 2;
      g.font = font(800, size);
    }
    g.fillText(value, x + 22, y + 102);
  });
  // Footer: the URL.
  g.fillStyle = accent;
  g.fillRect(0, H - 70, W, 3);
  g.fillStyle = "rgba(255,255,255,0.9)";
  g.font = font(700, 26);
  g.fillText("openlinkd.com", 60, H - 26);
  g.fillStyle = "rgba(255,255,255,0.5)";
  g.font = font(500, 20);
  g.textAlign = "right";
  g.fillText(d.url.replace(/^https?:\/\//, ""), W - 60, H - 28);
  g.textAlign = "left";
  return c;
}

const toBlob = (c: HTMLCanvasElement) =>
  new Promise<Blob | null>((r) => c.toBlob((b) => r(b), "image/png"));

@customElement("ol-recap-card")
export class OlRecapCard extends LitElement {
  @state() private data: RecapData | null = null;
  @state() private src = "";
  private canvas: HTMLCanvasElement | null = null;

  createRenderRoot() {
    return this;
  }

  open(d: RecapData) {
    this.data = d;
    this.canvas = drawRecap(d);
    this.src = this.canvas.toDataURL("image/png");
  }

  close() {
    this.data = null;
    this.src = "";
    this.canvas = null;
  }

  private fileName() {
    return `openlinkd-recap-${this.data?.gameId ?? "game"}.png`;
  }

  private download() {
    if (!this.src) return;
    const a = document.createElement("a");
    a.href = this.src;
    a.download = this.fileName();
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  private async copyImage() {
    const blob = this.canvas ? await toBlob(this.canvas) : null;
    try {
      if (!blob || typeof ClipboardItem === "undefined") throw new Error("no");
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": blob }),
      ]);
      showToast("Recap image copied.", "green", 3000);
    } catch {
      showToast("This browser can't copy images. Use Download.", "red", 4000);
    }
  }

  private async share() {
    const d = this.data;
    if (!d) return;
    const blob = this.canvas ? await toBlob(this.canvas) : null;
    const text = d.won
      ? `I won a game of OPENLINKD on ${d.map}!`
      : `I placed ${d.place ? ordinal(d.place) : ""} in OPENLINKD on ${d.map}.`;
    try {
      const file = blob
        ? new File([blob], this.fileName(), { type: "image/png" })
        : null;
      if (file && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text, url: d.url });
        return;
      }
      if (navigator.share) {
        await navigator.share({ text, url: d.url });
        return;
      }
      throw new Error("no share");
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return;
      await copyToClipboard(`${text} ${d.url}`);
      showToast("Link copied.", "green", 3000);
    }
  }

  private async copyLink() {
    if (!this.data) return;
    await copyToClipboard(this.data.url);
    showToast("Game link copied.", "green", 3000);
  }

  render() {
    if (!this.data) return nothing;
    const btn =
      "rounded-lg px-3 py-2 text-sm font-bold text-white bg-white/10 hover:bg-white/20 border border-white/15";
    return html`<div
      class="fixed inset-0 z-[10020] bg-black/70 flex items-center justify-center p-4"
      data-recap
      @click=${(e: Event) => {
        if (e.target === e.currentTarget) this.close();
      }}
    >
      <div
        class="w-[min(96vw,760px)] rounded-xl bg-gray-900 border border-white/15 p-4 flex flex-col gap-3"
      >
        <div class="flex items-center justify-between">
          <h3 class="m-0 text-lg font-bold text-white">Game recap</h3>
          <button
            class="text-white/70 hover:text-white text-xl leading-none px-2"
            aria-label="Close"
            @click=${() => this.close()}
          >
            ×
          </button>
        </div>
        <img
          src=${this.src}
          alt="Game recap card"
          class="w-full rounded-lg border border-white/10"
          data-recap-img
        />
        <div class="flex flex-wrap gap-2 justify-end">
          <button
            class=${btn}
            data-recap-download
            @click=${() => this.download()}
          >
            Download PNG
          </button>
          <button class=${btn} data-recap-copy @click=${() => this.copyImage()}>
            Copy image
          </button>
          <button class=${btn} data-recap-link @click=${() => this.copyLink()}>
            Copy link
          </button>
          <button
            class="rounded-lg px-3 py-2 text-sm font-bold text-white bg-sky-600 hover:bg-sky-500"
            data-recap-share
            @click=${() => this.share()}
          >
            Share
          </button>
        </div>
      </div>
    </div>`;
  }
}
