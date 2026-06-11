// Game-state creation and derived-value helpers shared by sim and UI.

import {
  ARCHIVIST_OFFLINE_BONUS, BASE_OFFLINE_EFF, COST_GROWTH, FACILITIES,
  GUILDHALL_ROSTER_PER_LEVEL, HERO_RECRUIT_MULT, HIRELING_WORKERS_PER_LEVEL,
  INTEL_CAP_BASE, INTEL_CAP_PER_LEVEL, MANAGER_SLOTS_BASE, OFFLINE_EFF_RESEARCH,
  PRESTIGE_UPGRADES, RECRUIT_BASE_COST, RECRUIT_COST_GROWTH, RESOURCES,
  RESOURCE_ORDER, RIVAL_BASE_WEIGHTS, ROSTER_BASE, SCHEMA_VERSION,
  START_RESOURCES, TRAINING_STRENGTH_PER_LEVEL, WAREHOUSE_CAP_GROWTH, WORKER_BONUS,
} from "./balance";
import type {
  FacilityId, GameState, Member, ResourceId, RivalPersonality, TraitId,
} from "./types";
import { nextRand, randPick } from "./rng";
import { randomName } from "./naming";
import { TRAIT_LIST } from "./balance";

export function emptyResources(): Record<ResourceId, number> {
  const r = {} as Record<ResourceId, number>;
  for (const id of RESOURCE_ORDER) r[id] = 0;
  return r;
}

export function newGame(seed: number, now: number, personality?: RivalPersonality): GameState {
  const facilities = {} as GameState["facilities"];
  for (const id of Object.keys(FACILITIES) as FacilityId[]) {
    facilities[id] = { level: FACILITIES[id].startLevel ?? 0 };
  }
  const resources = emptyResources();
  for (const [k, v] of Object.entries(START_RESOURCES)) resources[k as ResourceId] = v!;

  const state: GameState = {
    schema: SCHEMA_VERSION,
    seed, rngState: seed | 0,
    createdAt: now, lastActive: now, time: 0,
    resources,
    lifetime: emptyResources(),
    facilities,
    buffers: {},
    members: [], nextMemberId: 1, nextExpeditionId: 1,
    expeditions: [], lastExpedition: null,
    regions: {
      mosslight: { unlocked: true, progress: 0 },
      ironroot: { unlocked: false, progress: 0 },
      whisperwood: { unlocked: false, progress: 0 },
      moonfen: { unlocked: false, progress: 0 },
      ashenspire: { unlocked: false, progress: 0 },
      gloamwild: { unlocked: false, progress: 0 },
    },
    research: {}, managers: {}, managerSlots: [],
    rival: {
      personality: personality ?? "broker",
      playerHistory: [], rivalHistory: [], rounds: [],
      wins: 0, losses: 0, ties: 0,
      nextIn: 60, pending: false, pendingGrace: 0,
      intel: 0, fakeManifest: 0,
      offlinePolicy: "balanced",
      customWeights: { trade: 0.34, guard: 0.33, raid: 0.33 },
      caravanDamaged: false, lastPrediction: null,
    },
    buffs: [], missionOffer: null, missionNextIn: 120,
    prestige: {
      dawnshards: 0, totalDawnshards: 0, resets: 0, upgrades: {},
      beaconProgress: 0, beaconsRestoredRun: 0, beaconsRestoredTotal: 0,
    },
    stats: {}, milestonesSeen: [], gloamDepth: 0,
    settings: { mute: false, volume: 0.7, reducedIntensity: false, missionNotifications: true, autosave: true },
    tutorial: { active: true, step: 0, done: false, skipped: false },
    pendingOffline: null,
  };
  // pick a random rival personality for the run unless specified
  if (!personality) {
    state.rival.personality = randPick(state, ["predator", "broker", "sentinel", "trickster"] as RivalPersonality[]);
  }
  // starting coin from prestige
  state.resources.coin += prestigeValue(state, "oldcoin");
  return state;
}

// ---- prestige helpers -------------------------------------------------------
export function prestigeLevel(s: GameState, id: string): number {
  return s.prestige.upgrades[id] ?? 0;
}
export function prestigeValue(s: GameState, id: string): number {
  const def = PRESTIGE_UPGRADES.find((u) => u.id === id);
  if (!def) return 0;
  return prestigeLevel(s, id) * def.per;
}

