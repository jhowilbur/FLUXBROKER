// Expedition lifecycle: start → timed run (online or offline) → seeded outcome.

import {
  EXP_POLICIES, GEAR_STRENGTH_BONUS, GLOAM_DEPTH_DANGER, GLOAM_DEPTH_REWARD,
  HERO_BASE_POWER, HERO_POWER_PER_LEVEL, INJURY_CHANCE_POOR, PARTY_MAX,
  POTION_ROLL_BONUS, REGIONS, REST_MULT, TIER_MULT, TIER_THRESHOLDS,
  XP_LEVEL_BASE, XP_LEVEL_GROWTH,
} from "../core/balance";
import type {
  ExpeditionPolicyId, ExpeditionResult, ExpeditionRun, GameState, OutcomeTier,
  RegionId, ResourceId,
} from "../core/types";
import { addResource, addStat, prestigeValue, trainingMult } from "../core/state";
import { nextRand, randRange } from "../core/rng";
import { EXPEDITION_STORIES } from "../core/naming";

export function provisionCost(s: GameState, region: RegionId, party: number, policy: ExpeditionPolicyId): number {
  let c = REGIONS[region].expedition.provisionCost * Math.max(1, party) * EXP_POLICIES[policy].costMult / 1; // party of 1 = listed cost
  c = c * (1 + (party - 1) * 0.5) / Math.max(1, party); // diminishing per extra hero
  if (s.research.rationing) c *= 0.8;
  return Math.ceil(c);
}

export function expeditionDuration(s: GameState, region: RegionId): number {
  let d = REGIONS[region].expedition.duration;
  if (s.research.cartography) d *= 0.8;
  d *= 1 / (1 + prestigeValue(s, "trailblazing"));
  return Math.round(d);
}

export interface StartError { error: string }

export function startExpedition(
  s: GameState, region: RegionId, heroIds: number[], policy: ExpeditionPolicyId,
  gear: number, potions: number, autoRepeat: boolean,
): ExpeditionRun | StartError {
  if (!s.regions[region].unlocked) return { error: "Region is locked." };
  if (heroIds.length === 0) return { error: "Assign at least one hero." };
  if (heroIds.length > PARTY_MAX) return { error: `Party too large (max ${PARTY_MAX}).` };
  const heroes = heroIds.map((id) => s.members.find((m) => m.id === id));
  if (heroes.some((h) => !h || h.kind !== "hero" || h.status !== "idle")) {
    return { error: "Every party member must be an idle hero." };
  }
  const cost = provisionCost(s, region, heroIds.length, policy);
  if (s.resources.provisions < cost) return { error: `Needs ${cost} Provisions.` };
  gear = Math.max(0, Math.min(gear, heroIds.length, Math.floor(s.resources.irongear)));
  potions = Math.max(0, Math.min(potions, heroIds.length, Math.floor(s.resources.potions)));

  s.resources.provisions -= cost;
  s.resources.irongear -= gear;
  s.resources.potions -= potions;
  for (const h of heroes) { h!.status = "expedition"; }

  const duration = expeditionDuration(s, region);
  const run: ExpeditionRun = {
    id: s.nextExpeditionId++, region, heroIds: [...heroIds], policy,
    remaining: duration, duration, gear, potions, autoRepeat,
  };
  s.expeditions.push(run);
  addStat(s, "expeditionsStarted");
  return run;
}

export function partyStrength(s: GameState, heroIds: number[], gear: number): number {
  let str = 0;
  for (const id of heroIds) {
    const h = s.members.find((m) => m.id === id);
    if (!h) continue;
    str += (HERO_BASE_POWER + HERO_POWER_PER_LEVEL * h.level);
  }
  str *= trainingMult(s);
  str *= 1 + GEAR_STRENGTH_BONUS * gear;
  return str;
}

function xpToLevel(level: number): number {
  return Math.round(XP_LEVEL_BASE * Math.pow(XP_LEVEL_GROWTH, level - 1));
}

