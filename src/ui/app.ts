// App orchestrator: boot, title screen, main loop, action handlers, missions,
// rival flow, persistence. Implements UIHost for the panels.

import {
  AUTOSAVE_SECONDS, FACILITIES, MISSION_EXPIRY, REGIONS, REPAIR_COST,
  RESEARCH, RIVAL_NAMES, MANAGERS, TICK_SECONDS,
} from "../core/balance";
import { formatNumber } from "../core/format";
import {
  addResource, canAfford, createMember, payCost, recruitCost, rosterCap,
  upgradeCost, workerCap, addStat, managerSlotCap,
} from "../core/state";
import type {
  ExpeditionPolicyId, FacilityId, GameState, MissionType, OfflinePolicyId,
  RegionId, RivalRound, Stance,
} from "../core/types";
import { audio } from "../audio/audio";
import { MissionGame, applyBaseline } from "../mission/missions";
import { simulateAbsence, simulateOffline } from "../sim/offline";
import { startExpedition } from "../sim/expedition";
import { checkMilestones } from "../sim/milestones";
import { buyPrestigeUpgrade, dawnshardPreview, feedBeacon, performPrestige } from "../sim/prestige";
import { applyEncounter, chooseRivalStance, deployFakeManifest, detectShift, predictStance } from "../sim/rival";
import { collectBuffer, collectAll, simTick } from "../sim/tick";
import { canUnlockRegion, missionPool } from "../sim/unlock";
import {
  exportSave, hasSave, importSave, loadGame, resetSave, saveGame, type KVStorage,
} from "../save/save";
import { VillageRenderer } from "../village/village";
import { btn, el } from "./dom";
import {
  closeModal, flashSaveIndicator, modalOpen, renderAlerts, renderBuffs,
  renderMilestone, renderTopbar, showConfirm, showModal, showOfflineSummary,
  showPrestigeConfirm, showRivalReveal, toast,
} from "./hud";
import { TAB_DEFS, renderPanel, type TabId, type UIHost } from "./panels";
import { Tutorial } from "./tutorial";
import { refreshDebugPanel, setupDebug } from "../debug/debug";

const INTEL_PRICE = { history: 1, prediction: 2, shift: 2, manifest: 3 };

export class App implements UIHost {
  state!: GameState;
  storage: KVStorage = localStorage;
  panelMemory: Record<string, unknown> = {};
  timewarp = 1;

  private village!: VillageRenderer;
  private tab: TabId = "build";
  private tabNotify = new Set<TabId>();
  private acc = 0;
  private uiAcc = 0;
  private saveAcc = 0;
  private lastFrame = performance.now();
  private mission: MissionGame | null = null;
  private tutorial!: Tutorial;
  private started = false;

  // ---------------------------------------------------------------- boot
  boot(): void {
    this.renderTitle();
    document.addEventListener("keydown", (e) => {
      if (!this.started && e.code === "Enter") {
        (document.getElementById("btn-continue") ?? document.getElementById("btn-new-game"))?.click();
        return;
      }
      this.onKey(e);
    });
    document.addEventListener("visibilitychange", () => this.onVisibility());
    window.addEventListener("beforeunload", () => { if (this.started) this.save(); });
    window.addEventListener("pointerdown", () => audio.unlock(), { once: true });
    window.addEventListener("keydown", () => audio.unlock(), { once: true });
  }

  private renderTitle(): void {
    const menu = document.getElementById("title-menu")!;
    menu.replaceChildren();
    const has = hasSave(this.storage);
    if (has) {
      const cont = btn("⛺ CONTINUE", () => this.startGame(false), "primary");
      cont.id = "btn-continue";
      menu.append(cont);
    }
    const newB = btn("🌱 NEW GAME", () => {
      if (has) showConfirm("Start over?", "A save already exists in this browser. Starting a new game will overwrite it.", "Overwrite and begin", () => this.startGame(true));
      else this.startGame(true);
    }, has ? "" : "primary");
    newB.id = "btn-new-game";
    menu.append(newB);
    menu.append(btn("📜 CREDITS", () => showModal((close) => {
      const m = el("div", { class: "modal" });
      m.append(el("h2", undefined, "CREDITS"));
      m.append(el("div", { class: "dim" },
        "Gloamward (provisional working title) — an original idle guild adventure. All pixel art, world, names and audio are procedural and original. Built with TypeScript, Vite and the HTML5 canvas."));
      m.append(el("div", { class: "actions" }, btn("Close", close, "primary")));
      return m;
    })));
    this.drawTitleArt();
  }

