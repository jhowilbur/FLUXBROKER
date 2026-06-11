// Side-panel renderers. Each panel is a pure render of state + action calls
// back into the App via the UIHost interface (no circular imports).

import {
  ARCHIVE_TIER_LEVEL, BUFFER_SECONDS, EXP_POLICIES, FACILITIES, INTEL_COSTS,
  MANAGERS, OFFLINE_POLICIES, PARTY_MAX, PRESTIGE_UPGRADES, REGIONS,
  REGION_ORDER, REPAIR_COST, RESEARCH, RESOURCES, RIVAL_NAMES, TRAITS,
} from "../core/balance";
import { formatDuration, formatNumber, formatRate } from "../core/format";
import {
  assignedWorkers, canAfford, computeRates, facilityWorkerSlots, intelCap,
  managerActive, managerSlotCap, offlineEfficiency, producerRate, recruitCost,
  rosterCap, upgradeCost, workerCap,
} from "../core/state";
import type { ExpeditionPolicyId, FacilityId, GameState, OfflinePolicyId, RegionId, Stance } from "../core/types";
import { partyStrength, provisionCost, expeditionDuration } from "../sim/expedition";
import { dawnshardPreview, beaconRestored, prestigeUpgradeCost } from "../sim/prestige";
import { canUnlockRegion, regionRequirementProgress } from "../sim/unlock";
import { btn, costSpan, el, portrait } from "./dom";

export type TabId =
  | "build" | "roster" | "expeditions" | "map" | "rival"
  | "research" | "automation" | "prestige" | "stats" | "settings";

/** Actions the panels can invoke on the app. */
export interface UIHost {
  state: GameState;
  refresh(): void;
  toast(text: string, color?: string): void;
  sfx(name: string): void;
  // actions
  buyUpgrade(fac: FacilityId): void;
  collectFacility(fac: FacilityId): void;
  repairCaravan(): void;
  recruit(kind: "worker" | "hero"): void;
  assign(memberId: number, fac: FacilityId | null): void;
  startExpedition(region: RegionId, heroIds: number[], policy: ExpeditionPolicyId, gear: boolean, potions: boolean, repeat: boolean): void;
  toggleRepeat(runId: number): void;
  unlockRegion(region: RegionId): void;
  chooseStance(stance: Stance): void;
  intelAction(kind: "history" | "prediction" | "shift" | "manifest"): void;
  setOfflinePolicy(p: OfflinePolicyId): void;
  setCustomWeight(stance: Stance, value: number): void;
  buyResearch(id: string): void;
  hireManager(id: string): void;
  toggleManagerSlot(id: string): void;
  craftFlame(): void;
  feedBeaconAll(): void;
  openPrestigeConfirm(): void;
  buyPrestigeUpgrade(id: string): void;
  setSetting(key: string, value: boolean | number): void;
  exportSaveText(): string;
  importSaveText(text: string): void;
  resetSaveConfirm(): void;
  replayTutorial(): void;
  // ephemeral panel UI state (survives re-render)
  panelMemory: Record<string, unknown>;
}

export const TAB_DEFS: { id: TabId; label: string; visible: (s: GameState) => boolean }[] = [
  { id: "build", label: "Build", visible: () => true },
  { id: "roster", label: "Roster", visible: () => true },
  { id: "expeditions", label: "Expedit.", visible: () => true },
  { id: "map", label: "Map", visible: () => true },
  { id: "rival", label: "Rival", visible: (s) => s.regions.moonfen.unlocked },
  { id: "research", label: "Research", visible: (s) => s.regions.whisperwood.unlocked },
  { id: "automation", label: "Autom.", visible: (s) => s.regions.whisperwood.unlocked },
  { id: "prestige", label: "Beacon", visible: (s) => s.regions.ashenspire.unlocked || s.prestige.resets > 0 },
  { id: "stats", label: "Stats", visible: () => true },
  { id: "settings", label: "Settings", visible: () => true },
];

export function renderPanel(host: UIHost, tab: TabId, root: HTMLElement): void {
  root.replaceChildren();
  switch (tab) {
    case "build": return renderBuild(host, root);
    case "roster": return renderRoster(host, root);
    case "expeditions": return renderExpeditions(host, root);
    case "map": return renderMap(host, root);
    case "rival": return renderRival(host, root);
    case "research": return renderResearch(host, root);
    case "automation": return renderAutomation(host, root);
    case "prestige": return renderPrestige(host, root);
    case "stats": return renderStats(host, root);
    case "settings": return renderSettings(host, root);
  }
}

