// Rival guild AI and stance resolution. Honest by construction: stance choice
// reads only personality weights, PAST histories/outcomes, fake-manifest
// injections and the seeded RNG — never the player's current pick.

import {
  RIVAL_ADAPT, RIVAL_HISTORY_WINDOW, RIVAL_LATE_SENSITIVITY, RIVAL_LOG_CAP,
  RIVAL_LOSS_COIN_CAP, RIVAL_LOSS_RES_CAP, RIVAL_OUTCOMES, RIVAL_OUTCOME_SHIFT,
  RIVAL_PROB_MAX, RIVAL_PROB_MIN, TRICKSTER_BREAK, WATCHTOWER_RAID_REDUCTION,
} from "../core/balance";
import type { GameState, ResourceId, RivalRound, Stance } from "../core/types";
import { addResource, addStat, regionsUnlockedCount, rivalBaseWeights } from "../core/state";
import { nextRand } from "../core/rng";

export const STANCES: Stance[] = ["trade", "guard", "raid"];

/** What `a` does to `b`: raid > trade > guard > raid. */
export function resolveStances(a: Stance, b: Stance): "win" | "lose" | "tie" {
  if (a === b) return "tie";
  if (
    (a === "raid" && b === "trade") ||
    (a === "trade" && b === "guard") ||
    (a === "guard" && b === "raid")
  ) return "win";
  return "lose";
}

export const COUNTER: Record<Stance, Stance> = { trade: "raid", raid: "guard", guard: "trade" };

function normalize(w: Record<Stance, number>): Record<Stance, number> {
  const sum = w.trade + w.guard + w.raid;
  return { trade: w.trade / sum, guard: w.guard / sum, raid: w.raid / sum };
}

function clampWeights(w: Record<Stance, number>): Record<Stance, number> {
  // Clamp each to [min,max] then renormalize; iterate twice for stability.
  let out = { ...w };
  for (let i = 0; i < 2; i++) {
    for (const s of STANCES) out[s] = Math.min(RIVAL_PROB_MAX, Math.max(RIVAL_PROB_MIN, out[s]));
    out = normalize(out);
  }
  return out;
}

function freq(history: Stance[], window: number): Record<Stance, number> {
  const recent = history.slice(-window);
  const f: Record<Stance, number> = { trade: 0, guard: 0, raid: 0 };
  for (const s of recent) f[s] += 1;
  const n = Math.max(1, recent.length);
  return { trade: f.trade / n, guard: f.guard / n, raid: f.raid / n };
}

/**
 * Compute the rival's current stance probabilities from observable history.
 * Pure given (state.rival.*, regions, rngState untouched) — used by both the
 * actual pick and the noisy intelligence prediction.
 */
export function rivalWeights(s: GameState): Record<Stance, number> {
  const r = s.rival;
  const w = rivalBaseWeights(r.personality);

  // --- adaptation to the player's recent stances (with fake-manifest noise) ---
  const observed = [...r.playerHistory];
  for (let i = 0; i < r.fakeManifest; i++) observed.push("trade");
  const pf = freq(observed, RIVAL_HISTORY_WINDOW + r.fakeManifest);
  const late = 1 + Math.max(0, regionsUnlockedCount(s) - 4) * RIVAL_LATE_SENSITIVITY;
  let adapt = RIVAL_ADAPT * late;
  // personality flavor on adaptation
  if (r.personality === "predator") {
    // hunts repeated traders hard, also punishes guard-heavy turtling with trade
    w.raid += pf.trade * adapt * 1.4;
    w.trade += pf.guard * adapt * 0.6;
    w.guard += pf.raid * adapt * 0.8;
  } else if (r.personality === "broker") {
    // counters mildly, prefers profitable trade against guarders
    w.trade += pf.guard * adapt * 1.2;
    w.guard += pf.raid * adapt * 0.9;
    w.raid += pf.trade * adapt * 0.6;
  } else if (r.personality === "sentinel") {
    w.guard += pf.raid * adapt * 1.4;
    w.trade += pf.guard * adapt * 0.7;
    w.raid += pf.trade * adapt * 0.8; // punishes always-Trade farming of its guards
  } else {
    // trickster: counter the counter — assumes you expect its last move
    w.raid += pf.trade * adapt * 0.7;
    w.trade += pf.guard * adapt * 0.7;
    w.guard += pf.raid * adapt * 0.7;
  }

  // --- reaction to recent outcomes (rival perspective) ---
  const lastRounds = r.rounds.slice(-3);
  for (const round of lastRounds) {
    const rivalResult = resolveStances(round.rival, round.player);
    if (rivalResult === "lose") {
      if (r.personality === "sentinel") w.guard += RIVAL_OUTCOME_SHIFT * 1.5;
      else if (r.personality === "broker") w[COUNTER[round.player]] += RIVAL_OUTCOME_SHIFT * 1.5;
      else w[COUNTER[round.player]] += RIVAL_OUTCOME_SHIFT;
    } else if (rivalResult === "win" && r.personality === "predator" && round.rival === "raid") {
      w.raid += RIVAL_OUTCOME_SHIFT; // success breeds appetite
    }
  }

  return clampWeights(normalize(w));
}

