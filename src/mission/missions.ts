// Optional active missions: a small top-down engine on its own 320×180 canvas.
// Three types: Beacon Ritual (timing rings), Moonstone Rush (extract + dodge),
// Caravan Ambush (escort + shoot). Exiting/ignoring always resolves safely.

import {
  AMBUSH_CARAVAN_BUFF, AMBUSH_CARAVAN_DURATION, AMBUSH_COIN, DEFENSE_HUT_HP,
  HUNT_RELICS, MISSION_BASELINES, MISSION_BASELINE_FRAC, RESCUE_TIME,
  RITUAL_BUFF_BASE, RITUAL_BUFF_DURATION, RITUAL_BUFF_PER_PERFECT,
  RUSH_NODE_MOONSTONE,
} from "../core/balance";
import type { GameState, MissionType, ResourceId } from "../core/types";
import { addResource, addStat } from "../core/state";
import { audio } from "../audio/audio";

export interface MissionOutcome {
  type: MissionType;
  aborted: boolean;            // true → baseline applied
  rewards: Partial<Record<ResourceId, number>>;
  buff: { target: "global" | "caravan"; mult: number; duration: number; label: string } | null;
  summary: string;
  perfects: number; goods: number; misses: number;
}

/** Neutral baseline for ignored/expired/aborted missions. Never a penalty. */
export function applyBaseline(s: GameState, type: MissionType): MissionOutcome {
  const rewards: Partial<Record<ResourceId, number>> = {};
  const base = MISSION_BASELINES[type];
  if (base.coin) rewards.coin = addResource(s, "coin", base.coin);
  if (base.moonstone && s.regions.moonfen.unlocked) rewards.moonstone = addResource(s, "moonstone", base.moonstone);
  if (base.relics && s.regions.moonfen.unlocked) rewards.relics = addResource(s, "relics", base.relics);
  addStat(s, "missionsAutoResolved");
  return {
    type, aborted: true, rewards, buff: null, perfects: 0, goods: 0, misses: 0,
    summary: `${base.note} (${Math.round(MISSION_BASELINE_FRAC * 100)}% of an active result)`,
  };
}

// ---------------------------------------------------------------------------

const W = 320, H = 180;

interface Ring { x: number; y: number; r: number; speed: number; active: boolean; done: boolean }
interface Wisp { x: number; y: number; phase: number; speed: number; amp: number }
interface Raider { x: number; y: number; hp: number; speed: number }
interface Bolt { x: number; y: number; vx: number; vy: number; life: number }
interface Node { x: number; y: number; mined: boolean }

export interface MissionConfig { reduced: boolean }

export class MissionGame {
  private ctx: CanvasRenderingContext2D;
  readonly type: MissionType;
  private cfg: MissionConfig;
  private t = 0;
  private over = false;
  private outcome: MissionOutcome | null = null;
  // player
  private px = W / 2; private py = H / 2;
  private dashCd = 0; private dashT = 0; private stun = 0;
  private mouse = { x: W / 2, y: H / 2 };
  private keys = new Set<string>();
  private flash = { color: "", t: 0 };
  // grading
  private perfects = 0; private goods = 0; private misses = 0;
  // ritual
  private rings: Ring[] = [];
  private ringIndex = 0;
  // rush
  private nodes: Node[] = [];
  private wisps: Wisp[] = [];
  private mined = 0;
  private timeLeft = 60;
  private extracting: Ring | null = null;
  // ambush
  private cartX = -16;
  private raiders: Raider[] = [];
  private bolts: Bolt[] = [];
  private cargo = 5;
  private fireCd = 0;
  private spawnT = 0;
  // rescue
  private captive = { x: 280, y: 30, freed: false, following: false };
  private pillars: { x: number; y: number; w: number; h: number }[] = [];
  // hunt
  private beast = { x: 240, y: 90, hp: 10, maxHp: 10, lungeT: 2.5, telegraph: 0, vx: 0, vy: 0 };
  // defense
  private huts: { x: number; y: number; hp: number }[] = [];

  onFinish: ((o: MissionOutcome) => void) | null = null;