// ---------------------------------------------------------------------------
function renderBuild(host: UIHost, root: HTMLElement): void {
  const s = host.state;
  root.append(el("h3", undefined, "GUILD FACILITIES"));
  for (const id of Object.keys(FACILITIES) as FacilityId[]) {
    const def = FACILITIES[id];
    if (!s.regions[def.region].unlocked) continue;
    const lvl = s.facilities[id].level;
    const card = el("div", { class: "card", id: `fac-${id}` });
    const title = el("h4", undefined, `${def.name} `, el("span", { class: "lvl" }, lvl > 0 ? `Lv ${lvl}` : "— not built"));
    card.append(title, el("div", { class: "dim small" }, def.desc));

    // status line
    const status = el("div", { class: "row small" });
    if (def.produces && lvl > 0 && def.produces.rate > 0) {
      status.append(el("span", { class: "dim" }, `Output ${formatRate(producerRate(s, id))} ${RESOURCES[def.produces.resource].icon}`));
    }
    if (def.converter && lvl > 0) {
      const inputs = Object.entries(def.converter.inputs).map(([r, q]) => `${q} ${RESOURCES[r as ResourceIdT].icon}`).join("+");
      status.append(el("span", { class: "dim" }, `${inputs} → ${def.converter.outQty} ${RESOURCES[def.converter.output].icon}`));
      const starving = Object.entries(def.converter.inputs).some(([r, q]) => s.resources[r as ResourceIdT] < (q ?? 0));
      if (starving) status.append(el("span", { class: "tag" }, "waiting for inputs"));
      else status.append(el("span", { class: "tag on" }, "running"));
    }
    if (id === "scoutlodge" && lvl > 0) {
      status.append(el("span", { class: "dim" }, `Intel ${Math.floor(s.rival.intel)}/${intelCap(s)}`));
    }
    const slots = facilityWorkerSlots(s, id);
    if (slots > 0) {
      const n = assignedWorkers(s, id).length;
      status.append(el("span", { class: n === 0 ? "tag" : "tag on" }, `workers ${n}/${slots}`));
    }
    if (status.childNodes.length) card.append(status);

    // buffer bar + collect
    if (def.produces && lvl > 0 && def.produces.rate > 0 && def.produces.resource !== "coin") {
      const rate = producerRate(s, id);
      const buf = s.buffers[id] ?? 0;
      const frac = rate > 0 ? Math.min(1, buf / (rate * BUFFER_SECONDS)) : 0;
      const row = el("div", { class: "row" });
      const bar = el("div", { class: "bar-mini" }, el("div"));
      (bar.firstChild as HTMLElement).style.width = `${Math.round(frac * 100)}%`;
      row.append(bar, el("span", { class: "small dim" }, `${formatNumber(Math.floor(buf))} stored`));
      const collectBtn = btn("Collect", () => host.collectFacility(id));
      if (buf < 1) collectBtn.disabled = true;
      row.append(collectBtn);
      if (frac >= 0.98) row.append(el("span", { class: "tag" }, "FULL — trickling 50%"));
      card.append(row);
    }
    if (id === "caravanpost" && s.rival.caravanDamaged && lvl > 0) {
      const row = el("div", { class: "row" });
      row.append(el("span", { class: "tag" }, "DAMAGED −50%"));
      const r = btn("Repair", () => host.repairCaravan());
      r.disabled = !canAfford(s, REPAIR_COST);
      row.append(r, costSpan(s, REPAIR_COST));
      card.append(row);
    }
    if (id === "beaconshrine" && lvl > 0) {
      const row = el("div", { class: "row" });
      const craft = btn("Craft 1 Beacon Flame", () => host.craftFlame());
      craft.disabled = !canAfford(s, { moonstone: 6, relics: 1 });
      row.append(craft, costSpan(s, { moonstone: 6, relics: 1 }));
      card.append(row);
    }

    // upgrade row
    const max = lvl >= def.maxLevel;
    const row = el("div", { class: "row" });
    if (!max) {
      const cost = upgradeCost(s, id);
      const b = btn(lvl === 0 ? "Build" : `Upgrade → Lv ${lvl + 1}`, () => host.buyUpgrade(id), lvl === 0 ? "primary" : "");
      b.disabled = !canAfford(s, cost);
      row.append(b, costSpan(s, cost));
    } else {
      row.append(el("span", { class: "tag on" }, "MAX LEVEL"));
    }
    card.append(row);
    root.append(card);
  }
}
type ResourceIdT = keyof typeof RESOURCES;

