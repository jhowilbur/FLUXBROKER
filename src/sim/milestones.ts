// Milestone records: one-shot named achievements logged to the state and
// surfaced via toasts / the offline summary. Kept across prestige.

import { MILESTONE_LOG_CAP } from "../core/balance";
import type { GameState } from "../core/types";

interface MilestoneDef { id: string; name: string; check: (s: GameState) => boolean }

const MILESTONES: MilestoneDef[] = [
  { id: "first-upgrade",   name: "First Upgrade",            check: (s) => (s.stats.upgradesBought ?? 0) >= 1 },
  { id: "first-recruit",   name: "A Guild Again",            check: (s) => (s.stats.recruits ?? 0) >= 1 },
  { id: "first-expedition",name: "Into the Twilight",        check: (s) => (s.stats.expeditionsCompleted ?? 0) >= 1 },
  { id: "timber-1k",       name: "A Thousand Logs",          check: (s) => s.lifetime.timber >= 1000 },
  { id: "coin-10k",        name: "Coffers Fill",             check: (s) => s.lifetime.coin >= 10_000 },
  { id: "coin-100k",       name: "A Small Fortune",          check: (s) => s.lifetime.coin >= 100_000 },
  { id: "gear-50",         name: "Armory Stocked",           check: (s) => s.lifetime.irongear >= 50 },
  { id: "region-ironroot", name: "Roads to Ironroot",        check: (s) => s.regions.ironroot.unlocked },
  { id: "region-whisperwood", name: "Under Whispering Boughs", check: (s) => s.regions.whisperwood.unlocked },
  { id: "region-moonfen",  name: "Moonlight on the Fen",     check: (s) => s.regions.moonfen.unlocked },
  { id: "region-ashenspire", name: "The Cold Lantern",       check: (s) => s.regions.ashenspire.unlocked },
  { id: "region-gloamwild", name: "Past the Last Lantern",   check: (s) => s.regions.gloamwild.unlocked },
  { id: "rival-10",        name: "Known to the Ravenmark",   check: (s) => (s.stats.rivalRounds ?? 0) >= 10 },
  { id: "rival-wins-10",   name: "Outplayed",                check: (s) => (s.stats.rivalWins ?? 0) >= 10 },
  { id: "moonstone-100",   name: "Pockets of Moonlight",     check: (s) => s.lifetime.moonstone >= 100 },
  { id: "flame-first",     name: "A Flame in the Dark",      check: (s) => s.lifetime.beaconflame >= 1 },
  { id: "beacon-restored", name: "Beacon Restored",          check: (s) => s.prestige.beaconsRestoredTotal >= 1 },
  { id: "prestige-1",      name: "Dawn Comes Once",          check: (s) => s.prestige.resets >= 1 },
  { id: "mission-perfect", name: "Perfect Timing",           check: (s) => (s.stats.perfectTimings ?? 0) >= 1 },
  { id: "great-exp",       name: "Songs in the Tavern",      check: (s) => (s.stats.greatExpeditions ?? 0) >= 1 },
];

/** Check all milestones; record and return newly reached names. */
export function checkMilestones(s: GameState): string[] {
  const fresh: string[] = [];
  for (const m of MILESTONES) {
    if (!s.milestonesSeen.includes(m.id) && m.check(s)) {
      s.milestonesSeen.push(m.id);
      fresh.push(m.name);
    }
  }
  if (s.milestonesSeen.length > MILESTONE_LOG_CAP) {
    s.milestonesSeen = s.milestonesSeen.slice(-MILESTONE_LOG_CAP);
  }
  return fresh;
}

export function milestoneName(id: string): string {
  return MILESTONES.find((m) => m.id === id)?.name ?? id;
}
export const MILESTONE_COUNT = MILESTONES.length;