  constructor(canvas: HTMLCanvasElement, type: MissionType, cfg: MissionConfig) {
    canvas.width = W; canvas.height = H;
    this.ctx = canvas.getContext("2d")!;
    this.ctx.imageSmoothingEnabled = false;
    this.type = type; this.cfg = cfg;
    if (type === "ritual") {
      const spots = [[60, 60], [260, 60], [60, 130], [260, 130], [160, 95]];
      for (const [x, y] of spots) {
        this.rings.push({ x, y, r: 0, speed: cfg.reduced ? 16 : 24, active: false, done: false });
      }
      this.timeLeft = 45;
    } else if (type === "rush") {
      this.timeLeft = cfg.reduced ? 70 : 60;
      const spots = [[50, 40], [120, 30], [240, 45], [285, 100], [220, 150], [90, 150], [40, 100], [170, 70]];
      for (const [x, y] of spots) this.nodes.push({ x, y, mined: false });
      const nw = cfg.reduced ? 2 : 4;
      for (let i = 0; i < nw; i++) {
        this.wisps.push({ x: 60 + i * 60, y: 60 + (i % 2) * 60, phase: i * 1.7, speed: cfg.reduced ? 12 : 22, amp: 30 + i * 8 });
      }
    } else if (type === "ambush") {
      this.timeLeft = 50;
      this.px = 60; this.py = 100;
    } else if (type === "rescue") {
      this.timeLeft = cfg.reduced ? RESCUE_TIME + 20 : RESCUE_TIME;
      this.px = 20; this.py = 150;
      this.pillars = [
        { x: 60, y: 30, w: 14, h: 40 }, { x: 110, y: 90, w: 40, h: 14 },
        { x: 180, y: 40, w: 14, h: 50 }, { x: 220, y: 120, w: 50, h: 14 },
        { x: 140, y: 140, w: 14, h: 30 }, { x: 70, y: 110, w: 14, h: 30 },
      ];
      const nw = cfg.reduced ? 2 : 3;
      for (let i = 0; i < nw; i++) {
        this.wisps.push({ x: 80 + i * 70, y: 50 + (i % 2) * 70, phase: i * 2.1, speed: cfg.reduced ? 10 : 18, amp: 30 });
      }
    } else if (type === "hunt") {
      this.timeLeft = 60;
      this.px = 60; this.py = 90;
      this.beast.maxHp = this.beast.hp = cfg.reduced ? 7 : 10;
      this.beast.lungeT = cfg.reduced ? 3.2 : 2.5;
    } else {
      // defense
      this.timeLeft = cfg.reduced ? 40 : 45;
      this.px = 160; this.py = 90;
      this.huts = [
        { x: 120, y: 70, hp: DEFENSE_HUT_HP },
        { x: 190, y: 70, hp: DEFENSE_HUT_HP },
        { x: 155, y: 120, hp: DEFENSE_HUT_HP },
      ];
    }
    canvas.addEventListener("pointermove", (e) => {
      const r = canvas.getBoundingClientRect();
      this.mouse.x = ((e.clientX - r.left) / r.width) * W;
      this.mouse.y = ((e.clientY - r.top) / r.height) * H;
    });
    canvas.addEventListener("pointerdown", () => this.action());
  }

  keyDown(code: string): void {
    this.keys.add(code);
    if (code === "Space") this.action();
    if (code === "ShiftLeft" || code === "ShiftRight") this.dash();
    if (code === "KeyE") this.interact();
  }
  keyUp(code: string): void { this.keys.delete(code); }

  private dash(): void {
    if (this.dashCd > 0 || this.over) return;
    this.dashCd = 2; this.dashT = 0.22;
    audio.play("dash");
  }

  private gradeRing(ring: Ring): "perfect" | "good" | "miss" {
    const target = 9;
    const tolP = this.cfg.reduced ? 3.2 : 2;
    const tolG = this.cfg.reduced ? 8 : 5.5;
    const d = Math.abs(ring.r - target);
    if (d <= tolP) return "perfect";
    if (d <= tolG) return "good";
    return "miss";
  }

  private action(): void {
    if (this.over) return;
    if (this.type === "ritual") {
      const ring = this.rings[this.ringIndex];
      if (ring && ring.active) this.resolveRing(ring);
    } else if (this.type === "rush" || this.type === "rescue") {
      if (this.extracting) this.resolveRing(this.extracting);
      else this.interact();
    } else {
      this.fire();
    }
  }

  private resolveRing(ring: Ring): void {
    const grade = this.gradeRing(ring);
    ring.active = false; ring.done = true;
    if (grade === "perfect") { this.perfects++; audio.play("perfect"); this.flash = { color: "#ffd27a", t: 0.25 }; }
    else if (grade === "good") { this.goods++; audio.play("good"); this.flash = { color: "#59d6c4", t: 0.2 }; }
    else { this.misses++; audio.play("miss"); this.flash = { color: "#e8635a", t: 0.25 }; }
    if (this.type === "rush" && this.extracting) {
      const node = this.nodes.find((n) => !n.mined && Math.hypot(n.x - this.px, n.y - this.py) < 16);
      if (node && grade !== "miss") {
        node.mined = true;
        this.mined += grade === "perfect" ? RUSH_NODE_MOONSTONE * 2 : RUSH_NODE_MOONSTONE;
      }
      this.extracting = null;
    }
    if (this.type === "rescue" && this.extracting) {
      if (grade !== "miss") {
        this.captive.freed = true;
        this.captive.following = true;
      }
      this.extracting = null; // a miss just means try the shackles again
    }
    if (this.type === "ritual") {
      this.ringIndex++;
      if (this.ringIndex >= this.rings.length) this.finish(false);
    }
  }

  private interact(): void {
    if (this.extracting || this.over) return;
    if (this.type === "rush") {
      const node = this.nodes.find((n) => !n.mined && Math.hypot(n.x - this.px, n.y - this.py) < 14);
      if (node) {
        this.extracting = { x: node.x, y: node.y, r: 26, speed: this.cfg.reduced ? 14 : 22, active: true, done: false };
      }
    } else if (this.type === "rescue" && !this.captive.freed) {
      if (Math.hypot(this.captive.x - this.px, this.captive.y - this.py) < 14) {
        this.extracting = { x: this.captive.x, y: this.captive.y, r: 28, speed: this.cfg.reduced ? 12 : 18, active: true, done: false };
      }
    }
  }