// ---------------------------------------------------------------------------
function renderRoster(host: UIHost, root: HTMLElement): void {
  const s = host.state;
  root.append(el("h3", undefined, "GUILD ROSTER"));
  const cap = rosterCap(s);
  const workers = s.members.filter((m) => m.kind === "worker");
  const heroes = s.members.filter((m) => m.kind === "hero");
  root.append(el("div", { class: "dim small" },
    `Members ${s.members.length}/${cap} · worker capacity ${workers.length}/${Math.min(cap, workerCap(s))} · Guild Hall raises the roster, Hireling Quarters house more workers.`));

  const rec = el("div", { class: "card" });
  rec.append(el("h4", undefined, "Recruit"));
  const row = el("div", { class: "row" });
  const wb = btn(`Worker — ${formatNumber(recruitCost(s, "worker"))} ◉`, () => host.recruit("worker"), "primary");
  wb.id = "recruit-worker";
  wb.disabled = s.resources.coin < recruitCost(s, "worker") || s.members.length >= cap || workers.length >= workerCap(s);
  const hb = btn(`Hero — ${formatNumber(recruitCost(s, "hero"))} ◉`, () => host.recruit("hero"), "primary");
  hb.disabled = s.resources.coin < recruitCost(s, "hero") || s.members.length >= cap;
  row.append(wb, hb);
  rec.append(row, el("div", { class: "dim small" }, "Workers boost facilities they are assigned to. Heroes run expeditions."));
  root.append(rec);

  for (const m of [...heroes, ...workers]) {
    const card = el("div", { class: "member-row" });
    card.append(portrait(m.id * 7 + s.seed, m.kind === "hero"));
    const info = el("div", { style: "flex:1" });
    const trait = TRAITS[m.trait];
    info.append(el("div", undefined,
      el("strong", undefined, m.name),
      el("span", { class: "dim small" }, `  ${m.kind === "hero" ? "Hero" : "Worker"} · Lv ${m.level} · eff ${m.efficiency.toFixed(2)}`)));
    info.append(el("div", { class: "small", title: trait.desc },
      el("span", { class: "tag on", title: trait.desc }, trait.name),
      " ",
      el("span", { class: "dim" },
        m.status === "resting" ? ` resting ${formatDuration(m.restRemaining)}`
        : m.status === "expedition" ? " on expedition"
        : m.status === "working" ? ` at ${m.assignedTo ? FACILITIES[m.assignedTo].name : "?"}` : " idle")));
    card.append(info);
    if (m.kind === "worker" && m.status !== "expedition") {
      const sel = el("select") as HTMLSelectElement;
      sel.append(el("option", { value: "" }, "— unassigned"));
      for (const fid of Object.keys(FACILITIES) as FacilityId[]) {
        if (!s.regions[FACILITIES[fid].region].unlocked) continue;
        const slots = facilityWorkerSlots(s, fid);
        if (slots === 0) continue;
        const used = assignedWorkers(s, fid).length;
        const opt = el("option", { value: fid }, `${FACILITIES[fid].name} (${used}/${slots})`) as HTMLOptionElement;
        if (used >= slots && m.assignedTo !== fid) opt.disabled = true;
        if (m.assignedTo === fid) opt.selected = true;
        sel.append(opt);
      }
      sel.addEventListener("change", () => {
        const focus = { memberId: m.id, value: sel.value };
        host.assign(m.id, (sel.value || null) as FacilityId | null);
        // Defer the refresh so the select element survives until the
        // change event has fully bubbled — otherwise it gets yanked out
        // of the DOM mid-event, focus is lost, and the UI looks frozen
        // until the next frame. After the refresh, restore the focus.
        host.panelMemory._rosterFocus = focus;
        setTimeout(() => {
          const pending = host.panelMemory._rosterFocus as { memberId: number; value: string } | undefined;
          host.refresh();
          if (pending) {
            const target = document.querySelector(`select[data-member-id="${pending.memberId}"]`) as HTMLSelectElement | null;
            if (target) {
              target.value = pending.value;
              target.focus();
            }
            delete host.panelMemory._rosterFocus;
          }
        }, 0);
      });
      sel.dataset.memberId = String(m.id);
      card.append(sel);
    }
    root.append(card);
  }
  if (s.members.length === 0) {
    root.append(el("div", { class: "dim" }, "The hall stands empty. Recruit your first worker."));
  }
}