  private drawTitleArt(): void {
    const c = (document.getElementById("title-canvas") as HTMLCanvasElement).getContext("2d")!;
    c.imageSmoothingEnabled = false;
    c.fillStyle = "#181430"; c.fillRect(0, 0, 320, 100);
    // stars
    for (let i = 0; i < 60; i++) {
      c.fillStyle = i % 3 ? "#3a3260" : "#8a82b0";
      c.fillRect((i * 47) % 320, (i * 23) % 60, 1, 1);
    }
    // distant ridge
    c.fillStyle = "#221c3e";
    for (let x = 0; x < 320; x += 4) c.fillRect(x, 58 + Math.round(6 * Math.sin(x / 30)), 4, 42);
    // village silhouettes + lanterns
    c.fillStyle = "#0e0b1e";
    for (const [x, w, h] of [[30, 22, 14], [70, 16, 10], [120, 28, 18], [180, 18, 12], [230, 24, 15], [280, 16, 10]] as const) {
      c.fillRect(x, 86 - h, w, h);
      c.fillStyle = "#ffb84d"; c.fillRect(x + 4, 86 - h + 4, 2, 2); c.fillStyle = "#0e0b1e";
    }
    // beacon tower with glow
    c.fillStyle = "#2a2448"; c.fillRect(154, 30, 10, 56);
    const g = c.createRadialGradient(159, 28, 2, 159, 28, 40);
    g.addColorStop(0, "rgba(255,210,122,0.8)"); g.addColorStop(1, "rgba(255,210,122,0)");
    c.fillStyle = g; c.fillRect(119, 0, 80, 70);
    c.fillStyle = "#ffd27a"; c.fillRect(156, 24, 6, 6);
    c.fillStyle = "#ffeebb"; c.fillRect(157, 25, 4, 3);
  }

  private startGame(freshStart: boolean): void {
    const now = Date.now();
    if (freshStart) {
      resetSave(this.storage);
      this.state = loadGame(this.storage, now, (Math.random() * 2 ** 31) | 0).state;
    } else {
      const res = loadGame(this.storage, now, (Math.random() * 2 ** 31) | 0);
      this.state = res.state;
      if (res.kind === "fresh" && res.reason === "corrupt") {
        toast("Your save was damaged and has been backed up — starting fresh.", "red", 8000);
      } else if (res.kind === "loaded") {
        const report = simulateOffline(this.state, now);
        if (report) {
          addStat(this.state, "offlineTime", report.elapsed);
          showOfflineSummary(this.state, report, () => {
            audio.play("offlineCollect");
            this.state.pendingOffline = null;
            this.tutorial.flag("offlineCollected");
            this.save();
          });
        }
      }
    }
    document.getElementById("screen-title")!.classList.add("hidden");
    document.getElementById("screen-game")!.classList.add("active");

    this.village = new VillageRenderer(document.getElementById("village") as HTMLCanvasElement);
    this.village.onFacilityClick = (fac) => {
      const got = collectBuffer(this.state, fac);
      if (got > 0) {
        audio.play("collect");
        this.tutorial.flag("collected");
        toast(`+${formatNumber(Math.floor(got))} ${FACILITIES[fac].produces ? FACILITIES[fac].produces!.resource : ""} collected`, "teal", 1500);
      }
      this.tab = "build";
      this.refresh();
      document.getElementById(`fac-${fac}`)?.scrollIntoView({ block: "center" });
    };
    this.setupQuickActions();
    this.tutorial = new Tutorial(() => this.state, {
      switchTab: (t) => { this.tab = t as TabId; this.refresh(); },
      simulateRest: () => this.tutorialRest(),
      save: () => this.save(),
    });
    if (this.state.tutorial.active && !this.state.tutorial.done && !this.state.tutorial.skipped) {
      // (re)start from saved step
      this.tutorial.update();
    }
    setupDebug({
      state: this.state,
      timewarp: this.timewarp,
      setTimewarp: (x) => { this.timewarp = x; },
      simulateHours: (h) => this.debugOffline(h),
      grant: () => this.debugGrant(),
      unlockNext: () => this.debugUnlockNext(),
      triggerMission: () => this.offerMission(true),
      triggerEncounter: () => { this.state.rival.nextIn = 0; },
      previewPrestigeNow: () => toast(`Prestige now would grant ${dawnshardPreview(this.state)} ✦`, "amber"),
      resetAll: () => { resetSave(this.storage); location.reload(); },
      refresh: () => this.refresh(),
    });
    this.started = true;
    this.lastFrame = performance.now();
    this.refresh();
    requestAnimationFrame((t) => this.frame(t));
  }

