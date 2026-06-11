// Region unlock requirements, milestone tracker, bottleneck detection.

import { BUFFER_SECONDS, FACILITIES, REGIONS, REGION_ORDER } from "../core/balance";
import type { FacilityId, GameState, MissionType, RegionId, ResourceId } from "../core/types";
import {
  assignedWorkers, canAfford, facilityWorkerSlots, intelCap, producerRate,
  storageCap, upgradeCost,
} from "../core/state";

/** Are the (pre-cost) requirements for a region met? */
export function regionRequirementMet(s: GameState, region: RegionId): boolean {
  switch (region) {
    case "mosslight": return true;
    case "ironroot": return s.facilities.guildhall.level >= 2 && s.lifetime.timber >= 300;
    case "whisperwood": return s.lifetime.irongear >= 12;
    case "moonfen": return s.facilities.scoutlodge.level >= 1 && s.regions.whisperwood.progress >= 35;
    case "ashenspire": return s.lifetime.moonstone >= 40;
    case "gloamwild": return s.prestige.resets >= 1;
  }
}

/** Human-readable requirement progress, e.g. "Guild Hall Lv 2 (1/2) · Timber 180/300". */
export function regionRequirementProgress(s: GameState, region: RegionId): string {
  switch (region) {
    case "mosslight": return "";
    case "ironroot":
      return `Guild Hall Lv ${Math.min(2, s.facilities.guildhall.level)}/2 · lifetime Timber ${Math.floor(Math.min(300, s.lifetime.timber))}/300`;
    case "whisperwood":
      return `lifetime Iron Gear ${Math.floor(Math.min(12, s.lifetime.irongear))}/12`;
    case "moonfen":
      return `Scout Lodge ${s.facilities.scoutlodge.level >= 1 ? "✓" : "✗"} · Whisperwood progress ${Math.floor(Math.min(35, s.regions.whisperwood.progress))}/35%`;
    case "ashenspire":
      return `lifetime Moonstone ${Math.floor(Math.min(40, s.lifetime.moonstone))}/40`;
    case "gloamwild":
      return s.prestige.resets >= 1 ? "Beacon restored ✓" : "Restore an Ancient Beacon (prestige)";
  }
}

export function canUnlockRegion(s: GameState, region: RegionId): boolean {
  return !s.regions[region].unlocked && regionRequirementMet(s, region)
    && canAfford(s, REGIONS[region].unlockCost);
}

/** The next locked region in canonical order (drives the milestone tracker). */
export function nextLockedRegion(s: GameState): RegionId | null {
  for (const id of REGION_ORDER) if (!s.regions[id].unlocked) return id;
  return null;
}

export function facilityVisible(s: GameState, fac: FacilityId): boolean {
  return s.regions[FACILITIES[fac].region].unlocked;
}

/** Mission types available at the current progression stage. */
export function missionPool(s: GameState): MissionType[] {
  const types: MissionType[] = ["ritual", "ambush", "rescue"];
  if (s.regions.moonfen.unlocked) types.push("rush", "hunt");
  if (s.regions.ashenspire.unlocked) types.push("defense");
  return types;
}
export function resourceVisible(s: GameState, res: ResourceId): boolean {
  if (s.resources[res] > 0 || s.lifetime[res] > 0) return true;
  switch (res) {
    case "coin": case "timber": return true;
    case "provisions": return s.facilities.kitchen.level > 0;
    case "ore": case "irongear": return s.regions.ironroot.unlocked;
    case "herbs": case "potions": return s.regions.whisperwood.unlocked;
    case "moonstone": case "relics": return s.regions.moonfen.unlocked;
    case "beaconflame": return s.regions.ashenspire.unlocked;
  }
}

// ---------------------------------------------------------------------------
// Bottlenecks — visible inefficiencies with recommendations.
// ---------------------------------------------------------------------------
export interface Alert { id: string; severity: "info" | "warn"; text: string; tip: string }

