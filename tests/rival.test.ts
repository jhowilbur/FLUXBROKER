import { describe, expect, it } from "vitest";
import { RIVAL_PROB_MAX, RIVAL_PROB_MIN } from "../src/core/balance";
import { newGame } from "../src/core/state";
import {
  applyEncounter, chooseRivalStance, deployFakeManifest, predictStance,
  resolveStances, rivalWeights,
} from "../src/sim/rival";
import { policyChoose } from "../src/sim/policy";
import type { RivalPersonality, Stance } from "../src/core/types";

const NOW = 1_750_000_000_000;
function fresh(seed = 5, p: RivalPersonality = "broker") {
  const s = newGame(seed, NOW, p);
  s.tutorial.active = false;
  s.regions.moonfen.unlocked = true;
  return s;
}

describe("stance resolution matrix", () => {
  it("raid beats trade, trade beats guard, guard beats raid", () => {
    expect(resolveStances("raid", "trade")).toBe("win");
    expect(resolveStances("trade", "guard")).toBe("win");
    expect(resolveStances("guard", "raid")).toBe("win");
    expect(resolveStances("trade", "raid")).toBe("lose");
    expect(resolveStances("guard", "trade")).toBe("lose");
    expect(resolveStances("raid", "guard")).toBe("lose");
  });
  it("identical stances tie", () => {
    for (const st of ["trade", "guard", "raid"] as Stance[]) {
      expect(resolveStances(st, st)).toBe("tie");
    }
  });
});

describe("rival AI weights", () => {
  it("are valid probabilities within the clamp bounds", () => {
    for (const p of ["predator", "broker", "sentinel", "trickster"] as RivalPersonality[]) {
      const s = fresh(11, p);
      // seed some history
      s.rival.playerHistory = ["trade", "trade", "guard", "raid", "trade"];
      s.rival.rivalHistory = ["raid", "trade", "guard", "raid", "guard"];
      const w = rivalWeights(s);
      const sum = w.trade + w.guard + w.raid;
      expect(sum).toBeCloseTo(1, 6);
      for (const st of ["trade", "guard", "raid"] as Stance[]) {
        expect(w[st]).toBeGreaterThanOrEqual(RIVAL_PROB_MIN - 1e-9);
        expect(w[st]).toBeLessThanOrEqual(RIVAL_PROB_MAX + 1e-9);
      }
    }
  });
  it("personalities differ in base tendencies", () => {
    const pred = rivalWeights(fresh(1, "predator"));
    const brok = rivalWeights(fresh(1, "broker"));
    const sent = rivalWeights(fresh(1, "sentinel"));
    expect(pred.raid).toBeGreaterThan(brok.raid);
    expect(brok.trade).toBeGreaterThan(sent.trade);
    expect(sent.guard).toBeGreaterThan(pred.guard);
  });
  it("predator raids more after repeated player Trade", () => {
    const s = fresh(2, "predator");
    const before = rivalWeights(s).raid;
    s.rival.playerHistory = ["trade", "trade", "trade", "trade", "trade"];
    const after = rivalWeights(s).raid;
    expect(after).toBeGreaterThan(before);
  });
  it("sentinel guards more after losing", () => {
    const s = fresh(3, "sentinel");
    const before = rivalWeights(s).guard;
    // rival lost: rival traded into our raid
    s.rival.rounds.push({ player: "raid", rival: "trade", result: "win", coinDelta: 10, note: "", auto: false });
    const after = rivalWeights(s).guard;
    expect(after).toBeGreaterThan(before);
  });
  it("fake manifest shifts the rival toward raiding phantom caravans", () => {
    const s = fresh(4, "predator");
    s.rival.playerHistory = ["guard", "guard", "guard"];
    const before = rivalWeights(s).raid;
    deployFakeManifest(s);
    const after = rivalWeights(s).raid;
    expect(after).toBeGreaterThan(before);
  });
  it("seeded choice is reproducible and never reads the player's pick", () => {
    const a = fresh(99, "trickster"); const b = fresh(99, "trickster");
    const seqA = Array.from({ length: 20 }, () => chooseRivalStance(a));
    const seqB = Array.from({ length: 20 }, () => chooseRivalStance(b));
    expect(seqA).toEqual(seqB);
    // chooseRivalStance signature takes only state (no player stance argument)
    expect(chooseRivalStance.length).toBe(1);
  });
  it("no deterministic loop: long runs use all three stances", () => {
    for (const p of ["predator", "broker", "sentinel", "trickster"] as RivalPersonality[]) {
      const s = fresh(7, p);
      s.rival.playerHistory = ["trade", "trade", "trade", "trade", "trade"]; // worst case bait
      const seen = new Set<Stance>();
      for (let i = 0; i < 200; i++) seen.add(chooseRivalStance(s));
      expect(seen.size).toBe(3);
    }
  });
});