  private setupQuickActions(): void {
    const qa = document.getElementById("quick-actions")!;
    qa.replaceChildren();
    const collect = btn("⛏ Collect all", () => {
      const got = collectAll(this.state);
      const total = Object.values(got).reduce((a, b) => a + (b ?? 0), 0);
      if (total >= 1) {
        audio.play("collect");
        this.tutorial.flag("collected");
        toast(Object.entries(got).map(([r, v]) => `+${formatNumber(Math.floor(v ?? 0))} ${r}`).join(" · "), "teal", 1800);
      }
      this.refresh();
    }, "primary");
    collect.id = "btn-collect-all";
    qa.append(collect);
  }

  // ---------------------------------------------------------------- loop
  private frame(t: number): void {
    const dtReal = Math.min(0.25, (t - this.lastFrame) / 1000);
    this.lastFrame = t;

    if (this.mission) {
      this.mission.update(dtReal);
      this.mission.render();
      if (this.mission.isOver()) this.finishMission();
    } else {
      this.acc += dtReal * this.timewarp;
      let guard = 0;
      while (this.acc >= TICK_SECONDS && guard < 4000) {
        this.acc -= TICK_SECONDS; guard += 1;
        const ev = simTick(this.state, TICK_SECONDS, { offline: false, efficiency: 1 });
        this.handleTickEvents(ev);
      }
      addStat(this.state, "activeTime", dtReal);
      this.village.render(this.state, dtReal);
    }

    // periodic UI refresh + autosave
    this.uiAcc += dtReal;
    if (this.uiAcc >= 0.5) {
      this.uiAcc = 0;
      this.refresh();
      const fresh = checkMilestones(this.state);
      for (const name of fresh) { toast(`✦ Milestone: ${name}`, "amber"); audio.play("milestone"); }
    }
    this.saveAcc += dtReal;
    if (this.saveAcc >= AUTOSAVE_SECONDS && this.state.settings.autosave) {
      this.saveAcc = 0;
      this.save();
    }
    this.tutorial.update();
    requestAnimationFrame((tt) => this.frame(tt));
  }

  private handleTickEvents(ev: ReturnType<typeof simTick>): void {
    for (const r of ev.expeditionResults) {
      audio.play("expDone");
      const gains = Object.entries(r.rewards).map(([res, v]) => `+${formatNumber(v ?? 0)} ${res}`).join(" ");
      toast(`Expedition ${r.tier.toUpperCase()} — ${gains || "no haul"}`, r.tier === "poor" ? "red" : "teal");
      this.tabNotify.add("expeditions");
    }
    for (const round of ev.rivalRounds) this.afterRivalRound(round, true);
    if (ev.encounterReady) {
      audio.play("alert");
      toast(`⚔ ${RIVAL_NAMES[this.state.rival.personality]} crosses your route — choose a stance (Rival panel)`, "magenta", 7000);
      this.tabNotify.add("rival");
      this.refresh();
    }
    if (ev.missionReady) this.offerMission(false);
    if (ev.missionExpired) this.expireMission();
    for (const name of ev.recovered) toast(`${name} is back on their feet.`, "teal", 2500);
  }