export function detectBottlenecks(s: GameState): Alert[] {
  const out: Alert[] = [];
  // warehouse full per resource
  for (const res of ["timber", "ore", "herbs", "provisions", "moonstone"] as ResourceId[]) {
    const cap = storageCap(s, res);
    if (isFinite(cap) && s.resources[res] >= cap * 0.98 && cap > 0) {
      out.push({ id: `full-${res}`, severity: "warn", text: `Warehouse full: ${res === "provisions" ? "Provisions" : res[0].toUpperCase() + res.slice(1)}`, tip: "Upgrade the Warehouse or spend the surplus." });
    }
  }
  // full buffers (collection needed)
  for (const [facStr, buf] of Object.entries(s.buffers)) {
    const fac = facStr as FacilityId;
    const rate = producerRate(s, fac);
    if (rate > 0 && (buf ?? 0) >= rate * BUFFER_SECONDS * 0.98) {
      out.push({ id: `buffer-${fac}`, severity: "warn", text: `${FACILITIES[fac].name} stores are full`, tip: s.research.autocollect ? "Auto-Collect is researched — slot the Guild Steward." : "Collect it, or research Auto-Collect." });
    }
  }
  // converters starved / blocked
  const converters: FacilityId[] = ["kitchen", "smithy", "alchemyhut", "beaconshrine"];
  for (const fac of converters) {
    const def = FACILITIES[fac];
    if (!def.converter || s.facilities[fac].level <= 0) continue;
    const inputsMissing = Object.entries(def.converter.inputs).some(([r, q]) => s.resources[r as ResourceId] < (q ?? 0));
    if (inputsMissing) {
      const inputName = Object.keys(def.converter.inputs).map((r) => r[0].toUpperCase() + r.slice(1)).join(" + ");
      out.push({ id: `starved-${fac}`, severity: "warn", text: `${def.name} is waiting for ${inputName}`, tip: "Raise gathering or assign workers to the producing camp." });
    } else {
      const outRes = def.converter.output;
      if (s.resources[outRes] >= storageCap(s, outRes)) {
        out.push({ id: `blocked-${fac}`, severity: "warn", text: `${def.name} output storage is full`, tip: "Spend the output or upgrade the Warehouse." });
      }
    }
  }
  // idle workers
  const idleWorkers = s.members.filter((m) => m.kind === "worker" && m.status === "idle").length;
  if (idleWorkers > 0) {
    out.push({ id: "idle-workers", severity: "info", text: `${idleWorkers} idle worker${idleWorkers > 1 ? "s" : ""}`, tip: "Assign them in the Roster panel." });
  }
  // idle heroes with provisions available
  const idleHeroes = s.members.filter((m) => m.kind === "hero" && m.status === "idle").length;
  if (idleHeroes > 0 && s.resources.provisions >= 10 && s.expeditions.length === 0) {
    out.push({ id: "idle-heroes", severity: "info", text: "Heroes are resting at the tavern", tip: "Send an expedition from the Expeditions panel." });
  }
  // intel full
  if (s.facilities.scoutlodge.level > 0 && s.rival.intel >= intelCap(s)) {
    out.push({ id: "intel-full", severity: "info", text: "Scout Lodge token storage is full", tip: "Spend Intel in the Rival panel." });
  }
  // caravan damaged / unprotected
  if (s.rival.caravanDamaged) {
    out.push({ id: "caravan-damaged", severity: "warn", text: "Caravan Post damaged (−50% Coin)", tip: "Repair it (50 Timber + 50 Coin) or slot the Warden." });
  }
  if (s.regions.moonfen.unlocked && s.facilities.caravanpost.level >= 3 && s.facilities.watchtower.level === 0) {
    out.push({ id: "caravan-unprotected", severity: "info", text: "Caravan route underprotected", tip: "Build the Watchtower to blunt rival Raids." });
  }
  // beacon stalled
  if (s.facilities.beaconshrine.level > 0 && s.resources.moonstone < 6 && s.prestige.beaconProgress < 100) {
    out.push({ id: "beacon-stalled", severity: "info", text: "Beacon Shrine short of Moonstone", tip: "Run Moonfen expeditions or upgrade the Fen Dredger." });
  }
  // expedition slot idle while provisions pile up
  if (s.expeditions.length === 0 && idleHeroes > 0 && s.resources.provisions >= storageCap(s, "provisions") * 0.9) {
    out.push({ id: "provisions-idle", severity: "info", text: "Provisions pile up unused", tip: "Longer expeditions put them to work." });
  }
  // affordable upgrade hint (gentle recommendation)
  if (out.length === 0) {
    for (const fac of ["lumbercamp", "guildhall", "warehouse"] as FacilityId[]) {
      if (s.facilities[fac].level > 0 && canAfford(s, upgradeCost(s, fac))) {
        out.push({ id: `hint-${fac}`, severity: "info", text: `${FACILITIES[fac].name} upgrade is affordable`, tip: "A solid next step — see the Build panel." });
        break;
      }
    }
  }
  // unassigned worker slots on built producers
  const producers: FacilityId[] = ["lumbercamp", "miningcamp", "foragershut", "caravanpost", "fendredger"];
  for (const fac of producers) {
    const slots = facilityWorkerSlots(s, fac);
    if (slots > 0 && assignedWorkers(s, fac).length === 0 && idleWorkers > 0) {
      out.push({ id: `unmanned-${fac}`, severity: "info", text: `${FACILITIES[fac].name} has no assigned workers`, tip: "Workers multiply its output." });
      break;
    }
  }
  return out.slice(0, 5);
}