  /** Move bolts, prune dead ones (shared by hunt/defense). */
  private stepBolts(dt: number): void {
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if (b.life <= 0 || b.x < 0 || b.x > W || b.y < 0 || b.y > H) this.bolts.splice(i, 1);
    }
  }

  private fire(): void {
    if (this.fireCd > 0 || this.over) return;
    this.fireCd = 0.4;
    const dx = this.mouse.x - this.px, dy = this.mouse.y - this.py;
    const d = Math.hypot(dx, dy) || 1;
    this.bolts.push({ x: this.px, y: this.py, vx: (dx / d) * 160, vy: (dy / d) * 160, life: 1.2 });
    audio.play("good");
  }

  update(dt: number): void {
    if (this.over) return;
    this.t += dt;
    this.flash.t = Math.max(0, this.flash.t - dt);
    this.dashCd = Math.max(0, this.dashCd - dt);
    this.dashT = Math.max(0, this.dashT - dt);
    this.fireCd = Math.max(0, this.fireCd - dt);
    this.stun = Math.max(0, this.stun - dt);

    // movement
    const speed = (this.dashT > 0 ? 150 : 62) * (this.stun > 0 ? 0 : 1);
    let mx = 0, my = 0;
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) my -= 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) my += 1;
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) mx -= 1;
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) mx += 1;
    if (mx || my) {
      const d = Math.hypot(mx, my);
      this.px = Math.max(6, Math.min(W - 6, this.px + (mx / d) * speed * dt));
      this.py = Math.max(6, Math.min(H - 6, this.py + (my / d) * speed * dt));
    }

    if (this.type === "ritual") {
      const ring = this.rings[this.ringIndex];
      if (ring) {
        if (!ring.active && !ring.done) { ring.active = true; ring.r = 30; }
        if (ring.active) {
          ring.r -= ring.speed * dt;
          if (ring.r <= 2) { // too late = miss, move on
            ring.active = false; ring.done = true; this.misses++;
            audio.play("miss"); this.flash = { color: "#e8635a", t: 0.25 };
            this.ringIndex++;
            if (this.ringIndex >= this.rings.length) this.finish(false);
          }
        }
      }
      this.timeLeft -= dt;
      if (this.timeLeft <= 0) this.finish(false);
    } else if (this.type === "rush") {
      this.timeLeft -= dt;
      for (const w of this.wisps) {
        w.x += Math.cos(this.t * 0.7 + w.phase) * w.speed * dt;
        w.y += Math.sin(this.t * 0.9 + w.phase * 1.3) * w.speed * dt * 0.8;
        w.x = Math.max(8, Math.min(W - 8, w.x));
        w.y = Math.max(8, Math.min(H - 8, w.y));
        if (this.dashT <= 0 && this.stun <= 0 && Math.hypot(w.x - this.px, w.y - this.py) < 7) {
          this.stun = 0.8; this.extracting = null;
          audio.play("hit"); this.flash = { color: "#e8635a", t: 0.3 };
        }
      }
      if (this.extracting) {
        this.extracting.r -= this.extracting.speed * dt;
        if (this.extracting.r <= 2) { this.misses++; this.extracting = null; audio.play("miss"); }
        else if (Math.hypot(this.extracting.x - this.px, this.extracting.y - this.py) > 18) {
          this.extracting = null; // walked away: extraction fizzles, no penalty
        }
      }
      if (this.timeLeft <= 0 || this.nodes.every((n) => n.mined)) this.finish(false);
    } else if (this.type === "rescue") {
      this.timeLeft -= dt;
      // pillar collision: push the player out of solid rects
      for (const p of this.pillars) {
        if (this.px > p.x - 3 && this.px < p.x + p.w + 3 && this.py > p.y - 3 && this.py < p.y + p.h + 3) {
          const dl = this.px - (p.x - 3), dr = (p.x + p.w + 3) - this.px;
          const dtp = this.py - (p.y - 3), db = (p.y + p.h + 3) - this.py;
          const m = Math.min(dl, dr, dtp, db);
          if (m === dl) this.px = p.x - 3; else if (m === dr) this.px = p.x + p.w + 3;
          else if (m === dtp) this.py = p.y - 3; else this.py = p.y + p.h + 3;
        }
      }
      for (const w of this.wisps) {
        w.x += Math.cos(this.t * 0.6 + w.phase) * w.speed * dt;
        w.y += Math.sin(this.t * 0.8 + w.phase * 1.3) * w.speed * dt;
        w.x = Math.max(8, Math.min(W - 8, w.x));
        w.y = Math.max(8, Math.min(H - 8, w.y));
        if (this.dashT <= 0 && this.stun <= 0 && Math.hypot(w.x - this.px, w.y - this.py) < 7) {
          this.stun = 0.8; this.extracting = null;
          audio.play("hit"); this.flash = { color: "#e8635a", t: 0.3 };
        }
      }
      if (this.extracting) {
        this.extracting.r -= this.extracting.speed * dt;
        if (this.extracting.r <= 2) { this.misses++; this.extracting = null; audio.play("miss"); }
        else if (Math.hypot(this.captive.x - this.px, this.captive.y - this.py) > 18) this.extracting = null;
      }
      if (this.captive.following) {
        const dx = this.px - this.captive.x, dy = this.py - this.captive.y;
        const d = Math.hypot(dx, dy);
        if (d > 9) { this.captive.x += (dx / d) * 55 * dt; this.captive.y += (dy / d) * 55 * dt; }
        if (this.px < 26 && this.py > 134) this.finish(false); // back at the entrance lantern
      }
      if (this.timeLeft <= 0) this.finish(false);
    } else if (this.type === "hunt") {
      this.timeLeft -= dt;
      const b = this.beast;
      b.lungeT -= dt;
      if (b.lungeT <= 0) {
        const dx = this.px - b.x, dy = this.py - b.y;
        const d = Math.hypot(dx, dy) || 1;
        b.vx = (dx / d) * (this.cfg.reduced ? 120 : 160);
        b.vy = (dy / d) * (this.cfg.reduced ? 120 : 160);
        b.telegraph = 0.35;
        b.lungeT = this.cfg.reduced ? 3.2 : 2.5;
        audio.play("alert");
      }
      if (b.telegraph > 0) {
        b.telegraph -= dt;
      } else if (Math.abs(b.vx) > 1 || Math.abs(b.vy) > 1) {
        b.x += b.vx * dt; b.y += b.vy * dt;
        b.vx *= Math.pow(0.02, dt); b.vy *= Math.pow(0.02, dt); // lunge decays fast
      } else {
        const dx = this.px - b.x, dy = this.py - b.y;
        const d = Math.hypot(dx, dy) || 1;
        b.x += (dx / d) * 16 * dt; b.y += (dy / d) * 16 * dt; // slow stalk
      }
      b.x = Math.max(10, Math.min(W - 10, b.x));
      b.y = Math.max(16, Math.min(H - 10, b.y));
      if (this.dashT <= 0 && this.stun <= 0 && Math.hypot(b.x - this.px, b.y - this.py) < 9) {
        this.stun = 0.7;
        this.px = Math.max(6, Math.min(W - 6, this.px + (this.px - b.x) * 2));
        this.py = Math.max(6, Math.min(H - 6, this.py + (this.py - b.y) * 2));
        audio.play("hit"); this.flash = { color: "#e8635a", t: 0.3 };
      }
      this.stepBolts(dt);
      for (let i = this.bolts.length - 1; i >= 0; i--) {
        const bolt = this.bolts[i];
        if (Math.hypot(b.x - bolt.x, b.y - bolt.y) < 9) {
          this.bolts.splice(i, 1);
          b.hp -= 1; this.goods++;
          audio.play("good"); this.flash = { color: "#59d6c4", t: 0.12 };
          if (b.hp <= 0) { audio.play("fanfare"); this.finish(false); }
        }
      }
      if (this.timeLeft <= 0) this.finish(false);
    } else if (this.type === "defense") {
      this.timeLeft -= dt;
      this.spawnT -= dt;
      const spawnEvery = this.cfg.reduced ? 3.4 : 2.3;
      if (this.spawnT <= 0 && this.timeLeft > 4) {
        this.spawnT = spawnEvery;
        const edge = Math.floor(Math.random() * 4);
        this.raiders.push({
          x: edge === 0 ? -8 : edge === 1 ? W + 8 : Math.random() * W,
          y: edge === 2 ? -8 : edge === 3 ? H + 8 : Math.random() * H,
          hp: 1, speed: (this.cfg.reduced ? 16 : 24) + Math.random() * 8,
        });
      }
      const alive = this.huts.filter((h) => h.hp > 0);
      for (let i = this.raiders.length - 1; i >= 0; i--) {
        const r = this.raiders[i];
        if (alive.length === 0) break;
        let target = alive[0];
        for (const h of alive) if (Math.hypot(h.x - r.x, h.y - r.y) < Math.hypot(target.x - r.x, target.y - r.y)) target = h;
        const dx = target.x - r.x, dy = target.y - r.y;
        const d = Math.hypot(dx, dy) || 1;
        r.x += (dx / d) * r.speed * dt;
        r.y += (dy / d) * r.speed * dt;
        if (d < 8) {
          this.raiders.splice(i, 1);
          target.hp -= 1;
          audio.play("hit"); this.flash = { color: "#e8635a", t: 0.3 };
        }
      }
      this.stepBolts(dt);
      for (let i = this.bolts.length - 1; i >= 0; i--) {
        const bolt = this.bolts[i];
        const hit = this.raiders.findIndex((r) => Math.hypot(r.x - bolt.x, r.y - bolt.y) < 7);
        if (hit >= 0) {
          this.raiders.splice(hit, 1); this.bolts.splice(i, 1);
          this.goods++; audio.play("good");
        }
      }
      if (this.timeLeft <= 0 || this.huts.every((h) => h.hp <= 0)) this.finish(false);
    } else {
      // ambush
      this.timeLeft -= dt;
      this.cartX += dt * 7;
      this.spawnT -= dt;
      const spawnEvery = this.cfg.reduced ? 3.2 : 2.1;
      if (this.spawnT <= 0 && this.timeLeft > 8) {
        this.spawnT = spawnEvery;
        const side = Math.random() < 0.5 ? 0 : 1;
        this.raiders.push({
          x: Math.random() * W, y: side ? -8 : H + 8,
          hp: 1, speed: (this.cfg.reduced ? 18 : 26) + Math.random() * 8,
        });
      }
      const cartY = 100;
      for (let i = this.raiders.length - 1; i >= 0; i--) {
        const r = this.raiders[i];
        const dx = this.cartX - r.x, dy = cartY - r.y;
        const d = Math.hypot(dx, dy) || 1;
        r.x += (dx / d) * r.speed * dt;
        r.y += (dy / d) * r.speed * dt;
        if (d < 8) { // reached the cart: steals cargo
          this.raiders.splice(i, 1);
          this.cargo = Math.max(0, this.cargo - 1);
          audio.play("hit"); this.flash = { color: "#e8635a", t: 0.3 };
        }
      }
      for (let i = this.bolts.length - 1; i >= 0; i--) {
        const b = this.bolts[i];
        b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
        if (b.life <= 0 || b.x < 0 || b.x > W || b.y < 0 || b.y > H) { this.bolts.splice(i, 1); continue; }
        const hit = this.raiders.findIndex((r) => Math.hypot(r.x - b.x, r.y - b.y) < 7);
        if (hit >= 0) {
          this.raiders.splice(hit, 1); this.bolts.splice(i, 1);
          this.goods++; audio.play("good");
        }
      }
      if (this.cartX > W + 10 || this.timeLeft <= 0) this.finish(false);
      if (this.cargo <= 0) this.finish(false);
    }
  }

  /** Esc or window close: resolve at baseline, never punish. */
  abort(): void { if (!this.over) this.finish(true); }

  private finish(aborted: boolean): void {
    if (this.over) return;
    this.over = true;
    this.outcome = {
      type: this.type, aborted, rewards: {}, buff: null,
      perfects: this.perfects, goods: this.goods, misses: this.misses,
      summary: "",
    };
    if (this.onFinish) this.onFinish(this.outcome);
  }

  /** Compute the success outcome (applied by the app to game state). */
  buildResult(s: GameState): MissionOutcome {
    const o = this.outcome!;
    if (o.aborted) return applyBaseline(s, this.type);
    if (this.type === "ritual") {
      const mult = RITUAL_BUFF_BASE + RITUAL_BUFF_PER_PERFECT * this.perfects + 0.05 * this.goods;
      const dur = RITUAL_BUFF_DURATION + 30 * this.perfects;
      o.buff = { target: "global", mult: Math.round(mult * 100) / 100, duration: dur, label: "Beacon Ritual" };
      o.rewards.coin = addResource(s, "coin", 25 + 15 * this.perfects + 8 * this.goods);
      o.summary = `The ritual holds: ×${o.buff.mult} production for ${Math.round(dur)}s.`;
    } else if (this.type === "rush") {
      const got = addResource(s, "moonstone", this.mined);
      o.rewards.moonstone = got;
      o.summary = got > 0 ? `Hauled ${got} Moonstone out of the fen.` : "The wisps kept you from the stones.";
    } else if (this.type === "ambush") {
      const coin = Math.round(AMBUSH_COIN * (this.cargo / 5)) + 6 * this.goods;
      o.rewards.coin = addResource(s, "coin", coin);
      o.rewards.timber = addResource(s, "timber", 10 + 2 * this.goods);
      if (this.cargo >= 3) {
        o.buff = { target: "caravan", mult: AMBUSH_CARAVAN_BUFF, duration: AMBUSH_CARAVAN_DURATION, label: "Caravan Escort" };
      }
      o.summary = this.cargo > 0
        ? `${this.cargo}/5 cargo survived. The caravaneers are grateful.`
        : "The cart was stripped bare, but the road is clear.";
    } else if (this.type === "rescue") {
      const home = this.captive.following && this.px < 26 && this.py > 134;
      if (home) {
        o.rewards.irongear = addResource(s, "irongear", 2);
        if (s.regions.moonfen.unlocked) o.rewards.relics = addResource(s, "relics", 1 + Math.floor(this.perfects / 2));
        else o.rewards.coin = addResource(s, "coin", 45);
        // the rescued soul tends the wounded: one resting member recovers now
        const resting = s.members.find((m) => m.status === "resting");
        if (resting) { resting.restRemaining = 0; }
        o.summary = `Brought them home through the dark.${resting ? ` ${resting.name} is back on their feet.` : ""}`;
      } else {
        o.rewards.coin = addResource(s, "coin", 15);
        o.summary = this.captive.freed
          ? "Freed, but the dark swallowed the way back. They'll wander home."
          : "The trail went cold before you reached them.";
      }
    } else if (this.type === "hunt") {
      const killed = this.beast.hp <= 0;
      if (killed) {
        o.rewards.relics = addResource(s, "relics", HUNT_RELICS + Math.floor(this.perfects / 2));
        o.rewards.ore = addResource(s, "ore", 15);
        o.rewards.herbs = addResource(s, "herbs", 12);
        // the tale hardens the heroes: every idle hero gains experience
        for (const m of s.members) if (m.kind === "hero" && m.status === "idle") m.xp += 15;
        o.summary = "The Fenmaw is slain. Its hide and the story are both worth keeping.";
      } else {
        const dmg = this.beast.maxHp - this.beast.hp;
        o.rewards.coin = addResource(s, "coin", 10 + 6 * dmg);
        o.summary = `It slipped away bleeding (${dmg}/${this.beast.maxHp} wounds dealt).`;
      }
    } else {
      // defense
      const standing = this.huts.filter((h) => h.hp > 0).length;
      o.rewards.coin = addResource(s, "coin", 20 * standing + 4 * this.goods);
      if (standing >= 2) {
        s.rival.caravanDamaged = false; // militia repairs the post while mustered
        s.rival.intel = Math.min(s.rival.intel + 2, 999);
        o.buff = { target: "caravan", mult: AMBUSH_CARAVAN_BUFF, duration: AMBUSH_CARAVAN_DURATION, label: "Militia Watch" };
      }
      // drilled stretcher-bearers: everyone resting recovers twice as fast
      for (const m of s.members) if (m.status === "resting") m.restRemaining *= 0.5;
      o.summary = standing === 3
        ? "Not a single lantern fell. The village sleeps easy."
        : standing > 0
          ? `${standing}/3 homes still stand. It could have been worse.`
          : "The homes burned, but every villager got out.";
    }
    addStat(s, "missionsCompleted");
    addStat(s, "perfectTimings", this.perfects);
    return o;
  }

  isOver(): boolean { return this.over; }

  render(): void {
    const c = this.ctx;
    const backdrops: Record<MissionType, string> = {
      ritual: "#181430", rush: "#141c2a", ambush: "#1c1826",
      rescue: "#100c1e", hunt: "#16201a", defense: "#1a1622",
    };
    c.fillStyle = backdrops[this.type];
    c.fillRect(0, 0, W, H);
    // scatter texture
    c.fillStyle = "rgba(255,255,255,0.04)";
    for (let i = 0; i < 40; i++) c.fillRect((i * 53) % W, (i * 91) % H, 1, 1);

    if (this.type === "ritual") {
      for (let i = 0; i < this.rings.length; i++) {
        const r = this.rings[i];
        c.fillStyle = r.done ? "#59d6c4" : i === this.ringIndex ? "#ffd27a" : "#3a3260";
        c.beginPath(); c.arc(r.x, r.y, 5, 0, Math.PI * 2); c.fill();
        if (r.active) {
          c.strokeStyle = "#ffd27a"; c.lineWidth = 1.5;
          c.beginPath(); c.arc(r.x, r.y, Math.max(2, r.r), 0, Math.PI * 2); c.stroke();
          c.strokeStyle = "rgba(89,214,196,0.7)";
          c.beginPath(); c.arc(r.x, r.y, 9, 0, Math.PI * 2); c.stroke();
        }
      }
      c.fillStyle = "#8a82b0"; c.font = "8px monospace";
      c.fillText("Press SPACE / click when the ring meets the teal circle", 36, 170);
    } else if (this.type === "rush") {
      // pond patches
      c.fillStyle = "#1a2638";
      c.fillRect(20, 20, 60, 30); c.fillRect(220, 120, 70, 40); c.fillRect(120, 90, 50, 26);
      for (const n of this.nodes) {
        if (n.mined) { c.fillStyle = "#2a3448"; c.fillRect(n.x - 3, n.y - 2, 6, 4); continue; }
        const pulse = 0.6 + 0.4 * Math.sin(this.t * 3 + n.x);
        c.fillStyle = `rgba(143,216,255,${pulse})`;
        c.fillRect(n.x - 3, n.y - 3, 6, 6);
        c.fillStyle = "#dff2ff"; c.fillRect(n.x - 1, n.y - 1, 2, 2);
      }
      for (const w of this.wisps) {
        c.fillStyle = "rgba(200,121,232,0.8)";
        c.beginPath(); c.arc(w.x, w.y, 4 + Math.sin(this.t * 5 + w.phase), 0, Math.PI * 2); c.fill();
      }
      if (this.extracting) {
        const r = this.extracting;
        c.strokeStyle = "#8fd8ff"; c.beginPath(); c.arc(r.x, r.y, Math.max(2, r.r), 0, Math.PI * 2); c.stroke();
        c.strokeStyle = "rgba(89,214,196,0.7)"; c.beginPath(); c.arc(r.x, r.y, 9, 0, Math.PI * 2); c.stroke();
      }
      c.fillStyle = "#8a82b0"; c.font = "8px monospace";
      c.fillText("E near a stone to extract · avoid the wisps · SHIFT to dash", 30, 170);
    } else if (this.type === "rescue") {
      // ruin pillars
      for (const p of this.pillars) {
        c.fillStyle = "#2a2438"; c.fillRect(p.x, p.y, p.w, p.h);
        c.fillStyle = "#3a3450"; c.fillRect(p.x, p.y, p.w, 2);
      }
      // entrance lantern (exit zone)
      c.fillStyle = "#ffd27a"; c.fillRect(12, 146, 4, 4);
      c.fillStyle = "rgba(255,210,122,0.25)"; c.beginPath(); c.arc(14, 148, 12, 0, Math.PI * 2); c.fill();
      // captive
      const cv = this.captive;
      const glow = 0.5 + 0.5 * Math.sin(this.t * 3);
      if (!cv.freed) {
        c.fillStyle = `rgba(255,210,122,${0.3 + 0.3 * glow})`;
        c.beginPath(); c.arc(cv.x, cv.y, 9, 0, Math.PI * 2); c.fill();
      }
      c.fillStyle = "#1a1426"; c.fillRect(cv.x - 2, cv.y + 3, 5, 1);
      c.fillStyle = cv.freed ? "#9ad89a" : "#d8b06a";
      c.fillRect(cv.x - 2, cv.y - 3, 5, 6);
      c.fillStyle = "#e8d0b0"; c.fillRect(cv.x - 1, cv.y - 5, 3, 3);
      for (const w of this.wisps) {
        c.fillStyle = "rgba(200,121,232,0.8)";
        c.beginPath(); c.arc(w.x, w.y, 4 + Math.sin(this.t * 5 + w.phase), 0, Math.PI * 2); c.fill();
      }
      if (this.extracting) {
        const r = this.extracting;
        c.strokeStyle = "#ffd27a"; c.beginPath(); c.arc(r.x, r.y, Math.max(2, r.r), 0, Math.PI * 2); c.stroke();
        c.strokeStyle = "rgba(89,214,196,0.7)"; c.beginPath(); c.arc(r.x, r.y, 9, 0, Math.PI * 2); c.stroke();
      }
      // darkness vignette with a hole around the player
      const g = c.createRadialGradient(this.px, this.py, 26, this.px, this.py, 130);
      g.addColorStop(0, "rgba(10,8,22,0)"); g.addColorStop(1, "rgba(10,8,22,0.85)");
      c.fillStyle = g; c.fillRect(0, 0, W, H);
      c.fillStyle = "#8a82b0"; c.font = "8px monospace";
      c.fillText(this.captive.following ? "lead them back to the lantern" : "find the captive · E to free them", 70, 170);
    } else if (this.type === "hunt") {
      // arena scrub
      c.fillStyle = "#202c20";
      c.fillRect(30, 40, 30, 10); c.fillRect(240, 140, 40, 10); c.fillRect(150, 60, 24, 8);
      const b = this.beast;
      // beast
      const flash = b.telegraph > 0 && Math.floor(this.t * 20) % 2 === 0;
      c.fillStyle = "#1a1426"; c.fillRect(b.x - 5, b.y + 5, 11, 2);
      c.fillStyle = flash ? "#ffffff" : "#b04860";
      c.fillRect(b.x - 6, b.y - 5, 13, 10);
      c.fillStyle = flash ? "#ffffff" : "#7a3048";
      c.fillRect(b.x - 4, b.y - 7, 9, 3);
      c.fillStyle = "#ffd27a"; c.fillRect(b.x - 3, b.y - 3, 2, 2); c.fillRect(b.x + 2, b.y - 3, 2, 2);
      // hp pips
      for (let i = 0; i < b.maxHp; i++) {
        c.fillStyle = i < b.hp ? "#e8635a" : "#3a3260";
        c.fillRect(W / 2 - b.maxHp * 3 + i * 6, 16, 4, 3);
      }
      for (const bolt of this.bolts) { c.fillStyle = "#6ab8ff"; c.fillRect(bolt.x - 1, bolt.y - 1, 3, 3); }
      c.fillStyle = "#8a82b0"; c.font = "8px monospace";
      c.fillText("it flashes before it lunges — dash through, then shoot", 50, 170);
    } else if (this.type === "defense") {
      c.fillStyle = "#243024"; c.fillRect(100, 60, 120, 70); // village green
      for (const h of this.huts) {
        if (h.hp <= 0) {
          c.fillStyle = "#2a2118"; c.fillRect(h.x - 7, h.y - 4, 14, 9);
          continue;
        }
        c.fillStyle = "#3d3450"; c.fillRect(h.x - 7, h.y - 3, 14, 8);
        c.fillStyle = h.hp === 3 ? "#8a4f3d" : h.hp === 2 ? "#7a4435" : "#5a342a";
        c.fillRect(h.x - 8, h.y - 7, 16, 5);
        c.fillStyle = "#ffb84d"; c.fillRect(h.x - 1, h.y + 1, 3, 3);
        for (let i = 0; i < h.hp; i++) { c.fillStyle = "#59d6c4"; c.fillRect(h.x - 6 + i * 5, h.y + 7, 3, 1); }
      }
      for (const r of this.raiders) {
        c.fillStyle = "#1a1426"; c.fillRect(r.x - 2, r.y + 3, 5, 1);
        c.fillStyle = "#b04860"; c.fillRect(r.x - 2, r.y - 2, 5, 5);
        c.fillStyle = "#e8d0b0"; c.fillRect(r.x - 1, r.y - 4, 2, 2);
      }
      for (const bolt of this.bolts) { c.fillStyle = "#6ab8ff"; c.fillRect(bolt.x - 1, bolt.y - 1, 3, 3); }
      c.fillStyle = "#8a82b0"; c.font = "8px monospace";
      c.fillText("hold the lane — keep the homes standing", 70, 170);
    } else {
      // road
      c.fillStyle = "#4a4036"; c.fillRect(0, 92, W, 18);
      c.fillStyle = "#403729";
      for (let i = 0; i < 30; i++) c.fillRect(i * 12, 100, 6, 1);
      // cart
      const cy = 100;
      c.fillStyle = "#6a4a30"; c.fillRect(this.cartX - 6, cy - 3, 13, 6);
      c.fillStyle = "#8a6242"; c.fillRect(this.cartX - 5, cy - 6, 11, 4);
      c.fillStyle = "#e8c558"; c.fillRect(this.cartX - 2, cy - 5, 4, 2);
      c.fillStyle = "#2a2118"; c.fillRect(this.cartX - 5, cy + 3, 3, 3); c.fillRect(this.cartX + 3, cy + 3, 3, 3);
      for (const r of this.raiders) {
        c.fillStyle = "#1a1426"; c.fillRect(r.x - 2, r.y + 3, 5, 1);
        c.fillStyle = "#b04860"; c.fillRect(r.x - 2, r.y - 2, 5, 5);
        c.fillStyle = "#e8d0b0"; c.fillRect(r.x - 1, r.y - 4, 2, 2);
      }
      for (const b of this.bolts) {
        c.fillStyle = "#6ab8ff"; c.fillRect(b.x - 1, b.y - 1, 3, 3);
      }
      c.fillStyle = "#8a82b0"; c.font = "8px monospace";
      c.fillText(`cargo ${this.cargo}/5 · click/SPACE to fire toward the mouse`, 50, 170);
    }

    // player (not in ritual — ritual is a stationary ceremony)
    if (this.type !== "ritual") {
      const blink = this.dashT > 0 ? 0.5 : 1;
      c.globalAlpha = this.stun > 0 ? 0.5 + 0.5 * Math.sin(this.t * 30) : blink;
      c.fillStyle = "#1a1426"; c.fillRect(this.px - 2, this.py + 3, 5, 1);
      c.fillStyle = "#d8b06a"; c.fillRect(this.px - 2, this.py - 3, 5, 6);
      c.fillStyle = "#e8d0b0"; c.fillRect(this.px - 1, this.py - 5, 3, 3);
      c.globalAlpha = 1;
      // aim line tick
      const dx = this.mouse.x - this.px, dy = this.mouse.y - this.py;
      const d = Math.hypot(dx, dy) || 1;
      c.fillStyle = "rgba(255,210,122,0.8)";
      c.fillRect(this.px + (dx / d) * 8 - 1, this.py + (dy / d) * 8 - 1, 2, 2);
      // dash cooldown pip
      c.fillStyle = this.dashCd > 0 ? "#3a3260" : "#59d6c4";
      c.fillRect(this.px - 3, this.py + 6, 7 * (1 - this.dashCd / 2), 1);
    }

    // HUD
    c.fillStyle = "rgba(10,8,22,0.7)"; c.fillRect(0, 0, W, 12);
    c.fillStyle = "#ffd27a"; c.font = "8px monospace";
    const titles: Record<MissionType, string> = {
      ritual: "BEACON RITUAL", rush: "MOONSTONE RUSH", ambush: "CARAVAN AMBUSH",
      rescue: "DUNGEON RESCUE", hunt: "MONSTER HUNT", defense: "EMERGENCY DEFENSE",
    };
    c.fillText(titles[this.type], 4, 9);
    c.fillStyle = "#8fd8ff";
    c.fillText(`${Math.ceil(this.timeLeft)}s`, W - 30, 9);
    if (this.type === "rush") { c.fillStyle = "#8fd8ff"; c.fillText(`☾ ${this.mined}`, 120, 9); }
    if (this.type === "ritual") { c.fillStyle = "#59d6c4"; c.fillText(`${this.ringIndex}/${this.rings.length}`, 120, 9); }
    c.fillStyle = "#6a628a"; c.fillText("ESC = safe exit", 196, 9);

    // grade flash
    if (this.flash.t > 0) {
      c.globalAlpha = this.flash.t * 1.5;
      c.strokeStyle = this.flash.color; c.lineWidth = 3;
      c.strokeRect(2, 2, W - 4, H - 4);
      c.globalAlpha = 1; c.lineWidth = 1;
    }
  }
}
