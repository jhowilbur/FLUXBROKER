import { describe, expect, it } from "vitest";
import { newGame, createMember } from "../src/core/state";
import { applyBaseline } from "../src/mission/missions";
import { missionPool } from "../src/sim/unlock";
import { startExpedition, resolveExpedition } from "../src/sim/expedition";
import type { ExpeditionRun, MissionType } from "../src/core/types";

const NOW = 1_750_000_000_000;
const ALL: MissionType[] = ["ritual", "rush", "ambush", "rescue", "hunt", "defense"];

function fresh(seed = 91) {
  const s = newGame(seed, NOW);
  s.tutorial.active = false;
  return s;
}

describe("mission baselines", () => {
  it("every type resolves to a non-negative neutral reward", () => {
    for (const type of ALL) {
      const s = fresh();
      s.regions.moonfen.unlocked = true;
      const before = { ...s.resources };
      const o = applyBaseline(s, type);
      expect(o.aborted).toBe(true);
      for (const res of Object.keys(s.resources) as (keyof typeof s.resources)[]) {
        expect(s.resources[res]).toBeGreaterThanOrEqual(before[res]);
      }
      expect(o.summary.length).toBeGreaterThan(5);
    }
  });
  it("locked-region resources never leak through baselines", () => {
    const s = fresh(); // only mosslight unlocked
    applyBaseline(s, "rush");
    applyBaseline(s, "hunt");
    expect(s.resources.moonstone).toBe(0);
    expect(s.resources.relics).toBe(0);
  });
});

describe("mission pool gating", () => {
  it("grows with progression", () => {
    const s = fresh();
    expect(missionPool(s)).toEqual(["ritual", "ambush", "rescue"]);
    s.regions.moonfen.unlocked = true;
    expect(missionPool(s)).toContain("rush");
    expect(missionPool(s)).toContain("hunt");
    expect(missionPool(s)).not.toContain("defense");
    s.regions.ashenspire.unlocked = true;
    expect(missionPool(s)).toContain("defense");
  });
});

describe("gloamwild deep delve", () => {
  function delveOnce(s: ReturnType<typeof fresh>): ReturnType<typeof resolveExpedition> {
    const run = startExpedition(s, "gloamwild", s.members.map((m) => m.id), "balanced", 0, 0, false) as ExpeditionRun;
    expect("error" in run).toBe(false);
    return resolveExpedition(s, run);
  }
  function delver(seed: number) {
    const s = fresh(seed);
    s.regions.gloamwild.unlocked = true;
    s.resources.provisions = 10_000;
    for (let i = 0; i < 3; i++) {
      const h = createMember(s, "hero");
      h.level = 40; h.trait = "steady"; // overwhelming strength → non-poor tiers
      s.members.push(h);
    }
    return s;
  }
  it("successful delves increase depth; depth raises rewards", () => {
    const s = delver(7);
    expect(s.gloamDepth).toBe(0);
    const first = delveOnce(s);
    expect(first.tier).not.toBe("poor");
    expect(s.gloamDepth).toBe(1);
    // same-seeded fresh state at depth 10 must outpay depth 0
    const a = delver(123);
    const b = delver(123);
    b.gloamDepth = 10;
    const ra = delveOnce(a);
    const rb = delveOnce(b);
    expect(rb.rewards.coin ?? 0).toBeGreaterThan(ra.rewards.coin ?? 0);
    expect(b.stats.deepestDelve).toBe(11);
  });
  it("depth raises danger (difficulty scales)", () => {
    // a weak party that clears depth 0 should fail far depths
    const s = fresh(55);
    s.regions.gloamwild.unlocked = true;
    s.resources.provisions = 10_000;
    const h = createMember(s, "hero");
    h.level = 30; s.members.push(h);
    s.gloamDepth = 60; // ×8.2 difficulty
    const run = startExpedition(s, "gloamwild", [h.id], "balanced", 0, 0, false) as ExpeditionRun;
    const r = resolveExpedition(s, run);
    expect(r.tier).toBe("poor");
    expect(s.gloamDepth).toBe(60); // poor delves do not go deeper
  });
  it("depth resets on prestige", async () => {
    const { performPrestige } = await import("../src/sim/prestige");
    const s = delver(9);
    s.gloamDepth = 5;
    s.stats.deepestDelve = 5;
    s.prestige.beaconsRestoredRun = 1;
    const next = performPrestige(s, NOW + 1);
    expect(next.gloamDepth).toBe(0);    // depth resets with the run
    expect(next.stats.deepestDelve).toBe(5); // the record survives (stats kept)
  });
});