// ---- members ----------------------------------------------------------------
export function rosterCap(s: GameState): number {
  return ROSTER_BASE + s.facilities.guildhall.level * GUILDHALL_ROSTER_PER_LEVEL
    + prestigeValue(s, "bunkrooms");
}
export function workerCap(s: GameState): number {
  return rosterCap(s) - 1 + s.facilities.hirelings.level * HIRELING_WORKERS_PER_LEVEL;
}
export function recruitCost(s: GameState, kind: "worker" | "hero"): number {
  const n = s.members.length;
  const base = RECRUIT_BASE_COST * Math.pow(RECRUIT_COST_GROWTH, n);
  return Math.round(base * (kind === "hero" ? HERO_RECRUIT_MULT : 1));
}
export function createMember(s: GameState, kind: "worker" | "hero"): Member {
  const trait = randPick(s, TRAIT_LIST) as TraitId;
  const m: Member = {
    id: s.nextMemberId++, kind,
    name: randomName(s),
    trait,
    efficiency: Math.round((0.85 + nextRand(s) * 0.45) * 100) / 100,
    level: 1, xp: 0, status: "idle", assignedTo: null, restRemaining: 0,
  };
  return m;
}
export function assignedWorkers(s: GameState, fac: FacilityId): Member[] {
  return s.members.filter((m) => m.kind === "worker" && m.assignedTo === fac && m.status !== "resting");
}
export function facilityWorkerSlots(s: GameState, fac: FacilityId): number {
  const def = FACILITIES[fac];
  const lvl = s.facilities[fac].level;
  if (lvl <= 0 || def.workerSlots === 0) return 0;
  return Math.min(def.slotsMax, def.workerSlots * lvl);
}

// ---- facility math ------------------------------------------------------------
export function upgradeCost(s: GameState, fac: FacilityId): Partial<Record<ResourceId, number>> {
  const def = FACILITIES[fac];
  const lvl = s.facilities[fac].level;
  const growth = def.costGrowth ?? COST_GROWTH;
  const discount = 1 - prestigeValue(s, "masonsfavor");
  const out: Partial<Record<ResourceId, number>> = {};
  for (const [k, v] of Object.entries(def.baseCost)) {
    out[k as ResourceId] = Math.round(v! * Math.pow(growth, lvl) * discount);
  }
  return out;
}
export function canAfford(s: GameState, cost: Partial<Record<ResourceId, number>>): boolean {
  return Object.entries(cost).every(([k, v]) => s.resources[k as ResourceId] >= (v ?? 0));
}
export function payCost(s: GameState, cost: Partial<Record<ResourceId, number>>): void {
  for (const [k, v] of Object.entries(cost)) s.resources[k as ResourceId] -= v ?? 0;
}

export function workerMult(s: GameState, fac: FacilityId, offline = false): number {
  let bonus = 0;
  for (const w of assignedWorkers(s, fac)) {
    let t = 1;
    if (w.trait === "quickhanded" && FACILITIES[fac].converter) t += 0.2;
    if (w.trait === "moontouched" && fac === "fendredger") t += 0.25;
    if (offline && w.trait === "tireless") t += 0.25;
    bonus += WORKER_BONUS * w.efficiency * t;
  }
  return 1 + bonus;
}

export function globalBuffMult(s: GameState): number {
  let m = 1;
  for (const b of s.buffs) if (b.target === "global") m *= b.mult;
  return m;
}
export function caravanBuffMult(s: GameState): number {
  let m = 1;
  for (const b of s.buffs) if (b.target === "caravan") m *= b.mult;
  return m;
}

/** Production multiplier from research/prestige for a producer facility. */
export function productionMult(s: GameState, fac: FacilityId): number {
  let m = 1 + prestigeValue(s, "dawnproduction");
  if (s.research.sharptools && (fac === "lumbercamp" || fac === "miningcamp" || fac === "foragershut")) m *= 1.25;
  if (fac === "fendredger") m *= 1 + prestigeValue(s, "moonsense");
  m *= globalBuffMult(s);
  if (fac === "caravanpost") {
    m *= caravanBuffMult(s);
    if (s.rival.caravanDamaged) m *= 0.5;
  }
  return m;
}
export function converterRateMult(s: GameState, fac: FacilityId): number {
  let m = 1 + prestigeValue(s, "dawnproduction");
  if (s.research.bellows && fac === "smithy") m *= 1.3;
  if (s.research.distillation && fac === "alchemyhut") m *= 1.3;
  m *= globalBuffMult(s);
  return m;
}