  refresh(): void {
    if (!this.started) return;
    renderTopbar(this.state, () => this.setSetting("mute", !this.state.settings.mute), false);
    renderAlerts(this.state);
    renderMilestone(this.state);
    renderBuffs(this.state);
    this.renderTabs();
    renderPanel(this, this.tab, document.getElementById("panel")!);
    refreshDebugPanel();
  }

  private renderTabs(): void {
    const tabs = document.getElementById("tabs")!;
    tabs.replaceChildren();
    for (const def of TAB_DEFS) {
      if (!def.visible(this.state)) continue;
      const b = btn(def.label, () => { this.tab = def.id; this.tabNotify.delete(def.id); audio.play("click"); this.refresh(); });
      b.id = `tab-${def.id}`;
      b.classList.toggle("active", this.tab === def.id);
      b.classList.toggle("notify", this.tabNotify.has(def.id) && this.tab !== def.id);
      b.append(el("span", { class: "dot" }));
      tabs.append(b);
    }
  }

  // ---------------------------------------------------------------- input
  private onKey(e: KeyboardEvent): void {
    if (!this.started) return;
    if (this.mission) {
      if (e.code === "Escape") { this.mission.abort(); }
      else if (e.code === "KeyM") this.setSetting("mute", !this.state.settings.mute);
      else this.mission.keyDown(e.code);
      e.preventDefault();
      return;
    }
    const typing = (e.target as HTMLElement)?.tagName === "TEXTAREA" || (e.target as HTMLElement)?.tagName === "INPUT";
    if (typing) return;
    if (e.code === "Escape") { if (modalOpen()) closeModal(); return; }
    if (e.code === "KeyM") { this.setSetting("mute", !this.state.settings.mute); return; }
    if (e.key === "?") { this.showShortcuts(); return; }
    if (this.state.missionOffer) {
      if (e.code === "KeyY") { this.launchMission(); return; }
      if (e.code === "KeyN") { this.expireMission(); return; }
    }
    const idx = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Digit0"].indexOf(e.code);
    if (idx >= 0) {
      const visible = TAB_DEFS.filter((d) => d.visible(this.state));
      if (visible[idx]) { this.tab = visible[idx].id; this.refresh(); }
    }
  }
  private keyUpHandler = (e: KeyboardEvent) => { this.mission?.keyUp(e.code); };

  private onVisibility(): void {
    if (!this.started) return;
    if (document.hidden) {
      this.save();
    } else {
      const report = simulateOffline(this.state, Date.now());
      if (report) {
        addStat(this.state, "offlineTime", report.elapsed);
        showOfflineSummary(this.state, report, () => {
          audio.play("offlineCollect");
          this.state.pendingOffline = null;
          this.save();
        });
        this.refresh();
      }
    }
  }

  save(): void {
    if (!this.started) return;
    if (saveGame(this.storage, this.state, Date.now())) flashSaveIndicator();
  }

  // ---------------------------------------------------------------- missions
  private offerMission(force: boolean): void {
    if (this.state.missionOffer || this.mission) return;
    if (!force && !this.state.settings.missionNotifications) return;
    const types = missionPool(this.state);
    const type = types[Math.floor(Math.random() * types.length)];
    this.state.missionOffer = { type, expiresIn: MISSION_EXPIRY };
    audio.play("missionStart");
    const banner = document.getElementById("offer-banner")!;
    banner.replaceChildren();
    const names: Record<MissionType, string> = {
      ritual: "Beacon Ritual", rush: "Moonstone Rush", ambush: "Caravan Ambush",
      rescue: "Dungeon Rescue", hunt: "Monster Hunt", defense: "Emergency Defense",
    };
    banner.append(el("span", { class: "t" }, `⚡ ${names[type]}!`));
    banner.append(el("span", { class: "dim small" }, "optional — the guild handles it if you pass"));
    const go = btn("Take it on (Y)", () => this.launchMission(), "primary");
    go.id = "btn-mission-accept";
    banner.append(go);
    banner.append(btn("Let them handle it (N)", () => this.expireMission()));
    banner.classList.add("open");
    addStat(this.state, "missionsOffered");
  }