/** Draw the rival's stance (consumes RNG; trickster may break pattern). */
export function chooseRivalStance(s: GameState): Stance {
  const w = rivalWeights(s);
  if (s.rival.personality === "trickster" && nextRand(s) < TRICKSTER_BREAK) {
    // deliberate pattern break: uniform draw
    return STANCES[Math.floor(nextRand(s) * 3)];
  }
  const roll = nextRand(s);
  if (roll < w.trade) return "trade";
  if (roll < w.trade + w.guard) return "guard";
  return "raid";
}

// ---------------------------------------------------------------------------
// Outcome application
// ---------------------------------------------------------------------------

function traitOutcomeMult(s: GameState, stance: Stance): number {
  const traitFor: Record<Stance, string> = { trade: "silvertongued", guard: "stalwart", raid: "daring" };
  const has = s.members.some((m) => m.trait === traitFor[stance] && m.status !== "resting");
  return has ? 1.2 : 1;
}

function stakes(s: GameState): number {
  return 1 + 0.25 * s.facilities.caravanpost.level + 0.5 * Math.max(0, regionsUnlockedCount(s) - 4);
}

function raidLossReduction(s: GameState): number {
  let red = Math.min(0.6, s.facilities.watchtower.level * WATCHTOWER_RAID_REDUCTION);
  if (s.research.watchrotations) red = Math.min(0.85, red + 0.25);
  return red;
}

/** Resolve one encounter given both stances; mutates state; returns the round. */
export function applyEncounter(s: GameState, player: Stance, rival: Stance, auto: boolean): RivalRound {
  const r = s.rival;
  const result = resolveStances(player, rival);
  const k = stakes(s);
  const tm = traitOutcomeMult(s, player);
  let coinDelta = 0;
  let note = "";

  const O = RIVAL_OUTCOMES;
  if (player === "trade" && rival === "trade") {
    coinDelta = Math.round(O.tradeTrade.coin * k * tm);
    addResource(s, "coin", coinDelta); note = O.tradeTrade.note;
  } else if (player === "trade" && rival === "guard") {
    coinDelta = Math.round(O.tradeGuard.coin * k * tm);
    addResource(s, "coin", coinDelta); note = O.tradeGuard.note;
  } else if (player === "trade" && rival === "raid") {
    const lossFrac = Math.min(RIVAL_LOSS_COIN_CAP, O.tradeRaid.coinLossFrac) * (1 - raidLossReduction(s));
    coinDelta = -Math.round(s.resources.coin * lossFrac);
    s.resources.coin += coinDelta;
    note = O.tradeRaid.note;
    if (nextRand(s) < O.tradeRaid.damageChance && !r.caravanDamaged && s.facilities.caravanpost.level > 0) {
      r.caravanDamaged = true; note += " The caravan post took damage.";
    }
  } else if (player === "guard" && rival === "trade") {
    const loss = Math.min(s.resources.provisions, O.guardTrade.provisionsLoss);
    s.resources.provisions -= loss;
    note = O.guardTrade.note;
  } else if (player === "guard" && rival === "guard") {
    coinDelta = Math.round(O.guardGuard.coin * k);
    addResource(s, "coin", coinDelta); note = O.guardGuard.note;
  } else if (player === "guard" && rival === "raid") {
    coinDelta = Math.round(O.guardRaid.coin * k * tm);
    addResource(s, "coin", coinDelta);
    r.intel = Math.min(r.intel + O.guardRaid.intel, 999); // UI clamps to cap on gain elsewhere; safe here
    note = O.guardRaid.note;
  } else if (player === "raid" && rival === "trade") {
    coinDelta = Math.round(O.raidTrade.coin * k * tm);
    addResource(s, "coin", coinDelta);
    // steal a fraction of a notional rival stock → materials for us
    const pool: ResourceId[] = ["timber", "ore", "herbs", "provisions"];
    const res = pool[Math.floor(nextRand(s) * pool.length)];
    const amt = Math.round(Math.min(RIVAL_LOSS_RES_CAP, O.raidTrade.stealFrac) * 80 * k);
    addResource(s, res, amt);
    note = O.raidTrade.note;
  } else if (player === "raid" && rival === "guard") {
    const lossFrac = Math.min(RIVAL_LOSS_COIN_CAP, O.raidGuard.coinLossFrac);
    coinDelta = -Math.round(s.resources.coin * lossFrac);
    s.resources.coin += coinDelta;
    note = O.raidGuard.note;
    if (nextRand(s) < O.raidGuard.injuryChance) {
      const heroes = s.members.filter((m) => m.kind === "hero" && m.status === "idle");
      if (heroes.length > 0) {
        const h = heroes[Math.floor(nextRand(s) * heroes.length)];
        h.status = "resting"; h.restRemaining = 120;
        note += ` ${h.name} was hurt in the retreat.`;
      }
    }
  } else {
    const lossFrac = Math.min(RIVAL_LOSS_COIN_CAP, O.raidRaid.coinLossFrac);
    coinDelta = -Math.round(s.resources.coin * lossFrac);
    s.resources.coin += coinDelta;
    note = O.raidRaid.note;
  }

  const round: RivalRound = { player, rival, result, coinDelta, note, auto };
  r.playerHistory.push(player);
  r.rivalHistory.push(rival);
  if (r.playerHistory.length > 24) r.playerHistory.shift();
  if (r.rivalHistory.length > 24) r.rivalHistory.shift();
  r.rounds.push(round);
  if (r.rounds.length > RIVAL_LOG_CAP) r.rounds.shift();
  if (result === "win") r.wins += 1;
  else if (result === "lose") r.losses += 1;
  else r.ties += 1;
  if (r.fakeManifest > 0) r.fakeManifest -= 1; // a manifest is "spent" once observed
  r.lastPrediction = null;
  addStat(s, "rivalRounds");
  addStat(s, result === "win" ? "rivalWins" : result === "lose" ? "rivalLosses" : "rivalTies");
  if (auto) addStat(s, "rivalAutoRounds");
  return round;
}