/** Current rate per second of a producer facility (0 if not built). */
export function producerRate(s: GameState, fac: FacilityId, offline = false): number {
  const def = FACILITIES[fac];
  if (!def.produces) return 0;
  const lvl = s.facilities[fac].level;
  if (lvl <= 0) return 0;
  return def.produces.rate * lvl * workerMult(s, fac, offline) * productionMult(s, fac);
}

// ---- storage -------------------------------------------------------------------
export function storageCap(s: GameState, res: ResourceId): number {
  const meta = RESOURCES[res];
  if (meta.capBase === null) return Infinity;
  const wl = Math.max(1, s.facilities.warehouse.level);
  return Math.round(meta.capBase * (1 + WAREHOUSE_CAP_GROWTH * (wl - 1)));
}
/** Add resource respecting cap; returns amount actually added. */
export function addResource(s: GameState, res: ResourceId, amount: number): number {
  if (amount <= 0) return 0;
  const cap = storageCap(s, res);
  const space = cap - s.resources[res];
  const added = Math.max(0, Math.min(amount, space));
  s.resources[res] += added;
  s.lifetime[res] += added;
  return added;
}

export function intelCap(s: GameState): number {
  let cap = INTEL_CAP_BASE + INTEL_CAP_PER_LEVEL * s.facilities.scoutlodge.level;
  if (s.research.signalcodes) cap += 5;
  cap += prestigeValue(s, "deeppockets");
  return cap;
}

export function managerSlotCap(s: GameState): number {
  let n = MANAGER_SLOTS_BASE + prestigeValue(s, "stewardship");
  if (s.research.managerslot) n += 1;
  return n;
}
export function managerActive(s: GameState, id: string): boolean {
  return !!s.managers[id] && s.managerSlots.includes(id);
}

export function offlineEfficiency(s: GameState): number {
  let eff = BASE_OFFLINE_EFF;
  if (s.research.offlinelog1) eff += OFFLINE_EFF_RESEARCH;
  if (s.research.offlinelog2) eff += OFFLINE_EFF_RESEARCH;
  if (managerActive(s, "archivist")) eff += ARCHIVIST_OFFLINE_BONUS;
  eff += prestigeValue(s, "twilightledgers");
  return Math.min(1, eff);
}

export function trainingMult(s: GameState): number {
  return 1 + s.facilities.trainingyard.level * TRAINING_STRENGTH_PER_LEVEL;
}

export function regionsUnlockedCount(s: GameState): number {
  return Object.values(s.regions).filter((r) => r.unlocked).length;
}

export function addStat(s: GameState, key: string, amount = 1): void {
  s.stats[key] = (s.stats[key] ?? 0) + amount;
}

export function rivalBaseWeights(p: RivalPersonality) {
  return { ...RIVAL_BASE_WEIGHTS[p] };
}

/** Net production/consumption per second per resource (for the ledger UI). */
export function computeRates(s: GameState): Partial<Record<ResourceId, { income: number; usage: number }>> {
  const out: Partial<Record<ResourceId, { income: number; usage: number }>> = {};
  const bump = (res: ResourceId, income: number, usage: number) => {
    const r = (out[res] ??= { income: 0, usage: 0 });
    r.income += income; r.usage += usage;
  };
  for (const id of Object.keys(FACILITIES) as FacilityId[]) {
    const def = FACILITIES[id];
    const lvl = s.facilities[id].level;
    if (lvl <= 0) continue;
    if (def.produces && def.produces.rate > 0) bump(def.produces.resource, producerRate(s, id), 0);
    if (def.converter) {
      const running = Object.entries(def.converter.inputs).every(([r, q]) => s.resources[r as ResourceId] >= (q ?? 0))
        && s.resources[def.converter.output] < storageCap(s, def.converter.output)
        && (id !== "beaconshrine" || managerActive(s, "beaconkeeper"));
      if (!running) continue;
      const cycles = def.converter.rate * lvl * workerMult(s, id) * converterRateMult(s, id);
      for (const [r, q] of Object.entries(def.converter.inputs)) bump(r as ResourceId, 0, cycles * (q ?? 1));
      bump(def.converter.output, cycles * def.converter.outQty, 0);
    }
  }
  return out;
}