// ---------------------------------------------------------------------------
function renderExpeditions(host: UIHost, root: HTMLElement): void {
  const s = host.state;
  root.append(el("h3", undefined, "EXPEDITIONS"));
  const mem = host.panelMemory;

  // active runs
  for (const run of s.expeditions) {
    const card = el("div", { class: "card" });
    const reg = REGIONS[run.region];
    card.append(el("h4", undefined, `${reg.expedition.name} `, el("span", { class: "dim small" }, `(${reg.name})`)));
    const frac = 1 - run.remaining / run.duration;
    const bar = el("div", { class: "bar-mini amber" }, el("div"));
    (bar.firstChild as HTMLElement).style.width = `${Math.round(frac * 100)}%`;
    const row = el("div", { class: "row" });
    row.append(bar, el("span", { class: "small dim" }, formatDuration(run.remaining)));
    const names = run.heroIds.map((id) => s.members.find((m) => m.id === id)?.name.split(" ")[0] ?? "?").join(", ");
    card.append(row, el("div", { class: "small dim" }, `${names} · ${EXP_POLICIES[run.policy].name}`));
    if (s.research.autoexpedition) {
      const t = btn(run.autoRepeat ? "↻ auto-repeat ON" : "↻ auto-repeat off", () => host.toggleRepeat(run.id), run.autoRepeat ? "primary" : "");
      if (!managerActive(s, "scoutcaptain")) t.title = "Requires the Scout Captain manager slotted";
      card.append(el("div", { class: "row" }, t));
    }
    root.append(card);
  }

  if (s.lastExpedition) {
    const r = s.lastExpedition;
    const card = el("div", { class: "card" });
    card.append(el("h4", undefined, `Last result — ${r.tier.toUpperCase()}`));
    card.append(el("div", { class: "small dim" }, r.story));
    const gains = Object.entries(r.rewards).map(([res, v]) => `+${formatNumber(v ?? 0)} ${RESOURCES[res as ResourceIdT].name}`).join(" · ");
    card.append(el("div", { class: "small" }, gains || "No haul."));
    if (r.levelUps.length) card.append(el("div", { class: "small", style: "color:var(--teal)" }, `Level up: ${r.levelUps.join(", ")}`));
    if (r.injured.length) card.append(el("div", { class: "small", style: "color:var(--red)" }, `Injured: ${r.injured.join(", ")}`));
    root.append(card);
  }

  // launcher
  const idleHeroes = s.members.filter((m) => m.kind === "hero" && m.status === "idle");
  const card = el("div", { class: "card", id: "expedition-launcher" });
  card.append(el("h4", undefined, "Plan an expedition"));
  if (s.members.filter((m) => m.kind === "hero").length === 0) {
    card.append(el("div", { class: "dim" }, "Recruit a hero first (Roster panel)."));
    root.append(card); return;
  }

  const region = (mem.expRegion as RegionId) ?? "mosslight";
  const regionSel = el("select") as HTMLSelectElement;
  for (const rid of REGION_ORDER) {
    if (!s.regions[rid].unlocked) continue;
    const opt = el("option", { value: rid }, REGIONS[rid].name) as HTMLOptionElement;
    if (rid === region) opt.selected = true;
    regionSel.append(opt);
  }
  regionSel.addEventListener("change", () => { mem.expRegion = regionSel.value; host.refresh(); });

  const policy = (mem.expPolicy as ExpeditionPolicyId) ?? "balanced";
  const policySel = el("select") as HTMLSelectElement;
  const policiesUnlocked = s.regions.whisperwood.unlocked;
  for (const p of Object.values(EXP_POLICIES)) {
    if (!policiesUnlocked && p.id !== "balanced" && p.id !== "cautious") continue;
    const opt = el("option", { value: p.id, title: p.desc }, p.name) as HTMLOptionElement;
    if (p.id === policy) opt.selected = true;
    policySel.append(opt);
  }
  policySel.addEventListener("change", () => { mem.expPolicy = policySel.value; host.refresh(); });
  card.append(el("div", { class: "row" }, el("span", { class: "dim small" }, "Region"), regionSel, el("span", { class: "dim small" }, "Policy"), policySel));
  card.append(el("div", { class: "dim small" }, EXP_POLICIES[policy].desc));
  if (region === "gloamwild") {
    card.append(el("div", { class: "small", style: "color:var(--magenta)" },
      `Deep Delve — depth ${s.gloamDepth}: +${Math.round(s.gloamDepth * 15)}% rewards, +${Math.round(s.gloamDepth * 12)}% danger. Each successful delve goes deeper (resets on prestige).`));
  }

  // party picker
  const picked = new Set((mem.expParty as number[]) ?? []);
  for (const id of [...picked]) if (!idleHeroes.some((h) => h.id === id)) picked.delete(id);
  const party = el("div", { class: "row" });
  party.append(el("span", { class: "dim small" }, `Party (max ${PARTY_MAX}):`));
  for (const h of idleHeroes) {
    const on = picked.has(h.id);
    const b = btn(`${h.name.split(" ")[0]} L${h.level}`, () => {
      if (picked.has(h.id)) picked.delete(h.id);
      else if (picked.size < PARTY_MAX) picked.add(h.id);
      mem.expParty = [...picked];
      host.refresh();
    }, on ? "primary" : "");
    party.append(b);
  }
  if (idleHeroes.length === 0) party.append(el("span", { class: "dim small" }, "no idle heroes"));
  card.append(party);

  const gear = (mem.expGear as boolean) ?? false;
  const pots = (mem.expPots as boolean) ?? false;
  const supplies = el("div", { class: "row" });
  if (s.regions.ironroot.unlocked) {
    const gb = btn(`⚙ gear ${gear ? "ON" : "off"}`, () => { mem.expGear = !gear; host.refresh(); }, gear ? "primary" : "");
    gb.title = "+25% strength per hero, consumes 1 Iron Gear each";
    supplies.append(gb);
  }
  if (s.regions.whisperwood.unlocked) {
    const pb = btn(`⚗ potions ${pots ? "ON" : "off"}`, () => { mem.expPots = !pots; host.refresh(); }, pots ? "primary" : "");
    pb.title = "+15% outcome roll per hero, consumes 1 Potion each";
    supplies.append(pb);
  }
  if (supplies.childNodes.length) card.append(supplies);

  const partyArr = [...picked];
  const cost = provisionCost(s, region, Math.max(1, partyArr.length), policy);
  const dur = expeditionDuration(s, region);
  const strength = partyStrength(s, partyArr, gear ? partyArr.length : 0);
  const diff = REGIONS[region].difficulty;
  const ratio = strength / diff;
  const forecast = ratio >= 1.4 ? "looks easy" : ratio >= 0.9 ? "looks fair" : ratio >= 0.6 ? "looks risky" : "looks desperate";
  card.append(el("div", { class: "small dim" },
    `Duration ${formatDuration(dur)} · costs ${cost} 🍞 Provisions (have ${Math.floor(s.resources.provisions)}) · strength ${strength.toFixed(1)} vs difficulty ${diff} — ${forecast}`));

  const start = btn("⚑ Send expedition", () => {
    host.startExpedition(region, partyArr, policy, gear, pots, false);
  }, "primary");
  start.id = "btn-start-expedition";
  start.disabled = partyArr.length === 0 || s.resources.provisions < cost;
  card.append(el("div", { class: "row" }, start));
  root.append(card);
}

