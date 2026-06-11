// simTick — the one simulation step used by BOTH online play and offline
// replay (see DECISIONS.md D4). All rates are per-second and dt-scaled.

import {
  BEACONKEEPER_RESERVE, BUFFER_SECONDS, FACILITIES, INTEL_BASE_RATE,
  MISSION_INTERVAL, OVERFLOW_TRICKLE, QUARTERMASTER_RESERVE, REPAIR_COST,
  RIVAL_GRACE, RIVAL_INTERVAL,
} from "../core/balance";
import type { ExpeditionResult, FacilityId, GameState, ResourceId, RivalRound } from "../core/types";
import {
  addResource, canAfford, converterRateMult, intelCap, managerActive, payCost,
  producerRate, storageCap, workerMult,
} from "../core/state";
import { resolveExpedition, tryRepeat } from "./expedition";
import { applyEncounter, chooseRivalStance } from "./rival";
import { policyChoose } from "./policy";

export interface TickOpts {
  offline: boolean;
  efficiency: number; // production multiplier (1 online, offlineEff offline)
  rivalBudget?: { left: number }; // offline: max encounters applied this absence
}
export interface TickEvents {
  expeditionResults: ExpeditionResult[];
  rivalRounds: RivalRound[];
  overflowLost: Partial<Record<ResourceId, number>>;
  provisionsUsed: number;
  encounterReady: boolean;   // online: an encounter became pending this tick
  missionReady: boolean;     // online: a mission offer should spawn this tick
  missionExpired: boolean;   // online: pending offer expired (auto-resolve)
  recovered: string[];       // members done resting
}

const PRODUCERS: FacilityId[] = ["lumbercamp", "miningcamp", "foragershut", "caravanpost", "fendredger", "guildhall"];
const CONVERTERS: FacilityId[] = ["kitchen", "smithy", "alchemyhut", "beaconshrine"];

