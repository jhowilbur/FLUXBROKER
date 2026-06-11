import { describe, expect, it } from "vitest";
import { BEACON_FLAMES_TO_RESTORE } from "../src/core/balance";
import { newGame, createMember } from "../src/core/state";
import {
  buyPrestigeUpgrade, dawnshardPreview, feedBeacon, performPrestige,
  prestigeUpgradeCost, totalFacilityLevels,
} from "../src/sim/prestige";

const NOW = 1_750_000_000_000;

function lateGame() {
  const s = newGame(31, NOW);
  s.tutorial.active = false; s.tutorial.done = true;
  s.lifetime.coin = 150_000;
  s.lifetime.relics = 25;
  for (const r of ["ironroot", "whisperwood", "moonfen", "ashenspire"] as const) s.regions[r].unlocked = true;
  s.facilities.lumbercamp.level = 6;
  s.members.push(createMember(s, "hero"));
  s.research.autocollect = true;
  s.settings.reducedIntensity = true;
  s.stats.coinEarned = 150_000;
  s.milestonesSeen.push("region-ironroot");
  return s;
}

describe("beacon restoration", () => {
  it("consumes flames toward 100% and counts the restoration", () => {
    const s = lateGame();
    s.resources.beaconflame = BEACON_FLAMES_TO_RESTORE;
    feedBeacon(s, BEACON_FLAMES_TO_RESTORE);
    expect(s.prestige.beaconProgress).toBe(100);
    expect(s.prestige.beaconsRestoredRun).toBe(1);
    expect(s.resources.beaconflame).toBe(0);
  });
  it("partial feeding adds partial progress", () => {
    const s = lateGame();
    s.resources.beaconflame = 2;
    feedBeacon(s, 2);
    expect(s.prestige.beaconProgress).toBeCloseTo(25, 5);
  });
});

describe("dawnshard preview", () => {
  it("matches the documented formula", () => {
    const s = lateGame();
    // sqrt(150000/25000)=2.44→2; regions 5−1=4 ×2 = 8; beacons 0; relics 25/10→2
    expect(dawnshardPreview(s)).toBe(2 + 8 + 0 + 2);
    s.resources.beaconflame = BEACON_FLAMES_TO_RESTORE;
    feedBeacon(s, BEACON_FLAMES_TO_RESTORE);
    expect(dawnshardPreview(s)).toBe(2 + 8 + 6 + 2);
  });
  it("shard attunement multiplies the preview", () => {
    const s = lateGame();
    s.prestige.upgrades.shardattune = 2; // +20%
    expect(dawnshardPreview(s)).toBe(Math.floor(12 * 1.2));
  });
});

describe("prestige reset", () => {
  it("resets run progress, keeps permanents/settings/stats/milestones/tutorial", () => {
    const s = lateGame();
    s.resources.beaconflame = BEACON_FLAMES_TO_RESTORE;
    feedBeacon(s, BEACON_FLAMES_TO_RESTORE);
    const expected = dawnshardPreview(s);
    s.prestige.dawnshards = 3;
    s.prestige.upgrades.dawnproduction = 1;

    const next = performPrestige(s, NOW + 1000);
    // reset
    expect(next.resources.timber).toBe(0);
    expect(next.regions.ironroot.unlocked).toBe(false);
    expect(next.members.length).toBe(0);
    expect(next.research.autocollect).toBeUndefined();
    expect(totalFacilityLevels(next)).toBeLessThan(totalFacilityLevels(s));
    // kept
    expect(next.prestige.dawnshards).toBe(3 + expected);
    expect(next.prestige.resets).toBe(1);
    expect(next.prestige.upgrades.dawnproduction).toBe(1);
    expect(next.settings.reducedIntensity).toBe(true);
    expect(next.stats.coinEarned).toBe(150_000);
    expect(next.milestonesSeen).toContain("region-ironroot");
    expect(next.tutorial.done).toBe(true);
    expect(next.tutorial.active).toBe(false);
    // gloamwild requirement now satisfied
    expect(next.prestige.resets >= 1).toBe(true);
  });
  it("performPrestige is only reachable via explicit call (no auto-trigger in sim)", async () => {
    const tick = await import("../src/sim/tick");
    const offline = await import("../src/sim/offline");
    const src = tick.simTick.toString() + offline.simulateOffline.toString();
    expect(src.includes("performPrestige")).toBe(false);
  });
});

describe("permanent upgrades", () => {
  it("cost scales and effects apply post-reset", () => {
    const s = lateGame();
    s.prestige.dawnshards = 20;
    const c0 = prestigeUpgradeCost(s, "oldcoin");
    expect(buyPrestigeUpgrade(s, "oldcoin")).toBe(true);
    expect(prestigeUpgradeCost(s, "oldcoin")).toBeGreaterThan(c0);
    const next = performPrestige(s, NOW + 1);
    expect(next.resources.coin).toBeGreaterThanOrEqual(150); // starting cache applied
  });
  it("respects max level and dawnshard funds", () => {
    const s = lateGame();
    s.prestige.dawnshards = 0;
    expect(buyPrestigeUpgrade(s, "oldcoin")).toBe(false);
    s.prestige.dawnshards = 10_000;
    for (let i = 0; i < 20; i++) buyPrestigeUpgrade(s, "stewardship");
    expect(s.prestige.upgrades.stewardship).toBe(2); // maxLevel
  });
});