// ---------------------------------------------------------------------------
function renderMap(host: UIHost, root: HTMLElement): void {
  const s = host.state;
  root.append(el("h3", undefined, "REGION MAP"));
  root.append(el("div", { class: "dim small" }, "The Gloam recedes as your lanterns reach further."));
  for (const rid of REGION_ORDER) {
    const def = REGIONS[rid];
    const st = s.regions[rid];
    const card = el("div", { class: `card${st.unlocked ? "" : " locked"}` });
    const strip = el("div", { style: `height:10px;margin:-8px -8px 6px;background:linear-gradient(90deg,${regionColor(rid)},#0e0b1e)` });
    card.append(strip);
    card.append(el("h4", undefined, `${st.unlocked ? "🏮" : "🌫"} ${def.name}`));
    card.append(el("div", { class: "dim small" }, def.blurb));
    if (st.unlocked) {
      const bar = el("div", { class: "bar-mini moon" }, el("div"));
      (bar.firstChild as HTMLElement).style.width = `${Math.round(st.progress)}%`;
      card.append(el("div", { class: "row" }, el("span", { class: "small dim" }, "explored"), bar, el("span", { class: "small" }, `${Math.floor(st.progress)}%`)));
      if (rid === "gloamwild" && s.gloamDepth > 0) {
        card.append(el("div", { class: "small", style: "color:var(--magenta)" }, `Deep Delve depth ${s.gloamDepth} · deepest ever ${s.stats.deepestDelve ?? s.gloamDepth}`));
      }
    } else {
      card.append(el("div", { class: "small" }, el("span", { class: "dim" }, "Requires: "), regionRequirementProgress(s, rid)));
      const row = el("div", { class: "row" });
      const can = canUnlockRegion(s, rid);
      const b = btn("Open the route", () => host.unlockRegion(rid), "primary");
      b.id = `unlock-${rid}`;
      b.disabled = !can;
      row.append(b, costSpan(s, def.unlockCost));
      card.append(row);
    }
    root.append(card);
  }
}
function regionColor(r: RegionId): string {
  return { mosslight: "#3e5a3c", ironroot: "#5d6470", whisperwood: "#2f4630", moonfen: "#24364a", ashenspire: "#4a4258", gloamwild: "#2a1d44" }[r];
}

// ---------------------------------------------------------------------------
function renderRival(host: UIHost, root: HTMLElement): void {
  const s = host.state;
  const r = s.rival;
  root.append(el("h3", undefined, "THE RIVAL GUILD"));

  const persona = el("div", { class: "card" });
  persona.append(el("h4", undefined, RIVAL_NAMES[r.personality]));
  const personaDesc: Record<string, string> = {
    predator: "A predator — smells weakness, punishes habitual traders.",
    broker: "A broker — profits first, adapts fast when coin is lost.",
    sentinel: "A sentinel — turtles after losses, wary near milestones.",
    trickster: "A trickster — breaks every pattern you think you've found.",
  };
  persona.append(el("div", { class: "dim small" }, personaDesc[r.personality]));
  persona.append(el("div", { class: "small" }, `Record vs them: `,
    el("span", { style: "color:var(--teal)" }, `${r.wins}W `),
    el("span", { style: "color:var(--red)" }, `${r.losses}L `),
    el("span", { class: "dim" }, `${r.ties}T`)));
  root.append(persona);

  // pending encounter
  const enc = el("div", { class: "card", id: "encounter-card" });
  if (r.pending) {
    enc.append(el("h4", undefined, "⚔ ENCOUNTER — choose your stance"));
    enc.append(el("div", { class: "dim small" }, `Your caravans cross theirs on the dusk road. Auto-resolves by policy in ${Math.ceil(r.pendingGrace)}s.`));
    const row = el("div", { class: "stance-btns" });
    row.append(
      btn("🤝 TRADE", () => host.chooseStance("trade"), "trade"),
      btn("🛡 GUARD", () => host.chooseStance("guard"), "guard"),
      btn("🗡 RAID", () => host.chooseStance("raid"), "raid"),
    );
    enc.append(row);
    enc.append(el("div", { class: "dim small" }, "Raid beats Trade · Trade beats Guard · Guard beats Raid · matches are a wash"));
    if (r.lastPrediction) {
      enc.append(el("div", { class: "small", style: "color:var(--moon)" },
        `Scouts whisper: likely ${r.lastPrediction.stance.toUpperCase()} (${r.lastPrediction.conf})`));
    }
  } else {
    enc.append(el("h4", undefined, "Next encounter"));
    enc.append(el("div", { class: "dim small" }, `The roads stay quiet for ~${formatDuration(Math.max(0, r.nextIn))}.`));
    if (managerActive(s, "caravanmaster")) {
      enc.append(el("div", { class: "small tag on" }, "Caravan Master resolves encounters instantly by policy"));
    }
  }
  root.append(enc);

  // last rounds
  const hist = el("div", { class: "card" });
  hist.append(el("h4", undefined, "Recent rounds"));
  const icons = el("div", { class: "history-icons" });
  const sym: Record<Stance, string> = { trade: "T", guard: "G", raid: "R" };
  for (const round of r.rounds.slice(-12)) {
    icons.append(el("span", { class: `h-ico ${round.result}`, title: `you ${round.player} · they ${round.rival} — ${round.note}` }, `${sym[round.player]}${sym[round.rival]}`));
  }
  if (r.rounds.length === 0) icons.append(el("span", { class: "dim small" }, "No history yet."));
  hist.append(icons);
  const last = r.rounds[r.rounds.length - 1];
  if (last) {
    hist.append(el("div", { class: "small", style: `margin-top:5px;color:var(--${last.result === "win" ? "teal" : last.result === "lose" ? "red" : "dim"})` },
      `${last.result.toUpperCase()}: you ${last.player.toUpperCase()}, they ${last.rival.toUpperCase()}${last.coinDelta ? ` (${last.coinDelta > 0 ? "+" : ""}${formatNumber(last.coinDelta)} ◉)` : ""}`));
    hist.append(el("div", { class: "dim small" }, last.note));
  }
  root.append(hist);

  // intelligence
  const intel = el("div", { class: "card" });
  intel.append(el("h4", undefined, `Intelligence — ${Math.floor(r.intel)}/${intelCap(s)} tokens`));
  const row = el("div", { class: "row" });
  const mk = (label: string, kind: "history" | "prediction" | "shift" | "manifest", cost: number, title: string) => {
    const b = btn(`${label} (${cost}⬡)`, () => host.intelAction(kind));
    b.title = title;
    b.disabled = r.intel < cost;
    return b;
  };
  row.append(
    mk("Full history", "history", INTEL_COSTS.history, "Review every recorded round"),
    mk("Prediction", "prediction", INTEL_COSTS.prediction, "A noisy read of their next stance"),
    mk("Posture shift", "shift", INTEL_COSTS.shift, "Detect rising aggression or caution"),
    mk("Fake manifest", "manifest", INTEL_COSTS.manifest, "Leak phantom trade caravans — bait their raiders into your guards"),
  );
  intel.append(row);
  const mem = host.panelMemory;
  if (mem.intelOutput) intel.append(el("div", { class: "small", style: "color:var(--moon);margin-top:5px;white-space:pre-wrap" }, String(mem.intelOutput)));
  if (r.fakeManifest > 0) intel.append(el("div", { class: "small tag on", style: "margin-top:4px" }, `fake manifest active (${r.fakeManifest} signals)`));
  root.append(intel);

  // offline policy
  const pol = el("div", { class: "card" });
  pol.append(el("h4", undefined, "Standing policy (offline & auto)"));
  pol.append(el("div", { class: "dim small" }, "When you are away — or the Caravan Master acts for you — this policy chooses your stance."));
  const sel = el("select", { id: "offline-policy" }) as HTMLSelectElement;
  for (const p of Object.values(OFFLINE_POLICIES)) {
    if (p.id === "custom" && !s.research.custompolicy) continue;
    const opt = el("option", { value: p.id, title: p.desc }, p.name) as HTMLOptionElement;
    if (r.offlinePolicy === p.id) opt.selected = true;
    sel.append(opt);
  }
  sel.addEventListener("change", () => host.setOfflinePolicy(sel.value as OfflinePolicyId));
  pol.append(el("div", { class: "row" }, sel));
  pol.append(el("div", { class: "dim small" }, OFFLINE_POLICIES[r.offlinePolicy].desc));
  if (r.offlinePolicy === "custom") {
    for (const st of ["trade", "guard", "raid"] as Stance[]) {
      const range = el("input", { type: "range", min: "0", max: "100", value: String(Math.round(r.customWeights[st] * 100)) }) as HTMLInputElement;
      range.addEventListener("input", () => host.setCustomWeight(st, Number(range.value) / 100));
      pol.append(el("div", { class: "row small" }, el("span", { style: "width:50px" }, st), range,
        el("span", { class: "dim" }, `${Math.round(r.customWeights[st] * 100)}`)));
    }
  }
  root.append(pol);
}

