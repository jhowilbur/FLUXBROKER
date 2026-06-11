// Offline progression: replay the SAME simTick in coarse chunks with an
// efficiency multiplier, then stage a collectible report (OFFLINE_SIMULATION.md).

import {
  MISSION_BASELINES, MISSION_INTERVAL, MISSION_OFFLINE_MAX, OFFLINE_CAP_HOURS,
  OFFLINE_CHUNK_TARGET, OFFLINE_MAX_CHUNKS, OFFLINE_MIN_SECONDS, RIVAL_OFFLINE_MAX,
} from "../core/balance";
import type { GameState, OfflineReport, ResourceId } from "../core/types";
import { addResource, offlineEfficiency } from "../core/state";
import { simTick } from "./tick";
import { checkMilestones } from "./milestones";
import { missionPool } from "./unlock";

/**
 * Simulate `elapsedSec` of absence. Mutates state (production, expeditions,
 * rival, recovery) and returns a report. Gains are applied directly except the
 * summary's headline resources which are ALSO tallied for display; the report
 * is staged on state.pendingOffline so the UI can show a Collect moment.
 */
export function simulateOffline(s: GameState, nowMs: number): OfflineReport | null {
  const rawElapsed = (nowMs - s.lastActive) / 1000;
  s.lastActive = Math.max(s.lastActive, nowMs);
  if (rawElapsed < 0) return null;                       // clock went backwards
  const capSec = OFFLINE_CAP_HOURS * 3600;
  const capped = rawElapsed > capSec;
  const elapsed = Math.min(rawElapsed, capSec);
  if (elapsed < OFFLINE_MIN_SECONDS) {
    // short absence: simulate silently, no summary
    if (elapsed > 0) runChunks(s, elapsed);
    return null;
  }

  const before = { ...s.resources };
  const beforeIntel = s.rival.intel;
  const report = runChunks(s, elapsed);
  report.capped = capped;

  // headline gains = post − pre (collect-style display; already applied)
  for (const res of Object.keys(s.resources) as ResourceId[]) {
    const d = s.resources[res] - before[res];
    if (d > 0.5) report.gains[res] = Math.floor(d);
    else if (d < -0.5 && res === "provisions") report.provisionsUsed = Math.floor(-d);
  }
  if (s.rival.intel - beforeIntel >= 1) report.gains["coin"] = report.gains["coin"]; // intel shown separately in UI

  // missed active missions → neutral baseline aggregate
  if (s.regions.whisperwood.unlocked && s.settings.missionNotifications) {
    const count = Math.min(MISSION_OFFLINE_MAX, Math.floor(elapsed / MISSION_INTERVAL));
    if (count > 0) {
      const types = missionPool(s);
      for (let i = 0; i < count; i++) {
        const base = MISSION_BASELINES[types[i % types.length]];
        if (base.coin) {
          const got = addResource(s, "coin", base.coin);
          report.missions.rewards.coin = (report.missions.rewards.coin ?? 0) + got;
        }
        if (base.moonstone && s.regions.moonfen.unlocked) {
          const got = addResource(s, "moonstone", base.moonstone);
          report.missions.rewards.moonstone = (report.missions.rewards.moonstone ?? 0) + got;
        }
        if (base.relics && s.regions.moonfen.unlocked) {
          const got = addResource(s, "relics", base.relics);
          report.missions.rewards.relics = (report.missions.rewards.relics ?? 0) + got;
        }
      }
      report.missions.count = count;
    }
  }

  report.milestones = checkMilestones(s);
  report.policyUsed = s.rival.offlinePolicy;

  // rival behavior shift note
  if (report.rivalRounds.length >= 3) {
    const raids = report.rivalRounds.filter((r) => r.rival === "raid").length;
    const frac = raids / report.rivalRounds.length;
    report.rivalShiftNote =
      frac > 0.5 ? "The rival grew markedly aggressive while you were away."
      : frac < 0.15 ? "The rival kept to trade and patrols in your absence."
      : null;
  }

  s.pendingOffline = report;
  return report;
}

function runChunks(s: GameState, elapsed: number): OfflineReport {
  const report: OfflineReport = {
    elapsed, capped: false, gains: {}, overflowLost: {}, provisionsUsed: 0,
    expeditions: [], rivalRounds: [], rivalShiftNote: null,
    missions: { count: 0, rewards: {} }, levelUps: [], recovered: [],
    milestones: [], policyUsed: s.rival.offlinePolicy,
  };
  const n = Math.max(1, Math.min(OFFLINE_MAX_CHUNKS, Math.ceil(elapsed / OFFLINE_CHUNK_TARGET)));
  const dt = elapsed / n;
  const eff = offlineEfficiency(s);
  const rivalBudget = { left: RIVAL_OFFLINE_MAX }; // caps APPLIED encounters, not just the report
  for (let i = 0; i < n; i++) {
    const ev = simTick(s, dt, { offline: true, efficiency: eff, rivalBudget });
    for (const r of ev.expeditionResults) {
      report.expeditions.push(r);
      report.levelUps.push(...r.levelUps);
    }
    report.rivalRounds.push(...ev.rivalRounds);
    for (const [res, v] of Object.entries(ev.overflowLost)) {
      report.overflowLost[res as ResourceId] = (report.overflowLost[res as ResourceId] ?? 0) + (v ?? 0);
    }
    report.recovered.push(...ev.recovered);
  }
  for (const k of Object.keys(report.overflowLost) as ResourceId[]) {
    report.overflowLost[k] = Math.floor(report.overflowLost[k] ?? 0);
    if ((report.overflowLost[k] ?? 0) <= 0) delete report.overflowLost[k];
  }
  return report;
}

/** Tutorial/debug helper: simulate N hours of absence from "now". */
export function simulateAbsence(s: GameState, hours: number, nowMs: number): OfflineReport | null {
  s.lastActive = nowMs - hours * 3600 * 1000;
  return simulateOffline(s, nowMs);
}
