import { describe, expect, it } from "vitest";
import { newGame, createMember } from "../src/core/state";
import { expeditionDuration, provisionCost, resolveExpedition, startExpedition } from "../src/sim/expedition";
import { simTick } from "../src/sim/tick";
import type { ExpeditionRun } from "../src/core/types";

const NOW = 1_750_000_000_000;
const ONLINE = { offline: false, efficiency: 1 };

function withHeroes(n: number, seed = 21) {
  const s = newGame(seed, NOW);
  s.tutorial.active = false;
  for (let i = 0; i < n; i++) {
    const h = createMember(s, "hero");
    h.trait = "steady";
    s.members.push(h);
  }
  s.resources.provisions = 200;
  return s;
}

describe("expedition start", () => {
  it("consumes provisions and marks heroes busy", () => {
    const s = withHeroes(1);
    const cost = provisionCost(s, "mosslight", 1, "balanced");
    const run = startExpedition(s, "mosslight", [s.members[0].id], "balanced", 0, 0, false);
    expect("error" in run).toBe(false);
    expect(s.resources.provisions).toBe(200 - cost);
    expect(s.members[0].status).toBe("expedition");
    expect(s.expeditions.length).toBe(1);
  });
  it("rejects locked regions, busy heroes, and missing provisions", () => {
    const s = withHeroes(1);
    expect("error" in startExpedition(s, "ironroot", [s.members[0].id], "balanced", 0, 0, false)).toBe(true);
    s.resources.provisions = 0;
    expect("error" in startExpedition(s, "mosslight", [s.members[0].id], "balanced", 0, 0, false)).toBe(true);
    s.resources.provisions = 200;
    const ok = startExpedition(s, "mosslight", [s.members[0].id], "balanced", 0, 0, false);
    expect("error" in ok).toBe(false);
    expect("error" in startExpedition(s, "mosslight", [s.members[0].id], "balanced", 0, 0, false)).toBe(true);
  });
  it("rationing research reduces provision cost", () => {
    const s = withHeroes(1);
    const before = provisionCost(s, "mosslight", 1, "balanced");
    s.research.rationing = true;
    expect(provisionCost(s, "mosslight", 1, "balanced")).toBeLessThan(before);
  });
  it("cartography speeds expeditions", () => {
    const s = withHeroes(1);
    const before = expeditionDuration(s, "mosslight");
    s.research.cartography = true;
    expect(expeditionDuration(s, "mosslight")).toBeLessThan(before);
  });
});

describe("expedition completion", () => {
  it("completes via the timer and applies rewards + xp", () => {
    const s = withHeroes(1);
    const run = startExpedition(s, "mosslight", [s.members[0].id], "balanced", 0, 0, false) as ExpeditionRun;
    const ev = simTick(s, run.duration + 1, ONLINE);
    expect(ev.expeditionResults.length).toBe(1);
    const r = ev.expeditionResults[0];
    expect(Object.keys(r.rewards).length).toBeGreaterThan(0);
    expect(s.members[0].xp + (s.members[0].level - 1) * 25).toBeGreaterThan(0);
    expect(["idle", "resting"]).toContain(s.members[0].status);
    expect(s.regions.mosslight.progress).toBeGreaterThan(0);
  });
  it("policies shape outcomes (cautious ≈ no injuries; relic policy boosts relics)", () => {
    let injuriesCautious = 0; let relicsFocused = 0; let relicsBalanced = 0;
    for (let seed = 0; seed < 40; seed++) {
      const s = withHeroes(2, 1000 + seed);
      s.regions.ironroot.unlocked = true;
      const ids = s.members.map((m) => m.id);
      const run = startExpedition(s, "ironroot", ids, "cautious", 0, 0, false) as ExpeditionRun;
      const result = resolveExpedition(s, run);
      injuriesCautious += result.injured.length;

      const s2 = withHeroes(2, 2000 + seed);
      s2.regions.ironroot.unlocked = true;
      const run2 = startExpedition(s2, "ironroot", s2.members.map((m) => m.id), "relic", 0, 0, false) as ExpeditionRun;
      relicsFocused += resolveExpedition(s2, run2).rewards.relics ?? 0;

      const s3 = withHeroes(2, 2000 + seed);
      s3.regions.ironroot.unlocked = true;
      const run3 = startExpedition(s3, "ironroot", s3.members.map((m) => m.id), "balanced", 0, 0, false) as ExpeditionRun;
      relicsBalanced += resolveExpedition(s3, run3).rewards.relics ?? 0;
    }
    expect(injuriesCautious).toBeLessThanOrEqual(3);
    expect(relicsFocused).toBeGreaterThan(relicsBalanced);
  });
  it("gear raises strength → better average tiers", () => {
    const tierRank = { poor: 0, fair: 1, good: 2, great: 3 };
    let withGear = 0; let without = 0;
    for (let seed = 0; seed < 40; seed++) {
      const a = withHeroes(1, 3000 + seed);
      a.resources.irongear = 1;
      const ra = startExpedition(a, "mosslight", [a.members[0].id], "balanced", 1, 0, false) as ExpeditionRun;
      withGear += tierRank[resolveExpedition(a, ra).tier];
      const b = withHeroes(1, 3000 + seed);
      const rb = startExpedition(b, "mosslight", [b.members[0].id], "balanced", 0, 0, false) as ExpeditionRun;
      without += tierRank[resolveExpedition(b, rb).tier];
    }
    expect(withGear).toBeGreaterThan(without);
  });
  it("auto-repeat restarts when manager + research + provisions allow", () => {
    const s = withHeroes(1);
    s.research.autoexpedition = true;
    s.managers.scoutcaptain = true;
    s.managerSlots = ["scoutcaptain"];
    const run = startExpedition(s, "mosslight", [s.members[0].id], "cautious", 0, 0, true) as ExpeditionRun;
    simTick(s, run.duration + 1, ONLINE);
    expect(s.expeditions.length).toBe(1); // re-chained
    expect(s.stats.expeditionsStarted).toBe(2);
  });
  it("heroes level up across repeated expeditions", () => {
    const s = withHeroes(1, 77);
    s.resources.provisions = 10_000;
    for (let i = 0; i < 12; i++) {
      const run = startExpedition(s, "mosslight", [s.members[0].id], "cautious", 0, 0, false);
      if ("error" in run) break;
      simTick(s, run.duration + 1, ONLINE);
      s.members[0].status = "idle"; s.members[0].restRemaining = 0;
    }
    expect(s.members[0].level).toBeGreaterThan(1);
  });
});