// ---------------------------------------------------------------------------
function renderResearch(host: UIHost, root: HTMLElement): void {
  const s = host.state;
  root.append(el("h3", undefined, "RESEARCH ARCHIVE"));
  const archLvl = s.facilities.archive.level;
  if (archLvl === 0) {
    root.append(el("div", { class: "dim" }, "Build the Research Archive (Build panel, Whisperwood) to begin."));
    return;
  }
  root.append(el("div", { class: "dim small" }, `Archive level ${archLvl} — unlocks research tiers 1–${archLvl}.`));
  for (const def of RESEARCH) {
    const owned = !!s.research[def.id];
    const tierOk = archLvl >= ARCHIVE_TIER_LEVEL[def.tier];
    const card = el("div", { class: `card${owned ? "" : tierOk ? "" : " locked"}` });
    card.append(el("h4", undefined, `${def.name} `, el("span", { class: "tag" }, `tier ${def.tier}`)));
    card.append(el("div", { class: "dim small" }, def.desc));
    const row = el("div", { class: "row" });
    if (owned) row.append(el("span", { class: "tag on" }, "RESEARCHED"));
    else if (!tierOk) row.append(el("span", { class: "tag" }, `needs Archive Lv ${ARCHIVE_TIER_LEVEL[def.tier]}`));
    else {
      const b = btn("Research", () => host.buyResearch(def.id), "primary");
      b.disabled = !canAfford(s, def.cost);
      row.append(b, costSpan(s, def.cost));
    }
    card.append(row);
    root.append(card);
  }
}

