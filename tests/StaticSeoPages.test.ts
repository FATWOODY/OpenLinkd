import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

const root = path.join(__dirname, "..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf-8");

describe("OPENLINKD SEO", () => {
  it("serves the title, a real h1 and a description in the HTML itself", () => {
    const html = read("index.html");
    expect(html).toContain(
      '<title data-i18n="main.title">OPENLINKD - Free Multiplayer Strategy .io Game</title>',
    );
    expect(html).toMatch(/<h1[^>]*>\s*OPENLINKD: free multiplayer strategy/);
    expect(html).toContain("OPENLINKD is a free real-time strategy .io game");
    expect(html).toContain('href="/how-to-play"');
    expect(html).toContain('href="/faq"');
    const en = JSON.parse(read("resources/lang/en.json"));
    expect(en.main.title).toBe(
      "OPENLINKD - Free Multiplayer Strategy .io Game",
    );
  });

  it("has static How to play and FAQ pages listed in the sitemap", () => {
    const sitemap = read("resources/public/sitemap.xml");
    expect(sitemap).toContain("https://openlinkd.com/how-to-play");
    expect(sitemap).toContain("https://openlinkd.com/faq");
    for (const f of ["how-to-play", "faq"]) {
      const html = read(`resources/public/${f}.html`);
      expect(html).toContain(
        `<link rel="canonical" href="https://openlinkd.com/${f}" />`,
      );
      expect(html).toMatch(/<h1>[^<]+<\/h1>/);
      expect(html).toContain('href="/"');
      expect(html).not.toContain("<script src");
    }
  });

  it("keeps the Saturday Showdown facts in line with the tournament rules", () => {
    const rules = read("shop-api/src/tournaments.js");
    expect(rules).toContain("startHour: 20, endHour: 22");
    for (const f of ["how-to-play", "faq"]) {
      const html = read(`resources/public/${f}.html`);
      expect(html).toContain("8:00 to 10:00 PM Central");
    }
  });

  it("states the win bar and lobby wait the game really uses", () => {
    expect(read("packages/engine-lib/src/configuration/Config.ts")).toContain(
      "PERCENT_TILES_OWNED_TO_WIN = 80",
    );
    expect(read("resources/public/faq.html")).toContain("more than 80%");
  });
});