/** Resolve a finished run: rewards, xp, injuries, progress. Mutates state. */
export function resolveExpedition(s: GameState, run: ExpeditionRun): ExpeditionResult {
  const region = REGIONS[run.region];
  const pol = EXP_POLICIES[run.policy];
  const strength = partyStrength(s, run.heroIds, run.gear);
  // Gloamwild delves go ever deeper: more dangerous, richer (resets on prestige)
  const depth = run.region === "gloamwild" ? s.gloamDepth : 0;
  const difficulty = region.difficulty * (1 + GLOAM_DEPTH_DANGER * depth);
  const depthRewardMult = 1 + GLOAM_DEPTH_REWARD * depth;
  const roll = (strength / difficulty) * pol.risk
    * (1 + POTION_ROLL_BONUS * run.potions) * randRange(s, 0.75, 1.25);

  const tier: OutcomeTier =
    roll < TIER_THRESHOLDS.fair ? "poor"
    : roll < TIER_THRESHOLDS.good ? "fair"
    : roll < TIER_THRESHOLDS.great ? "good" : "great";

  const tierMult = TIER_MULT[tier];
  const keenEyed = run.heroIds.some((id) => s.members.find((m) => m.id === id)?.trait === "keeneyed");
  const lucky = run.heroIds.some((id) => s.members.find((m) => m.id === id)?.trait === "lucky");
  const lootMult = (keenEyed ? 1.2 : 1) * (lucky && nextRand(s) < 0.08 ? 2 : 1);

  const rewards: Partial<Record<ResourceId, number>> = {};
  for (const [resStr, base] of Object.entries(region.expedition.rewards)) {
    const res = resStr as ResourceId;
    let v = (base ?? 0) * tierMult * pol.rewardMult * lootMult * depthRewardMult;
    if (res === "relics") v *= pol.relicMult;
    else if (res !== "coin") v *= pol.resourceMult;
    if (res === "moonstone") {
      v *= 1 + prestigeValue(s, "moonsense");
      if (run.heroIds.some((id) => s.members.find((m) => m.id === id)?.trait === "moontouched")) v *= 1.25;
    }
    // relics & moonstone accumulate fractionally → integer payout via floor+carry roll
    const whole = Math.floor(v);
    const frac = v - whole;
    const amount = whole + (nextRand(s) < frac ? 1 : 0);
    if (amount > 0) rewards[res] = (rewards[res] ?? 0) + addResource(s, res, amount);
  }

  // xp / levels / injuries
  const xpEach = Math.round(region.expedition.xp * tierMult);
  const levelUps: string[] = [];
  const injured: string[] = [];
  for (const id of run.heroIds) {
    const h = s.members.find((m) => m.id === id);
    if (!h) continue;
    h.xp += xpEach;
    while (h.xp >= xpToLevel(h.level)) { h.xp -= xpToLevel(h.level); h.level += 1; levelUps.push(h.name); addStat(s, "heroLevels"); }
    // poor outcomes are dangerous; risky policies also carry a small baseline
    // risk on ANY tier, so Bold never becomes the "safe" choice at high strength
    let injuryChance = tier === "poor"
      ? INJURY_CHANCE_POOR * pol.injuryMult
      : Math.max(0, pol.injuryMult - 1) * 0.06;
    if (h.trait === "steady") injuryChance *= 0.7;
    if (injuryChance > 0 && nextRand(s) < injuryChance) {
      h.status = "resting"; h.restRemaining = run.duration * REST_MULT;
      injured.push(h.name);
    } else {
      h.status = "idle";
    }
  }

  const progressAdded = region.expedition.progressPer * tierMult * pol.progressMult;
  const reg = s.regions[run.region];
  reg.progress = Math.min(100, reg.progress + progressAdded);
  if (run.region === "gloamwild" && tier !== "poor") {
    s.gloamDepth += 1;
    addStat(s, "deepestDelve", 0); // ensure key exists
    s.stats.deepestDelve = Math.max(s.stats.deepestDelve ?? 0, s.gloamDepth);
  }

  const stories = EXPEDITION_STORIES[tier];
  const result: ExpeditionResult = {
    region: run.region, tier, rewards, xpEach, levelUps, injured,
    progressAdded: Math.round(progressAdded),
    story: stories[Math.floor(nextRand(s) * stories.length)],
  };
  s.lastExpedition = result;
  addStat(s, "expeditionsCompleted");
  if (tier === "great") addStat(s, "greatExpeditions");
  return result;
}

/** Attempt to restart a finished auto-repeat run (Scout Captain + provisions). */
export function tryRepeat(s: GameState, run: ExpeditionRun): ExpeditionRun | null {
  const heroesIdle = run.heroIds.every((id) => {
    const h = s.members.find((m) => m.id === id);
    return h && h.status === "idle";
  });
  if (!heroesIdle) return null;
  const started = startExpedition(
    s, run.region, run.heroIds, run.policy,
    Math.min(run.gear, Math.floor(s.resources.irongear)),
    Math.min(run.potions, Math.floor(s.resources.potions)),
    true,
  );
  return "error" in started ? null : started;
}
