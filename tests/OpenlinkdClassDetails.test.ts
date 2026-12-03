import { describe, expect, it } from "vitest";
import { classDetails } from "../src/client/ClassDetails";

const text = (c: Parameters<typeof classDetails>[0]) =>
  classDetails(c)
    .map((l) => `${l.kind} ${l.name}: ${l.text}`)
    .join("\n");

// The numbers the class picker shows, as measured in OpenlinkdClassesSim.
describe("OPENLINKD class picker details", () => {
  it("Tycoon", () => {
    const t = text("tycoon");
    expect(t).toContain("+25% gold");
    expect(t).toContain("125 gold per tick instead of 100");
    expect(t).toContain("Markets: Passive bonus");
    expect(t).toContain("+3 gold per tick for each City level");
    expect(t).toContain("10% smaller max army");
  });
  it("Warlord", () => {
    const t = text("warlord");
    expect(t).toContain("lose 10% fewer troops");
    expect(t).toContain("move 10% faster");
    expect(t).toContain(
      "+3% troop growth (+15% with 5 posts), up to +30% at 10 posts",
    );
    expect(t).toContain("1.5x conquest gold");
    expect(t).toContain("10% of your max army");
    expect(t).toContain("25% less gold");
  });
  it("Admiral", () => {
    const t = text("admiral");
    expect(t).toContain("6 transport boats at once instead of 3");
    expect(t).toContain("3 tiles every 2 ticks instead of 2");
    expect(t).toContain("first one 125k instead of 250k");
    expect(t).toContain("1.5x health (1,500 instead of 1,000)");
    expect(t).toContain("lose 5% more troops and move 5% slower");
  });
  it("Aviator", () => {
    const t = text("aviator");
    expect(t).toContain("Fly up to 33% of your troops");
    expect(t).toContain("Costs 150k gold, 5 s flight, 60 s cooldown");
    expect(t).toContain("first one 750k instead of 1.5M");
    expect(t).toContain("reload in 45 ticks instead of 90");
    expect(t).toContain("Atom Bombs give the target no inbound warning");
    expect(t).toContain("5% smaller max army");
  });
  it("Commander", () => {
    expect(text("commander")).toContain("No bonuses and no weaknesses");
  });
});