  private launchMission(): void {
    const offer = this.state.missionOffer;
    if (!offer) return;
    this.state.missionOffer = null;
    document.getElementById("offer-banner")!.classList.remove("open");
    const overlay = document.getElementById("mission-overlay")!;
    overlay.classList.add("open");
    const canvas = document.getElementById("mission-canvas") as HTMLCanvasElement;
    this.mission = new MissionGame(canvas, offer.type, { reduced: this.state.settings.reducedIntensity });
    window.addEventListener("keyup", this.keyUpHandler);
    audio.play("missionStart");
  }

  private finishMission(): void {
    const m = this.mission!;
    this.mission = null;
    window.removeEventListener("keyup", this.keyUpHandler);
    document.getElementById("mission-overlay")!.classList.remove("open");
    const outcome = m.buildResult(this.state);
    if (outcome.buff) {
      this.state.buffs.push({
        id: `buff-${Date.now()}`, label: outcome.buff.label, target: outcome.buff.target,
        mult: outcome.buff.mult, remaining: outcome.buff.duration,
      });
    }
    const gains = Object.entries(outcome.rewards).filter(([, v]) => (v ?? 0) >= 1)
      .map(([res, v]) => `+${formatNumber(Math.floor(v ?? 0))} ${res}`).join(" · ");
    toast(`${outcome.aborted ? "Mission auto-resolved" : "Mission complete"}: ${gains || "—"} ${outcome.perfects ? `· ${outcome.perfects} PERFECT` : ""}`, outcome.aborted ? "magenta" : "teal", 5000);
    if (!outcome.aborted) audio.play("fanfare");
    this.save();
    this.refresh();
  }

  private expireMission(): void {
    const offer = this.state.missionOffer;
    if (!offer) return;
    this.state.missionOffer = null;
    document.getElementById("offer-banner")!.classList.remove("open");
    const outcome = applyBaseline(this.state, offer.type);
    const gains = Object.entries(outcome.rewards).filter(([, v]) => (v ?? 0) >= 1)
      .map(([res, v]) => `+${formatNumber(Math.floor(v ?? 0))} ${res}`).join(" · ");
    toast(`The guild resolved it without you ${gains ? `(${gains})` : ""}.`, "magenta", 3500);
  }

  // ---------------------------------------------------------------- rival
  chooseStance(stance: Stance): void {
    const r = this.state.rival;
    if (!r.pending) return;
    const rivalStance = chooseRivalStance(this.state);
    const round = applyEncounter(this.state, stance, rivalStance, false);
    r.pending = false;
    r.nextIn = 240;
    audio.play("rivalReveal");
    showRivalReveal(round, RIVAL_NAMES[r.personality], () => this.refresh());
    this.save();
  }

  private afterRivalRound(round: RivalRound, quiet: boolean): void {
    this.tabNotify.add("rival");
    if (quiet) {
      const col = round.result === "win" ? "teal" : round.result === "lose" ? "red" : "magenta";
      toast(`Policy resolved: you ${round.player.toUpperCase()}, they ${round.rival.toUpperCase()} — ${round.result.toUpperCase()}`, col, 4500);
    }
  }