describe("encounter outcomes", () => {
  it("applies win/lose/tie effects and records history", () => {
    const s = fresh(8);
    s.resources.coin = 1000;
    const round = applyEncounter(s, "guard", "raid", false);
    expect(round.result).toBe("win");
    expect(s.resources.coin).toBeGreaterThan(1000);
    expect(s.rival.wins).toBe(1);
    expect(s.rival.playerHistory).toEqual(["guard"]);
    expect(s.rival.rivalHistory).toEqual(["raid"]);
  });
  it("losses are capped — one round can never end a run", () => {
    const s = fresh(9);
    s.resources.coin = 10_000;
    applyEncounter(s, "trade", "raid", false);
    expect(s.resources.coin).toBeGreaterThanOrEqual(10_000 * 0.88 - 1);
  });
  it("watchtower reduces raid losses", () => {
    const a = fresh(10); const b = fresh(10);
    a.resources.coin = b.resources.coin = 10_000;
    b.facilities.watchtower.level = 5;
    applyEncounter(a, "trade", "raid", false);
    applyEncounter(b, "trade", "raid", false);
    expect(b.resources.coin).toBeGreaterThan(a.resources.coin);
  });
});

describe("intelligence", () => {
  it("prediction returns a stance with confidence, stored for the UI", () => {
    const s = fresh(12);
    const p = predictStance(s);
    expect(["trade", "guard", "raid"]).toContain(p.stance);
    expect(["strong", "moderate", "faint"]).toContain(p.conf);
    expect(s.rival.lastPrediction).toEqual(p);
  });
});

describe("offline policies", () => {
  const POLICIES = ["balanced", "defensive", "cooperative", "opportunistic", "scoutled", "custom"] as const;
  it("every policy returns a valid stance", () => {
    for (const p of POLICIES) {
      const s = fresh(13);
      s.rival.offlinePolicy = p;
      s.rival.intel = 5;
      const st = policyChoose(s);
      expect(["trade", "guard", "raid"]).toContain(st);
    }
  });
  it("defensive guards heavily after rival raids", () => {
    const s = fresh(14);
    s.rival.offlinePolicy = "defensive";
    s.rival.rivalHistory = ["raid", "raid", "raid", "raid"];
    let guards = 0;
    for (let i = 0; i < 100; i++) if (policyChoose(s) === "guard") guards++;
    expect(guards).toBeGreaterThan(60);
  });
  it("cooperative trades while peace holds", () => {
    const s = fresh(15);
    s.rival.offlinePolicy = "cooperative";
    s.rival.rivalHistory = ["trade", "trade", "guard"];
    let trades = 0;
    for (let i = 0; i < 100; i++) if (policyChoose(s) === "trade") trades++;
    expect(trades).toBeGreaterThan(55);
  });
  it("opportunistic raids after repeated rival trade", () => {
    const s = fresh(16);
    s.rival.offlinePolicy = "opportunistic";
    s.rival.rivalHistory = ["trade", "trade", "trade", "trade"];
    let raids = 0;
    for (let i = 0; i < 100; i++) if (policyChoose(s) === "raid") raids++;
    expect(raids).toBeGreaterThan(55);
  });
  it("scout-led consumes intel; falls back gracefully without it", () => {
    const s = fresh(17);
    s.rival.offlinePolicy = "scoutled";
    s.rival.intel = 2;
    policyChoose(s);
    expect(s.rival.intel).toBe(1);
    s.rival.intel = 0;
    expect(["trade", "guard", "raid"]).toContain(policyChoose(s));
    expect(s.rival.intel).toBe(0);
  });
  it("custom weights bias the pick", () => {
    const s = fresh(18);
    s.rival.offlinePolicy = "custom";
    s.rival.customWeights = { trade: 0, guard: 0, raid: 1 };
    let raids = 0;
    for (let i = 0; i < 50; i++) if (policyChoose(s) === "raid") raids++;
    expect(raids).toBeGreaterThan(45);
  });
});
