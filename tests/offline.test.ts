import { describe, expect, it } from "vitest";
import { OFFLINE_CAP_HOURS } from "../src/core/balance";
import { newGame, createMember, offlineEfficiency, storageCap } from "../src/core/state";
import { simulateAbsence, simulateOffline } from "../src/sim/offline";
import { startExpedition } from "../src/sim/expedition";
import { simTick } from "../src/sim/tick";

const NOW = 1_750_000_000_000;

function fresh(seed = 7) {
  const s = newGame(seed, NOW);
  s.tutorial.active = false;
  return s;
}

describe("offline progression", () => {
  it("accumulates resources straight to storage during absence", () => {
    const s = fresh();
    const report = simulateAbsence(s, 1, NOW)!; // 1 hour away
    expect(report).not.toBeNull();
    // 0.8/s × 3600 × 0.5 eff = 1440, capped by warehouse (240)
    expect(s.resources.timber).toBe(storageCap(s, "timber"));
    expect(report.gains.timber).toBe(storageCap(s, "timber"));
    expect(report.overflowLost.timber).toBeGreaterThan(0); // overflow reported
    expect(s.buffers.lumbercamp ?? 0).toBe(0);             // buffers bypassed
  });
  it("applies the offline efficiency multiplier", () => {
    const s = fresh();
    expect(offlineEfficiency(s)).toBeCloseTo(0.5, 5);
    simulateAbsence(s, 0.05, NOW); // 3 minutes
    expect(s.resources.timber).toBeCloseTo(0.8 * 180 * 0.5, 0);
  });
  it("research raises offline efficiency", () => {
    const s = fresh();
    s.research.offlinelog1 = true;
    expect(offlineEfficiency(s)).toBeCloseTo(0.65, 5);
  });
  it("enforces the 12h cap and flags it", () => {
    const s = fresh();
    s.lastActive = NOW - 48 * 3600 * 1000; // 48h away
    const report = simulateOffline(s, NOW)!;
    expect(report.capped).toBe(true);
    expect(report.elapsed).toBe(OFFLINE_CAP_HOURS * 3600);
  });
  it("rejects negative elapsed time safely", () => {
    const s = fresh();
    s.lastActive = NOW + 60_000; // clock went backwards
    const before = s.resources.timber;
    const report = simulateOffline(s, NOW);
    expect(report).toBeNull();
    expect(s.resources.timber).toBe(before);
    expect(s.lastActive).toBeGreaterThanOrEqual(NOW); // monotonic
  });
  it("short absences (<60s) apply silently without a summary", () => {
    const s = fresh();
    s.lastActive = NOW - 30_000;
    const report = simulateOffline(s, NOW);
    expect(report).toBeNull();
    expect(s.resources.timber).toBeGreaterThan(0); // still simulated
  });
  it("resolves expeditions that complete while away", () => {
    const s = fresh();
    const hero = createMember(s, "hero");
    s.members.push(hero);
    s.resources.provisions = 50;
    const run = startExpedition(s, "mosslight", [hero.id], "balanced", 0, 0, false);
    expect("error" in run).toBe(false);
    const report = simulateAbsence(s, 1, NOW)!;
    expect(report.expeditions.length).toBe(1);
    expect(s.expeditions.length).toBe(0);
    expect(["poor", "fair", "good", "great"]).toContain(report.expeditions[0].tier);
  });
  it("resolves rival encounters offline using the policy, capped", () => {
    const s = fresh();
    s.regions.moonfen.unlocked = true;
    s.rival.offlinePolicy = "defensive";
    const report = simulateAbsence(s, 12, NOW)!;
    expect(report.rivalRounds.length).toBeGreaterThan(0);
    expect(report.rivalRounds.length).toBeLessThanOrEqual(40);
    expect(report.policyUsed).toBe("defensive");
    expect(report.rivalRounds.every((r) => ["win", "lose", "tie"].includes(r.result))).toBe(true);
    // the cap limits APPLIED encounters, not just the report (honesty)
    expect(s.stats.rivalRounds).toBe(report.rivalRounds.length);
  });
  it("a pending encounter is resolved by policy when the player leaves", () => {
    const s = fresh();
    s.regions.moonfen.unlocked = true;
    s.rival.pending = true;
    s.rival.pendingGrace = 90;
    const report = simulateAbsence(s, 0.5, NOW)!;
    expect(s.rival.pending).toBe(false);
    expect(report.rivalRounds.length).toBeGreaterThanOrEqual(1);
    expect(report.rivalRounds[0].auto).toBe(true);
  });
  it("applies neutral baselines for missions missed while away", () => {
    const s = fresh();
    s.regions.whisperwood.unlocked = true;
    const report = simulateAbsence(s, 2, NOW)!;
    expect(report.missions.count).toBeGreaterThan(0);
    expect(report.missions.count).toBeLessThanOrEqual(8);
    expect((report.missions.rewards.coin ?? 0)).toBeGreaterThan(0);
  });
  it("is reproducible for a given seed", () => {
    const a = fresh(123); const b = fresh(123);
    a.regions.moonfen.unlocked = b.regions.moonfen.unlocked = true;
    const ra = simulateAbsence(a, 6, NOW)!;
    const rb = simulateAbsence(b, 6, NOW)!;
    expect(ra.gains).toEqual(rb.gains);
    expect(ra.rivalRounds.map((r) => r.rival)).toEqual(rb.rivalRounds.map((r) => r.rival));
  });
  it("offline ≥ doing nothing online (buffer trickle) over the same window", () => {
    const online = fresh(9); const offline = fresh(9);
    // online: never collect for 2 hours (buffer + 50% trickle, then cap)
    for (let i = 0; i < 240; i++) simTick(online, 30, { offline: false, efficiency: 1 });
    simulateAbsence(offline, 2, NOW);
    const onlineTotal = online.resources.timber + (online.buffers.lumbercamp ?? 0);
    expect(offline.resources.timber).toBeGreaterThanOrEqual(Math.min(onlineTotal, storageCap(offline, "timber")) - 1);
  });
});