// ---------------------------------------------------------------------------
function renderAutomation(host: UIHost, root: HTMLElement): void {
  const s = host.state;
  root.append(el("h3", undefined, "AUTOMATION MANAGERS"));
  root.append(el("div", { class: "dim small" },
    `Hire managers, then slot them (${s.managerSlots.length}/${managerSlotCap(s)} slots). Slots come from prestige and research — choose what matters most.`));
  for (const def of MANAGERS) {
    const hired = !!s.managers[def.id];
    const slotted = s.managerSlots.includes(def.id);
    const reqOk = !def.requires || !!s.research[def.requires.replace("research:", "")];
    const card = el("div", { class: `card${reqOk ? "" : " locked"}` });
    card.append(el("h4", undefined, def.name, slotted ? el("span", { class: "tag on", style: "margin-left:6px" }, "ACTIVE") : ""));
    card.append(el("div", { class: "dim small" }, def.desc));
    const row = el("div", { class: "row" });
    if (!reqOk) row.append(el("span", { class: "tag" }, `requires ${def.requires!.replace("research:", "")} research`));
    else if (!hired) {
      const b = btn(`Hire — ${formatNumber(def.cost)} ◉`, () => host.hireManager(def.id), "primary");
      b.disabled = s.resources.coin < def.cost;
      row.append(b);
    } else {
      const b = btn(slotted ? "Unslot" : "Slot", () => host.toggleManagerSlot(def.id), slotted ? "" : "primary");
      if (!slotted && s.managerSlots.length >= managerSlotCap(s)) b.disabled = true;
      row.append(b);
    }
    card.append(row);
    root.append(card);
  }
}

// ---------------------------------------------------------------------------
function renderPrestige(host: UIHost, root: HTMLElement): void {
  const s = host.state;
  root.append(el("h3", undefined, "THE ANCIENT BEACON"));
  const p = s.prestige;

  const beacon = el("div", { class: "card" });
  beacon.append(el("h4", undefined, "Restoration"));
  const bar = el("div", { class: "bar-mini amber" }, el("div"));
  (bar.firstChild as HTMLElement).style.width = `${Math.round(p.beaconProgress)}%`;
  beacon.append(el("div", { class: "row" }, bar, el("span", { class: "small" }, `${Math.floor(p.beaconProgress)}%`)));
  beacon.append(el("div", { class: "dim small" }, `Feed Beacon Flames (${Math.floor(s.resources.beaconflame)} held) to relight the spire. 8 flames complete it.`));
  const row = el("div", { class: "row" });
  const feed = btn("🔥 Feed all flames", () => host.feedBeaconAll(), "primary");
  feed.id = "btn-feed-beacon";
  feed.disabled = s.resources.beaconflame < 1 || p.beaconProgress >= 100;
  row.append(feed);
  beacon.append(row);
  root.append(beacon);

  const shard = el("div", { class: "card" });
  shard.append(el("h4", undefined, `Dawnshards — ${formatNumber(p.dawnshards)} held`));
  const preview = dawnshardPreview(s);
  shard.append(el("div", { class: "small" }, `Prestiging now grants `, el("strong", { style: "color:var(--amber)" }, `${preview} ✦`)));
  shard.append(el("div", { class: "dim small" }, "From lifetime Coin, regions opened, beacons restored and Relics found this run."));
  const pb = btn("☀ PRESTIGE — relight the dawn", () => host.openPrestigeConfirm(), "primary");
  pb.id = "btn-prestige";
  pb.disabled = !beaconRestored(s);
  if (!beaconRestored(s)) shard.append(el("div", { class: "tag", style: "margin-top:4px" }, "restore the beacon to 100% first"));
  shard.append(el("div", { class: "row" }, pb));
  root.append(shard);

  root.append(el("h3", undefined, "PERMANENT UPGRADES"));
  for (const def of PRESTIGE_UPGRADES) {
    const lvl = p.upgrades[def.id] ?? 0;
    const card = el("div", { class: "card" });
    card.append(el("h4", undefined, `${def.name} `, el("span", { class: "lvl" }, `Lv ${lvl}/${def.maxLevel}`)));
    card.append(el("div", { class: "dim small" }, def.desc));
    const row = el("div", { class: "row" });
    if (lvl >= def.maxLevel) row.append(el("span", { class: "tag on" }, "MAX"));
    else {
      const cost = prestigeUpgradeCost(s, def.id);
      const b = btn(`Empower — ${cost} ✦`, () => host.buyPrestigeUpgrade(def.id), "primary");
      b.disabled = p.dawnshards < cost;
      row.append(b);
    }
    card.append(row);
    root.append(card);
  }
}

