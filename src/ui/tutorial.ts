// Tutorial: small highlighted steps with advance conditions. Skippable,
// replayable, non-blocking — the sim never pauses for it.

import type { GameState } from "../core/types";
import { btn, el } from "./dom";

export interface TutStep {
  id: string;
  text: string;
  anchor?: string;          // CSS selector to highlight
  tab?: string;             // switch side panel to this tab when shown
  next?: boolean;           // show a Next button (vs auto-advance condition)
  grant?: { coin?: number };// small one-time helps
  done: (s: GameState, flags: Record<string, boolean>) => boolean;
}

export const TUT_STEPS: TutStep[] = [
  { id: "welcome", next: true, text: "Welcome to Mosslight. The Gloam took the frontier — but this guild hall still stands, and it answers to you now.", done: () => false },
  { id: "watch", anchor: "#fac-lumbercamp", tab: "build", text: "Your Lumber Camp is already felling timber ON ITS OWN. Watch its stores fill — the guild works whether you click or not.", done: (s) => (s.buffers.lumbercamp ?? 0) >= 5 },
  { id: "collect", anchor: "#fac-lumbercamp", tab: "build", text: "Collect the Timber. Click COLLECT on the Lumber Camp (or click the building in the village).", done: (_s, f) => !!f.collected },
  { id: "upgrade", anchor: "#fac-lumbercamp", tab: "build", text: "Spend it. Upgrade the Lumber Camp to Level 2 — upgrades are the heartbeat of the guild.", done: (s) => s.facilities.lumbercamp.level >= 2 || (s.stats.upgradesBought ?? 0) >= 1 },
  { id: "warehouse", anchor: "#fac-warehouse", tab: "build", text: "Storage fills fast. Upgrade the WAREHOUSE to raise every cap — full storage wastes production.", done: (s) => s.facilities.warehouse.level >= 2 },
  { id: "recruit", anchor: "#recruit-worker", tab: "roster", grant: { coin: 40 }, text: "Hands make light work. Recruit your first WORKER (we found some coin in the cellar for you).", done: (s) => s.members.length >= 1 },
  { id: "assign", tab: "roster", text: "Assign the worker to the Lumber Camp with the dropdown — assigned workers multiply a facility's output.", done: (s) => s.members.some((m) => m.assignedTo === "lumbercamp") },
  { id: "kitchen", anchor: "#fac-kitchen", tab: "build", text: "Heroes march on their stomachs. BUILD THE KITCHEN — it turns Timber into Provisions.", done: (s) => s.facilities.kitchen.level >= 1 },
  { id: "provisions", anchor: "#chip-provisions", text: "The Kitchen is cooking. Wait for 10 Provisions (collect more Timber if it runs dry).", done: (s) => s.resources.provisions >= 10 },
  { id: "hero", anchor: "#recruit-worker", tab: "roster", grant: { coin: 70 }, text: "Now a HERO — someone to walk the dusk roads. Recruit one in the Roster panel.", done: (s) => s.members.some((m) => m.kind === "hero") },
  { id: "expedition", anchor: "#btn-start-expedition", tab: "expeditions", text: "Send your first EXPEDITION to the Mosslight outskirts. It runs by itself and reports back.", done: (s) => (s.stats.expeditionsStarted ?? 0) >= 1 },
  { id: "idleexplain", next: true, text: "Here is the secret: ALL of this keeps running when you close the game — gathering, cooking, expeditions, everything.", done: () => false },
  { id: "offlinedemo", next: true, text: "Let's prove it. Rest until dusk — we'll simulate half an hour passing in a blink.", done: () => false },
  { id: "offlinesummary", text: "This is the OFFLINE SUMMARY you'll see whenever you return. Collect your rewards.", done: (_s, f) => !!f.offlineCollected },
  { id: "milestone", anchor: "#milestone-bar", next: true, text: "Your next goal lives here: the road to IRONROOT HILLS. Grow the Guild Hall and stockpile Timber to open it.", done: () => false },
  { id: "alerts", anchor: "#alerts", next: true, text: "Bottleneck alerts appear here — full stores, starving crafters, idle hands. Solve them and the guild thrives. Good luck, guildmaster.", done: () => false },
];

