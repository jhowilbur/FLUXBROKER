// Prestige: Beacon restoration → Dawnshard preview → confirmed reset.

import {
  BEACON_FLAMES_TO_RESTORE, FACILITIES, PRESTIGE_BEACON_SHARDS,
  PRESTIGE_COIN_DIV, PRESTIGE_REGION_SHARDS, PRESTIGE_RELIC_DIV,
  PRESTIGE_UPGRADES, PRESTIGE_UPG_GROWTH,
} from "../core/balance";
import type { FacilityId, GameState } from "../core/types";
import { addStat, emptyResources, prestigeValue, regionsUnlockedCount } from "../core/state";
import { newGame } from "../core/state";

/** Feed Beacon Flames into the Ancient Beacon. Returns % progress added. */
export function feedBeacon(s: GameState, flames: number): number {
  flames = Math.min(flames, Math.floor(s.resources.beaconflame));
  if (flames <= 0 || s.prestige.beaconProgress >= 100) return 0;
  const perFlame = 100 / BEACON_FLAMES_TO_RESTORE;
  const add = Math.min(100 - s.prestige.beaconProgress, flames * perFlame);
  const used = Math.ceil(add / perFlame);
  s.resources.beaconflame -= used;
  s.prestige.beaconProgress += add;
  if (s.prestige.beaconProgress >= 100 - 1e-9) {
    s.prestige.beaconProgress = 100;
    s.prestige.beaconsRestoredRun += 1;
    s.prestige.beaconsRestoredTotal += 1;
    addStat(s, "beaconsRestored");
  }
  return add;
}

export function beaconRestored(s: GameState): boolean {
  return s.prestige.beaconsRestoredRun >= 1;
}

/** Dawnshards the current run would award right now. */
export function dawnshardPreview(s: GameState): number {
  const base =
    Math.floor(Math.sqrt(s.lifetime.coin / PRESTIGE_COIN_DIV)) +
    PRESTIGE_REGION_SHARDS * Math.max(0, regionsUnlockedCount(s) - 1) +
    PRESTIGE_BEACON_SHARDS * s.prestige.beaconsRestoredRun +
    Math.floor(s.lifetime.relics / PRESTIGE_RELIC_DIV);
  return Math.floor(base * (1 + prestigeValue(s, "shardattune")));
}

export function prestigeUpgradeCost(s: GameState, id: string): number {
  const def = PRESTIGE_UPGRADES.find((u) => u.id === id)!;
  const lvl = s.prestige.upgrades[id] ?? 0;
  return Math.round(def.baseCost * Math.pow(PRESTIGE_UPG_GROWTH, lvl));
}

export function buyPrestigeUpgrade(s: GameState, id: string): boolean {
  const def = PRESTIGE_UPGRADES.find((u) => u.id === id);
  if (!def) return false;
  const lvl = s.prestige.upgrades[id] ?? 0;
  if (lvl >= def.maxLevel) return false;
  const cost = prestigeUpgradeCost(s, id);
  if (s.prestige.dawnshards < cost) return false;
  s.prestige.dawnshards -= cost;
  s.prestige.upgrades[id] = lvl + 1;
  addStat(s, "prestigeUpgradesBought");
  return true;
}

/**
 * Perform the prestige reset. NEVER called without explicit UI confirmation.
 * Resets run progress; retains Dawnshards, permanent upgrades, settings,
 * statistics, milestones, tutorial completion, rival personality variety.
 */
export function performPrestige(s: GameState, now: number): GameState {
  const earned = dawnshardPreview(s);
  const fresh = newGame((s.seed + s.prestige.resets + 1) | 0, now);

  // retained
  fresh.prestige.dawnshards = s.prestige.dawnshards + earned;
  fresh.prestige.totalDawnshards = s.prestige.totalDawnshards + earned;
  fresh.prestige.resets = s.prestige.resets + 1;
  fresh.prestige.upgrades = { ...s.prestige.upgrades };
  fresh.prestige.beaconsRestoredTotal = s.prestige.beaconsRestoredTotal;
  fresh.settings = { ...s.settings };
  fresh.stats = { ...s.stats };
  fresh.milestonesSeen = [...s.milestonesSeen];
  fresh.tutorial = { ...s.tutorial, active: false };
  if (!s.tutorial.done && !s.tutorial.skipped) fresh.tutorial = { ...s.tutorial }; // mid-tutorial prestige keeps state
  fresh.createdAt = s.createdAt;
  addStat(fresh, "prestigeResets");
  addStat(fresh, "dawnshardsEarned", earned);

  // post-reset acceleration from permanents
  fresh.resources.coin += prestigeValue(fresh, "oldcoin");
  fresh.lifetime.coin = 0; // starting cache is a gift, not earnings

  // gloamwild persists as an unlocked frontier once first beacon burns
  if (fresh.prestige.resets >= 1) fresh.regions.gloamwild.unlocked = false; // still needs paying its unlock cost
  return fresh;
}

/** What a prestige reset clears vs keeps — for the confirmation UI. */
export function prestigeExplanation(): { resets: string[]; keeps: string[] } {
  return {
    resets: [
      "All resources and storage",
      "Facility levels (Guild Hall returns to Lv 1)",
      "Workers, heroes and assignments",
      "Regions beyond Mosslight, and their progress",
      "Research, managers and active expeditions",
      "Rival history (a new rival takes the field)",
    ],
    keeps: [
      "Dawnshards and every permanent upgrade",
      "Settings and accessibility options",
      "Statistics and milestone records",
      "Tutorial completion",
    ],
  };
}

/** Used by tests/UI: total facility levels (sanity that reset happened). */
export function totalFacilityLevels(s: GameState): number {
  return (Object.keys(FACILITIES) as FacilityId[]).reduce((a, f) => a + s.facilities[f].level, 0);
}

export function gloamwildHint(_s: GameState): string {
  return "Beyond the relit beacon, the Gloamwild waits — expeditions there dwarf all others.";
}

export { emptyResources };
