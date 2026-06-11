import { describe, expect, it } from "vitest";
import { newGame } from "../src/core/state";
import {
  canUnlockRegion, facilityVisible, nextLockedRegion, regionRequirementMet,
  resourceVisible,
} from "../src/sim/unlock";
import { beaconRestored } from "../src/sim/prestige";

const NOW = 1_750_000_000_000;
function fresh() {
  const s = newGame(3, NOW);
  s.tutorial.active = false;
  return s;
}

describe("region gating", () => {
  it("ironroot needs Guild Hall 2 + 300 lifetime timber + the unlock cost", () => {
    const s = fresh();
    expect(regionRequirementMet(s, "ironroot")).toBe(false);
    s.facilities.guildhall.level = 2;
    s.lifetime.timber = 300;
    expect(regionRequirementMet(s, "ironroot")).toBe(true);
    expect(canUnlockRegion(s, "ironroot")).toBe(false); // can't afford yet
    s.resources.coin = 100; s.resources.timber = 150;
    expect(canUnlockRegion(s, "ironroot")).toBe(true);
  });
  it("whisperwood needs lifetime iron gear; moonfen needs scout lodge + progress", () => {
    const s = fresh();
    expect(regionRequirementMet(s, "whisperwood")).toBe(false);
    s.lifetime.irongear = 12;
    expect(regionRequirementMet(s, "whisperwood")).toBe(true);
    expect(regionRequirementMet(s, "moonfen")).toBe(false);
    s.facilities.scoutlodge.level = 1;
    s.regions.whisperwood.progress = 35;
    expect(regionRequirementMet(s, "moonfen")).toBe(true);
  });
  it("ashenspire needs moonstone; gloamwild needs a prestige", () => {
    const s = fresh();
    s.lifetime.moonstone = 40;
    expect(regionRequirementMet(s, "ashenspire")).toBe(true);
    expect(regionRequirementMet(s, "gloamwild")).toBe(false);
    s.prestige.resets = 1;
    expect(regionRequirementMet(s, "gloamwild")).toBe(true);
  });
  it("spending resources never re-locks anything (lifetime-based)", () => {
    const s = fresh();
    s.facilities.guildhall.level = 2;
    s.lifetime.timber = 500;
    s.resources.timber = 0; // everything spent
    expect(regionRequirementMet(s, "ironroot")).toBe(true);
  });
  it("nextLockedRegion walks the canonical order", () => {
    const s = fresh();
    expect(nextLockedRegion(s)).toBe("ironroot");
    s.regions.ironroot.unlocked = true;
    expect(nextLockedRegion(s)).toBe("whisperwood");
  });
});

describe("visibility gating", () => {
  it("locked-region facilities and resources stay hidden", () => {
    const s = fresh();
    expect(facilityVisible(s, "lumbercamp")).toBe(true);
    expect(facilityVisible(s, "miningcamp")).toBe(false);
    expect(resourceVisible(s, "coin")).toBe(true);
    expect(resourceVisible(s, "ore")).toBe(false);
    expect(resourceVisible(s, "moonstone")).toBe(false);
    s.regions.ironroot.unlocked = true;
    expect(facilityVisible(s, "miningcamp")).toBe(true);
    expect(resourceVisible(s, "ore")).toBe(true);
  });
  it("provisions appear once the kitchen exists", () => {
    const s = fresh();
    expect(resourceVisible(s, "provisions")).toBe(false);
    s.facilities.kitchen.level = 1;
    expect(resourceVisible(s, "provisions")).toBe(true);
  });
});

describe("prestige gating", () => {
  it("prestige requires a restored beacon", () => {
    const s = fresh();
    expect(beaconRestored(s)).toBe(false);
    s.prestige.beaconsRestoredRun = 1;
    expect(beaconRestored(s)).toBe(true);
  });
});