  intelAction(kind: "history" | "prediction" | "shift" | "manifest"): void {
    const r = this.state.rival;
    const cost = INTEL_PRICE[kind];
    if (r.intel < cost) return;
    r.intel -= cost;
    audio.play("craft");
    if (kind === "history") {
      const sym: Record<Stance, string> = { trade: "T", guard: "G", raid: "R" };
      const lines = r.rounds.map((x, i) => `${String(i + 1).padStart(2)}: you ${sym[x.player]} · them ${sym[x.rival]} → ${x.result}`).join("\n");
      this.panelMemory.intelOutput = lines || "No rounds recorded yet.";
    } else if (kind === "prediction") {
      const p = predictStance(this.state);
      this.panelMemory.intelOutput = `Scouts believe the next move is ${p.stance.toUpperCase()} (confidence: ${p.conf}). Scouts are sometimes wrong.`;
    } else if (kind === "shift") {
      this.panelMemory.intelOutput = detectShift(this.state);
    } else {
      deployFakeManifest(this.state);
      this.panelMemory.intelOutput = "A forged manifest now circulates — phantom trade caravans on every road. Guards ready.";
    }
    addStat(this.state, "intelSpent", cost);
    this.refresh();
  }

  setOfflinePolicy(p: OfflinePolicyId): void {
    this.state.rival.offlinePolicy = p;
    audio.play("click");
    this.save();
    this.refresh();
  }
  setCustomWeight(stance: Stance, value: number): void {
    this.state.rival.customWeights[stance] = value;
    this.refresh();
  }

  // ---------------------------------------------------------------- actions
  buyUpgrade(fac: FacilityId): void {
    const cost = upgradeCost(this.state, fac);
    if (!canAfford(this.state, cost)) return;
    const lvl = this.state.facilities[fac].level;
    if (lvl >= FACILITIES[fac].maxLevel) return;
    payCost(this.state, cost);
    this.state.facilities[fac].level += 1;
    addStat(this.state, "upgradesBought");
    if (lvl === 0) addStat(this.state, "facilitiesBuilt");
    audio.play(lvl === 0 ? "build" : "upgrade");
    toast(`${FACILITIES[fac].name} ${lvl === 0 ? "built" : `→ Lv ${lvl + 1}`}`, "amber", 2000);
    this.save();
    this.refresh();
  }

  collectFacility(fac: FacilityId): void {
    const got = collectBuffer(this.state, fac);
    if (got >= 1) {
      audio.play("collect");
      this.tutorial.flag("collected");
    }
    this.refresh();
  }

  repairCaravan(): void {
    if (!canAfford(this.state, REPAIR_COST)) return;
    payCost(this.state, REPAIR_COST);
    this.state.rival.caravanDamaged = false;
    audio.play("build");
    toast("Caravan Post repaired.", "teal");
    this.refresh();
  }

  recruit(kind: "worker" | "hero"): void {
    const s = this.state;
    const cost = recruitCost(s, kind);
    if (s.resources.coin < cost || s.members.length >= rosterCap(s)) return;
    if (kind === "worker" && s.members.filter((m) => m.kind === "worker").length >= workerCap(s)) return;
    s.resources.coin -= cost;
    const m = createMember(s, kind);
    s.members.push(m);
    addStat(s, "recruits");
    audio.play("recruit");
    toast(`${m.name} joins the guild (${kind}, ${m.trait}).`, "teal");
    this.save();
    this.refresh();
  }

  assign(memberId: number, fac: FacilityId | null): void {
    const m = this.state.members.find((x) => x.id === memberId);
    if (!m || m.kind !== "worker") return;
    m.assignedTo = fac;
    m.status = fac ? "working" : "idle";
    audio.play("click");
    this.save();
    this.refresh();
  }

  startExpedition(region: RegionId, heroIds: number[], policy: ExpeditionPolicyId, gear: boolean, potions: boolean, repeat: boolean): void {
    const result = startExpedition(
      this.state, region, heroIds, policy,
      gear ? heroIds.length : 0, potions ? heroIds.length : 0, repeat,
    );
    if ("error" in result) { toast(result.error, "red"); return; }
    audio.play("expStart");
    toast(`${heroIds.length} hero${heroIds.length > 1 ? "es" : ""} set out for ${REGIONS[region].name}.`, "teal");
    this.panelMemory.expParty = [];
    this.save();
    this.refresh();
  }