// ---------------------------------------------------------------------------
function renderStats(host: UIHost, root: HTMLElement): void {
  const s = host.state;
  root.append(el("h3", undefined, "PRODUCTION LEDGER"));
  const ledger = el("div", { class: "card" });
  const rates = computeRates(s);
  let any = false;
  for (const [res, r] of Object.entries(rates)) {
    if (!r || (r.income < 0.005 && r.usage < 0.005)) continue;
    any = true;
    const meta = RESOURCES[res as ResourceIdT];
    const net = r.income - r.usage;
    ledger.append(el("div", { class: "gain-row" },
      el("span", undefined, `${meta.icon} ${meta.name}`),
      el("span", undefined,
        el("span", { style: "color:var(--teal)" }, `+${formatRate(r.income).replace("/s", "")}`),
        el("span", { class: "dim" }, " / "),
        el("span", { style: "color:var(--red)" }, `−${formatRate(r.usage).replace("/s", "")}`),
        el("span", { class: "dim" }, " ⇒ "),
        el("span", { style: `color:var(--${net >= 0 ? "teal" : "red"})` }, formatRate(net)))));
  }
  if (!any) ledger.append(el("div", { class: "dim small" }, "Nothing is producing yet."));
  const idle = s.members.filter((m) => m.status === "idle").length;
  ledger.append(el("div", { class: "dim small", style: "margin-top:5px" },
    `Idle members: ${idle} · active expeditions: ${s.expeditions.length} · offline efficiency: ${Math.round(offlineEfficiency(s) * 100)}%`));
  root.append(ledger);

  root.append(el("h3", undefined, "STATISTICS"));
  const t = el("table", { class: "stats" });
  const rows: [string, string][] = [
    ["Active play time", formatDuration(s.stats.activeTime ?? 0)],
    ["Offline time credited", formatDuration(s.stats.offlineTime ?? 0)],
    ["Coin earned (lifetime, run)", formatNumber(Math.floor(s.lifetime.coin))],
    ["Timber gathered", formatNumber(Math.floor(s.lifetime.timber))],
    ["Ore gathered", formatNumber(Math.floor(s.lifetime.ore))],
    ["Herbs gathered", formatNumber(Math.floor(s.lifetime.herbs))],
    ["Provisions produced", formatNumber(Math.floor(s.lifetime.provisions))],
    ["Iron Gear crafted", formatNumber(Math.floor(s.lifetime.irongear))],
    ["Potions brewed", formatNumber(Math.floor(s.lifetime.potions))],
    ["Moonstone gathered", formatNumber(Math.floor(s.lifetime.moonstone))],
    ["Relics discovered", formatNumber(Math.floor(s.lifetime.relics))],
    ["Beacon Flames made", formatNumber(Math.floor(s.lifetime.beaconflame))],
    ["Upgrades purchased", formatNumber(s.stats.upgradesBought ?? 0)],
    ["Members recruited", formatNumber(s.stats.recruits ?? 0)],
    ["Expeditions started", formatNumber(s.stats.expeditionsStarted ?? 0)],
    ["Expeditions completed", formatNumber(s.stats.expeditionsCompleted ?? 0)],
    ["Hero level-ups", formatNumber(s.stats.heroLevels ?? 0)],
    ["Rival rounds", formatNumber(s.stats.rivalRounds ?? 0)],
    ["Rival record", `${s.stats.rivalWins ?? 0}W / ${s.stats.rivalLosses ?? 0}L / ${s.stats.rivalTies ?? 0}T`],
    ["Auto-resolved rounds", formatNumber(s.stats.rivalAutoRounds ?? 0)],
    ["Missions completed", formatNumber(s.stats.missionsCompleted ?? 0)],
    ["Missions auto-resolved", formatNumber(s.stats.missionsAutoResolved ?? 0)],
    ["Perfect timings", formatNumber(s.stats.perfectTimings ?? 0)],
    ["Beacons restored (total)", formatNumber(s.prestige.beaconsRestoredTotal)],
    ["Prestige resets", formatNumber(s.prestige.resets)],
    ["Dawnshards earned (total)", formatNumber(s.prestige.totalDawnshards)],
    ["Milestones reached", `${s.milestonesSeen.length}`],
  ];
  for (const [k, v] of rows) t.append(el("tr", undefined, el("td", undefined, k), el("td", undefined, v)));
  root.append(t);
}

// ---------------------------------------------------------------------------
function renderSettings(host: UIHost, root: HTMLElement): void {
  const s = host.state;
  root.append(el("h3", undefined, "SETTINGS"));
  const toggles: [string, string, boolean][] = [
    ["mute", "Mute all audio (M)", s.settings.mute],
    ["reducedIntensity", "Reduced intensity (gentler missions, no ambience)", s.settings.reducedIntensity],
    ["missionNotifications", "Active mission offers", s.settings.missionNotifications],
    ["autosave", "Autosave every 15s", s.settings.autosave],
  ];
  const card = el("div", { class: "card" });
  for (const [key, label, val] of toggles) {
    const row = el("div", { class: "row" });
    const b = btn(val ? "ON " : "off", () => host.setSetting(key, !val), val ? "primary" : "");
    b.id = `setting-${key}`;
    b.style.width = "52px";
    row.append(b, el("span", undefined, label));
    card.append(row);
  }
  const vol = el("input", { type: "range", min: "0", max: "100", value: String(Math.round(s.settings.volume * 100)) }) as HTMLInputElement;
  vol.addEventListener("change", () => host.setSetting("volume", Number(vol.value) / 100));
  card.append(el("div", { class: "row" }, el("span", undefined, "Volume"), vol));
  root.append(card);

  const save = el("div", { class: "card" });
  save.append(el("h4", undefined, "Save data"));
  const ta = el("textarea", { rows: "3", style: "width:100%", placeholder: "Exported save appears here; paste a GLOAM1. string to import." }) as HTMLTextAreaElement;
  const row = el("div", { class: "row" });
  row.append(
    btn("Export", () => { ta.value = host.exportSaveText(); ta.select(); host.toast("Save exported — copy the text below."); }),
    btn("Import", () => host.importSaveText(ta.value)),
    btn("Reset save…", () => host.resetSaveConfirm(), "danger"),
  );
  save.append(row, ta);
  root.append(save);

  const tut = el("div", { class: "card" });
  tut.append(el("h4", undefined, "Tutorial"));
  tut.append(el("div", { class: "row" }, btn("Replay tutorial", () => host.replayTutorial())));
  root.append(tut);

  root.append(el("div", { class: "dim small" },
    "Gloamward is a provisional working title. All art and audio are procedural. Your save lives in this browser's localStorage."));
}