export function simTick(s: GameState, dt: number, opts: TickOpts): TickEvents {
  const ev: TickEvents = {
    expeditionResults: [], rivalRounds: [], overflowLost: {}, provisionsUsed: 0,
    encounterReady: false, missionReady: false, missionExpired: false, recovered: [],
  };
  if (dt <= 0) return ev;
  s.time += dt;
  const eff = opts.efficiency;
  const autoCollect = s.research.autocollect || managerActive(s, "steward");

  // ---- producers -----------------------------------------------------------
  for (const fac of PRODUCERS) {
    const def = FACILITIES[fac];
    if (!def.produces || s.facilities[fac].level <= 0) continue;
    const rate = producerRate(s, fac, opts.offline);
    if (rate <= 0) continue;
    const res = def.produces.resource;
    const amount = rate * eff * dt;
    if (fac === "guildhall" || res === "coin" || opts.offline || autoCollect) {
      // dues/coin and offline/auto-collect flow straight to storage
      const added = addResource(s, res, amount);
      const lost = amount - added;
      if (lost > 0.0001) ev.overflowLost[res] = (ev.overflowLost[res] ?? 0) + lost;
    } else {
      // online manual-collect: fill local buffer; full buffer trickles at 50%
      const bufCap = rate * BUFFER_SECONDS;
      const buf = s.buffers[fac] ?? 0;
      const space = bufCap - buf;
      if (space >= amount) {
        s.buffers[fac] = buf + amount;
      } else {
        s.buffers[fac] = bufCap;
        const spill = (amount - Math.max(0, space)) * OVERFLOW_TRICKLE;
        const added = addResource(s, res, spill);
        const lost = spill - added;
        if (lost > 0.0001) ev.overflowLost[res] = (ev.overflowLost[res] ?? 0) + lost;
      }
    }
  }

  // ---- scout lodge intel -----------------------------------------------------
  if (s.facilities.scoutlodge.level > 0) {
    let rate = INTEL_BASE_RATE * s.facilities.scoutlodge.level * workerMult(s, "scoutlodge", opts.offline);
    if (s.research.signalcodes) rate *= 1.5;
    s.rival.intel = Math.min(intelCap(s), s.rival.intel + rate * eff * dt);
  }

  // ---- converters -------------------------------------------------------------
  for (const fac of CONVERTERS) {
    const def = FACILITIES[fac];
    const conv = def.converter!;
    const lvl = s.facilities[fac].level;
    if (lvl <= 0) continue;
    // quartermaster keeps a reserve of inputs so raw chains don't starve fully
    const reserve = managerActive(s, "quartermaster") && s.research.autocraft ? QUARTERMASTER_RESERVE : 0;
    const cycleRate = conv.rate * lvl * workerMult(s, fac, opts.offline) * converterRateMult(s, fac);
    let cycles = cycleRate * eff * dt;
    // limited by inputs above reserve
    for (const [r, q] of Object.entries(conv.inputs)) {
      const avail = Math.max(0, s.resources[r as ResourceId] - reserve);
      cycles = Math.min(cycles, avail / (q ?? 1));
    }
    // limited by output space
    const outSpace = storageCap(s, conv.output) - s.resources[conv.output];
    cycles = Math.min(cycles, Math.max(0, outSpace) / conv.outQty);
    if (fac === "beaconshrine") {
      // shrine passive crafting only with Beacon Keeper; manual button otherwise
      if (!managerActive(s, "beaconkeeper")) cycles = 0;
      else cycles = Math.min(cycles, Math.max(0, s.resources.moonstone - BEACONKEEPER_RESERVE) / (conv.inputs.moonstone ?? 6));
    }
    if (cycles <= 0) continue;
    for (const [r, q] of Object.entries(conv.inputs)) {
      s.resources[r as ResourceId] -= cycles * (q ?? 1);
    }
    addResource(s, conv.output, cycles * conv.outQty);
  }

  // ---- warden auto-repair ------------------------------------------------------
  if (s.rival.caravanDamaged && managerActive(s, "warden") && canAfford(s, REPAIR_COST)) {
    payCost(s, REPAIR_COST);
    s.rival.caravanDamaged = false;
  }

  // ---- members: rest recovery (full speed offline) -------------------------------
  for (const m of s.members) {
    if (m.status === "resting") {
      m.restRemaining -= dt;
      if (m.restRemaining <= 0) {
        m.restRemaining = 0;
        m.status = m.kind === "worker" && m.assignedTo ? "working" : "idle";
        ev.recovered.push(m.name);
      }
    }
  }

  // ---- expeditions (timers full speed) --------------------------------------------
  if (s.expeditions.length > 0) {
    const finished: typeof s.expeditions = [];
    for (const run of s.expeditions) {
      run.remaining -= dt;
      if (run.remaining <= 0) finished.push(run);
    }
    for (const run of finished) {
      s.expeditions.splice(s.expeditions.indexOf(run), 1);
      ev.expeditionResults.push(resolveExpedition(s, run));
      if (run.autoRepeat && s.research.autoexpedition && managerActive(s, "scoutcaptain")) {
        const next = tryRepeat(s, run);
        if (next) ev.provisionsUsed += 0; // provisions tracked via startExpedition
      }
    }
  }

  // ---- rival encounters --------------------------------------------------------------
  if (s.regions.moonfen.unlocked) {
    if (s.rival.pending) {
      if (opts.offline) {
        // player left mid-encounter: the standing policy answers for them
        const player = policyChoose(s);
        const rival = chooseRivalStance(s);
        ev.rivalRounds.push(applyEncounter(s, player, rival, true));
        if (opts.rivalBudget) opts.rivalBudget.left -= 1;
        s.rival.pending = false;
        s.rival.nextIn = RIVAL_INTERVAL;
      } else {
        // online pending: grace ticks down, then policy auto-resolves
        s.rival.pendingGrace -= dt;
        if (s.rival.pendingGrace <= 0 || managerActive(s, "caravanmaster")) {
          const player = policyChoose(s);
          const rival = chooseRivalStance(s);
          ev.rivalRounds.push(applyEncounter(s, player, rival, true));
          s.rival.pending = false;
          s.rival.nextIn = RIVAL_INTERVAL;
        }
      }
    } else {
      s.rival.nextIn -= dt;
      if (s.rival.nextIn <= 0) {
        if (opts.offline || managerActive(s, "caravanmaster")) {
          if (opts.rivalBudget && opts.rivalBudget.left <= 0) {
            // budget for this absence exhausted: the roads stay quiet
            s.rival.nextIn = RIVAL_INTERVAL;
          } else {
            const player = policyChoose(s);
            const rival = chooseRivalStance(s);
            ev.rivalRounds.push(applyEncounter(s, player, rival, true));
            if (opts.rivalBudget) opts.rivalBudget.left -= 1;
            s.rival.nextIn += RIVAL_INTERVAL;
            if (s.rival.nextIn <= 0) s.rival.nextIn = RIVAL_INTERVAL; // huge dt safety
          }
        } else {
          s.rival.pending = true;
          s.rival.pendingGrace = RIVAL_GRACE;
          s.rival.nextIn = 0;
          ev.encounterReady = true;
        }
      }
    }
  }

  // ---- mission scheduler (online only; offline handled as aggregate baseline) ----------
  if (!opts.offline && s.regions.whisperwood.unlocked) {
    if (s.missionOffer) {
      s.missionOffer.expiresIn -= dt;
      if (s.missionOffer.expiresIn <= 0) ev.missionExpired = true; // app auto-resolves baseline
    } else {
      s.missionNextIn -= dt;
      if (s.missionNextIn <= 0) {
        s.missionNextIn = MISSION_INTERVAL;
        ev.missionReady = true; // app spawns the offer (respects notification toggle)
      }
    }
  }

  // ---- temp buffs (full speed) -----------------------------------------------------------
  if (s.buffs.length > 0) {
    for (const b of s.buffs) b.remaining -= dt;
    s.buffs = s.buffs.filter((b) => b.remaining > 0);
  }

  return ev;
}

/** Collect one facility's buffer into storage. Returns amount collected. */
export function collectBuffer(s: GameState, fac: FacilityId): number {
  const def = FACILITIES[fac];
  if (!def.produces) return 0;
  const buf = s.buffers[fac] ?? 0;
  if (buf <= 0) return 0;
  const added = addResource(s, def.produces.resource, buf);
  s.buffers[fac] = buf - added;
  return added;
}

export function collectAll(s: GameState): Partial<Record<ResourceId, number>> {
  const out: Partial<Record<ResourceId, number>> = {};
  for (const fac of PRODUCERS) {
    const def = FACILITIES[fac];
    if (!def.produces) continue;
    const got = collectBuffer(s, fac);
    if (got > 0) out[def.produces.resource] = (out[def.produces.resource] ?? 0) + got;
  }
  return out;
}