  toggleRepeat(runId: number): void {
    const run = this.state.expeditions.find((r) => r.id === runId);
    if (run) run.autoRepeat = !run.autoRepeat;
    this.refresh();
  }

  unlockRegion(region: RegionId): void {
    if (!canUnlockRegion(this.state, region)) return;
    payCost(this.state, REGIONS[region].unlockCost);
    this.state.regions[region].unlocked = true;
    addStat(this.state, "regionsUnlocked");
    audio.play("region");
    toast(`🏮 ${REGIONS[region].name} is open!`, "amber", 6000);
    if (region === "moonfen") {
      toast("A rival guild contests these ruins — the RIVAL panel is now open.", "magenta", 8000);
      this.tabNotify.add("rival");
    }
    if (region === "whisperwood") {
      toast("Strange calls for help echo here — optional ACTIVE MISSIONS may appear.", "magenta", 8000);
    }
    if (region === "ashenspire") {
      toast("The dead beacon waits. The BEACON panel shows the path to prestige.", "amber", 8000);
    }
    this.save();
    this.refresh();
  }

  buyResearch(id: string): void {
    const def = RESEARCH.find((r) => r.id === id);
    if (!def || this.state.research[id] || !canAfford(this.state, def.cost)) return;
    payCost(this.state, def.cost);
    this.state.research[id] = true;
    addStat(this.state, "researchBought");
    audio.play("craft");
    toast(`Research complete: ${def.name}`, "amber");
    this.save();
    this.refresh();
  }

  hireManager(id: string): void {
    const def = MANAGERS.find((m) => m.id === id);
    if (!def || this.state.managers[id] || this.state.resources.coin < def.cost) return;
    this.state.resources.coin -= def.cost;
    this.state.managers[id] = true;
    if (this.state.managerSlots.length < managerSlotCap(this.state)) this.state.managerSlots.push(id);
    audio.play("recruit");
    toast(`${def.name} hired${this.state.managerSlots.includes(id) ? " and slotted" : ""}.`, "teal");
    this.save();
    this.refresh();
  }

  toggleManagerSlot(id: string): void {
    const slots = this.state.managerSlots;
    const i = slots.indexOf(id);
    if (i >= 0) slots.splice(i, 1);
    else if (slots.length < managerSlotCap(this.state) && this.state.managers[id]) slots.push(id);
    audio.play("click");
    this.save();
    this.refresh();
  }

  craftFlame(): void {
    const s = this.state;
    if (!canAfford(s, { moonstone: 6, relics: 1 })) return;
    payCost(s, { moonstone: 6, relics: 1 });
    addResource(s, "beaconflame", 1);
    audio.play("beacon");
    toast("🔥 A Beacon Flame kindles in the shrine.", "amber");
    this.refresh();
  }

  feedBeaconAll(): void {
    const added = feedBeacon(this.state, Math.floor(this.state.resources.beaconflame));
    if (added > 0) {
      audio.play("beacon");
      if (this.state.prestige.beaconProgress >= 100) {
        audio.play("fanfare");
        toast("☀ THE ANCIENT BEACON BURNS — prestige is within reach.", "amber", 9000);
      } else {
        toast(`Beacon restoration ${Math.floor(this.state.prestige.beaconProgress)}%`, "amber");
      }
      this.save();
      this.refresh();
    }
  }

  openPrestigeConfirm(): void {
    showPrestigeConfirm(dawnshardPreview(this.state), () => this.doPrestige());
  }

  private doPrestige(): void {
    audio.play("prestige");
    this.state = performPrestige(this.state, Date.now());
    this.tab = "prestige";
    this.panelMemory = {};
    this.save();
    toast("☀ Dawn breaks. The guild begins again — stronger.", "amber", 9000);
    this.refresh();
  }

  buyPrestigeUpgrade(id: string): void {
    if (buyPrestigeUpgrade(this.state, id)) {
      audio.play("upgrade");
      this.save();
      this.refresh();
    }
  }

