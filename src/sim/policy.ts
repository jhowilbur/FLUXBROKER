// Offline/auto rival policies: pick the player's stance from history alone.
// Used for offline resolution, online grace expiry, and the Caravan Master.

import type { GameState, Stance } from "../core/types";
import { COUNTER, STANCES, rivalWeights } from "./rival";
import { nextRand } from "../core/rng";

function weightedPick(s: GameState, w: { trade: number; guard: number; raid: number }): Stance {
  const sum = w.trade + w.guard + w.raid;
  const roll = nextRand(s) * sum;
  if (roll < w.trade) return "trade";
  if (roll < w.trade + w.guard) return "guard";
  return "raid";
}

function rivalRaidedRecently(s: GameState, window: number): number {
  return s.rival.rivalHistory.slice(-window).filter((x) => x === "raid").length;
}
function rivalTradedRecently(s: GameState, window: number): number {
  return s.rival.rivalHistory.slice(-window).filter((x) => x === "trade").length;
}

/** Choose the player's stance per the configured offline policy. */
export function policyChoose(s: GameState): Stance {
  const p = s.rival.offlinePolicy;
  switch (p) {
    case "balanced": {
      // mild adaptation: counter the rival's most common recent stance
      const h = s.rival.rivalHistory.slice(-4);
      if (h.length >= 2) {
        const counts: Record<Stance, number> = { trade: 0, guard: 0, raid: 0 };
        for (const x of h) counts[x] += 1;
        let top: Stance = "trade";
        for (const st of STANCES) if (counts[st] > counts[top]) top = st;
        if (counts[top] >= 3) return COUNTER[top];
      }
      return weightedPick(s, { trade: 1, guard: 1, raid: 1 });
    }
    case "defensive": {
      const raids = rivalRaidedRecently(s, 4);
      return weightedPick(s, { trade: 1, guard: 2 + raids * 2, raid: 0.5 });
    }
    case "cooperative": {
      const raids = rivalRaidedRecently(s, 3);
      if (raids >= 1) return weightedPick(s, { trade: 1, guard: 2, raid: 0.3 });
      return weightedPick(s, { trade: 4, guard: 1, raid: 0.2 });
    }
    case "opportunistic": {
      const trades = rivalTradedRecently(s, 4);
      if (trades >= 2) return weightedPick(s, { trade: 0.5, guard: 1, raid: 3 + trades });
      return weightedPick(s, { trade: 1.2, guard: 1.2, raid: 1 });
    }
    case "scoutled": {
      if (s.rival.intel >= 1) {
        s.rival.intel -= 1;
        // peek the true weights with noise, counter the apparent favorite
        const w = rivalWeights(s);
        const noisy = {
          trade: w.trade + (nextRand(s) - 0.5) * 0.2,
          guard: w.guard + (nextRand(s) - 0.5) * 0.2,
          raid: w.raid + (nextRand(s) - 0.5) * 0.2,
        };
        let top: Stance = "trade";
        for (const st of STANCES) if (noisy[st] > noisy[top]) top = st;
        return COUNTER[top];
      }
      return weightedPick(s, { trade: 1, guard: 1, raid: 1 }); // fallback: balanced
    }
    case "custom": {
      const cw = s.rival.customWeights;
      return weightedPick(s, { trade: Math.max(0.01, cw.trade), guard: Math.max(0.01, cw.guard), raid: Math.max(0.01, cw.raid) });
    }
  }
}