export class Tutorial {
  flags: Record<string, boolean> = {};
  private box: HTMLElement | null = null;
  private lastAnchor: Element | null = null;

  constructor(
    private getState: () => GameState,
    private actions: { switchTab: (t: string) => void; simulateRest: () => void; save: () => void },
  ) {}

  get active(): boolean {
    const s = this.getState();
    return s.tutorial.active && !s.tutorial.done && !s.tutorial.skipped;
  }

  start(): void {
    const s = this.getState();
    s.tutorial.active = true; s.tutorial.step = 0; s.tutorial.done = false; s.tutorial.skipped = false;
    this.flags = {};
    this.show();
  }

  /** Called every UI frame; advances on met conditions. */
  update(): void {
    if (!this.active) { this.teardown(); return; }
    const s = this.getState();
    const step = TUT_STEPS[s.tutorial.step];
    if (!step) { this.finish(); return; }
    if (step.done(s, this.flags)) this.advance();
    else if (!this.box) this.show();
    this.position();
  }

  flag(name: string): void { this.flags[name] = true; }

  advance(): void {
    const s = this.getState();
    s.tutorial.step += 1;
    if (s.tutorial.step >= TUT_STEPS.length) { this.finish(); return; }
    this.show();
  }

  skip(): void {
    const s = this.getState();
    s.tutorial.skipped = true; s.tutorial.active = false;
    this.teardown(); this.actions.save();
  }

  private finish(): void {
    const s = this.getState();
    s.tutorial.done = true; s.tutorial.active = false;
    this.teardown(); this.actions.save();
  }

  private show(): void {
    this.teardown();
    const s = this.getState();
    const step = TUT_STEPS[s.tutorial.step];
    if (!step) return;
    if (step.grant?.coin && !this.flags[`granted-${step.id}`]) {
      this.flags[`granted-${step.id}`] = true;
      s.resources.coin += step.grant.coin;
      s.lifetime.coin += step.grant.coin;
    }
    if (step.tab) this.actions.switchTab(step.tab);
    const box = el("div", { id: "tutorial-box" });
    box.append(el("div", { class: "step" }, `TUTORIAL ${s.tutorial.step + 1}/${TUT_STEPS.length}`));
    box.append(el("div", { class: "body" }, step.text));
    const actions = el("div", { class: "actions" });
    const skipB = btn("Skip tutorial", () => this.skip());
    skipB.id = "tut-skip";
    actions.append(skipB);
    if (step.id === "offlinedemo") {
      const rest = btn("🌙 Rest until dusk", () => { this.advance(); this.actions.simulateRest(); }, "primary");
      rest.id = "tut-rest";
      actions.append(rest);
    } else if (step.next) {
      const n = btn("Next ▸", () => this.advance(), "primary");
      n.id = "tut-next";
      actions.append(n);
    } else {
      actions.append(el("span", { class: "dim small", style: "align-self:center" }, "do it to continue ▸"));
    }
    box.append(actions);
    document.body.append(box);
    this.box = box;
    this.position();
  }

  private position(): void {
    if (!this.box) return;
    const s = this.getState();
    const step = TUT_STEPS[s.tutorial.step];
    if (this.lastAnchor) { this.lastAnchor.classList.remove("tut-highlight"); this.lastAnchor = null; }
    const anchor = step?.anchor ? document.querySelector(step.anchor) : null;
    if (anchor) {
      anchor.classList.add("tut-highlight");
      this.lastAnchor = anchor;
      const r = anchor.getBoundingClientRect();
      const bw = 330, bh = this.box.offsetHeight || 140;
      let x = r.left - bw - 16;
      if (x < 8) x = Math.min(window.innerWidth - bw - 8, r.right + 16);
      let y = Math.max(8, Math.min(window.innerHeight - bh - 8, r.top));
      this.box.style.left = `${x}px`; this.box.style.top = `${y}px`;
    } else {
      this.box.style.left = `${(window.innerWidth - 330) / 2}px`;
      this.box.style.top = "120px";
    }
  }

  teardown(): void {
    if (this.lastAnchor) { this.lastAnchor.classList.remove("tut-highlight"); this.lastAnchor = null; }
    this.box?.remove(); this.box = null;
  }
}