  setSetting(key: string, value: boolean | number): void {
    const st = this.state.settings as unknown as Record<string, boolean | number>;
    st[key] = value;
    audio.applySettings(this.state.settings);
    audio.play("click");
    this.save();
    this.refresh();
  }

  exportSaveText(): string {
    this.save();
    return exportSave(this.state);
  }

  importSaveText(text: string): void {
    const r = importSave(text, Date.now());
    if (!r.ok) { toast(r.error, "red", 6000); return; }
    showConfirm("Import save?", "This replaces your current progress with the imported save.", "Import", () => {
      this.state = r.state;
      this.save();
      toast("Save imported.", "teal");
      this.refresh();
    });
  }

  resetSaveConfirm(): void {
    showConfirm("Reset everything?", "This permanently deletes your save — resources, prestige, statistics, all of it.", "Delete and restart", () => {
      resetSave(this.storage);
      location.reload();
    });
  }

  replayTutorial(): void {
    this.tutorial.start();
    this.tab = "build";
    this.refresh();
  }

  private showShortcuts(): void {
    showModal((close) => {
      const m = el("div", { class: "modal" });
      m.append(el("h2", undefined, "KEYBOARD SHORTCUTS"));
      const rows: [string, string][] = [
        ["1–9", "switch side panels"],
        ["M", "mute / unmute"],
        ["Esc", "close dialogs · leave a mission safely"],
        ["Y / N", "accept or decline a mission offer"],
        ["?", "this overlay"],
        ["WASD + mouse", "missions: move and aim"],
        ["Click / Space", "missions: act"],
        ["Shift", "missions: dash (brief invulnerability)"],
        ["E", "missions: interact (extract / free)"],
        ["Ctrl+Shift+D", "debug panel (dev)"],
      ];
      const t = el("table", { class: "stats" });
      for (const [k, v] of rows) t.append(el("tr", undefined, el("td", undefined, k), el("td", undefined, v)));
      m.append(t);
      m.append(el("div", { class: "actions" }, btn("Close", close, "primary")));
      return m;
    });
  }

  toast(text: string, color?: string): void {
    toast(text, (color as "teal" | "amber" | "red" | "magenta") ?? "teal");
  }
  sfx(name: string): void { audio.play(name as Parameters<typeof audio.play>[0]); }

  // ---------------------------------------------------------------- tutorial offline demo + debug
  private tutorialRest(): void {
    const report = simulateAbsence(this.state, 0.5, Date.now());
    if (report) {
      addStat(this.state, "offlineTime", report.elapsed);
      showOfflineSummary(this.state, report, () => {
        audio.play("offlineCollect");
        this.state.pendingOffline = null;
        this.tutorial.flag("offlineCollected");
        this.save();
      });
    } else {
      this.tutorial.flag("offlineCollected"); // safety: never block the tutorial
    }
    this.refresh();
  }

  private debugOffline(hours: number): void {
    const report = simulateAbsence(this.state, hours, Date.now());
    if (report) {
      addStat(this.state, "offlineTime", report.elapsed);
      showOfflineSummary(this.state, report, () => { this.state.pendingOffline = null; this.save(); });
    }
    this.refresh();
  }

  private debugGrant(): void {
    const s = this.state;
    for (const res of ["coin", "timber", "provisions", "ore", "herbs", "irongear", "potions", "moonstone", "relics", "beaconflame"] as const) {
      addResource(s, res, res === "coin" ? 5000 : 500);
    }
    s.rival.intel = Math.min(s.rival.intel + 10, 99);
    toast("Debug: resources granted.", "red");
  }

  private debugUnlockNext(): void {
    for (const rid of ["ironroot", "whisperwood", "moonfen", "ashenspire", "gloamwild"] as const) {
      if (!this.state.regions[rid].unlocked) {
        this.state.regions[rid].unlocked = true;
        toast(`Debug: ${REGIONS[rid].name} unlocked.`, "red");
        if (rid === "gloamwild") this.state.prestige.resets = Math.max(1, this.state.prestige.resets);
        return;
      }
    }
  }
}