// ---------------------------------------------------------------------------
// Intelligence tools (noisy, never exact probabilities)
// ---------------------------------------------------------------------------

/** Noisy prediction: samples the true weights, sometimes wrong on purpose. */
export function predictStance(s: GameState): { stance: Stance; conf: string } {
  const w = rivalWeights(s);
  const noisy: Record<Stance, number> = {
    trade: w.trade + (nextRand(s) - 0.5) * 0.3,
    guard: w.guard + (nextRand(s) - 0.5) * 0.3,
    raid: w.raid + (nextRand(s) - 0.5) * 0.3,
  };
  let best: Stance = "trade";
  for (const st of STANCES) if (noisy[st] > noisy[best]) best = st;
  const margin = noisy[best] - Math.max(...STANCES.filter((x) => x !== best).map((x) => noisy[x]));
  const conf = margin > 0.25 ? "strong" : margin > 0.1 ? "moderate" : "faint";
  const pred = { stance: best, conf };
  s.rival.lastPrediction = pred;
  return pred;
}

/** Shift detection: compares rival's recent raids/guards to its older baseline. */
export function detectShift(s: GameState): string {
  const h = s.rival.rivalHistory;
  if (h.length < 4) return "Too little is known of their movements yet.";
  const recent = freqOf(h.slice(-4));
  const older = freqOf(h.slice(0, -4).slice(-8));
  const dAgg = recent.raid - older.raid;
  const dCau = recent.guard - older.guard;
  if (dAgg > 0.15) return "Scouts report sharpened blades — aggression is RISING.";
  if (dCau > 0.15) return "They have doubled their watch — caution is RISING.";
  if (dAgg < -0.15) return "Their raiders rest — aggression is FALLING.";
  return "No notable shift in their posture.";
}
function freqOf(arr: Stance[]): Record<Stance, number> {
  const f: Record<Stance, number> = { trade: 0, guard: 0, raid: 0 };
  for (const x of arr) f[x] += 1;
  const n = Math.max(1, arr.length);
  return { trade: f.trade / n, guard: f.guard / n, raid: f.raid / n };
}

/** Deploy a fake manifest: rival's model sees phantom Trade caravans. */
export function deployFakeManifest(s: GameState): void {
  s.rival.fakeManifest += 3;
}
