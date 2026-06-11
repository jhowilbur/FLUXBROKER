// Pixel-art village renderer: 320×180 internal canvas, integer-scaled with
// nearest-neighbor. Everything procedural — tiles, buildings, agents, weather.

import { BUFFER_SECONDS, FACILITIES } from "../core/balance";
import type { FacilityId, GameState } from "../core/types";
import { mulberry32 } from "../core/rng";
import { producerRate, regionsUnlockedCount } from "../core/state";

export const VW = 320;
export const VH = 180;

interface BuildingSpot { fac: FacilityId; x: number; y: number; w: number; h: number }

// Hand-placed layout (x,y = top-left of footprint on the 320×180 map).
export const SPOTS: BuildingSpot[] = [
  { fac: "guildhall",   x: 142, y: 66,  w: 36, h: 26 },
  { fac: "warehouse",   x: 100, y: 86,  w: 26, h: 18 },
  { fac: "lumbercamp",  x: 30,  y: 52,  w: 24, h: 16 },
  { fac: "kitchen",     x: 188, y: 88,  w: 22, h: 16 },
  { fac: "miningcamp",  x: 56,  y: 22,  w: 24, h: 16 },
  { fac: "smithy",      x: 96,  y: 24,  w: 22, h: 16 },
  { fac: "caravanpost", x: 244, y: 100, w: 26, h: 16 },
  { fac: "hirelings",   x: 126, y: 112, w: 24, h: 14 },
  { fac: "foragershut", x: 30,  y: 124, w: 20, h: 14 },
  { fac: "alchemyhut",  x: 66,  y: 140, w: 20, h: 14 },
  { fac: "scoutlodge",  x: 222, y: 34,  w: 20, h: 16 },
  { fac: "archive",     x: 184, y: 32,  w: 22, h: 16 },
  { fac: "watchtower",  x: 272, y: 56,  w: 12, h: 24 },
  { fac: "fendredger",  x: 262, y: 140, w: 22, h: 14 },
  { fac: "trainingyard",x: 204, y: 136, w: 26, h: 16 },
  { fac: "beaconshrine",x: 120, y: 30,  w: 18, h: 16 },
];
const BEACON = { x: 155, y: 8, w: 10, h: 22 };

const ROOF: Partial<Record<FacilityId, string>> = {
  guildhall: "#8a4f3d", warehouse: "#6d5a43", lumbercamp: "#5f7040", kitchen: "#9c6b3a",
  miningcamp: "#5d6470", smithy: "#704848", caravanpost: "#8a703d", hirelings: "#6a5470",
  foragershut: "#4d7048", alchemyhut: "#5d4878", scoutlodge: "#3d6a70", archive: "#705d40",
  watchtower: "#586070", fendredger: "#48707a", trainingyard: "#7a5848", beaconshrine: "#7a6a8a",
};
const ACCENT: Partial<Record<FacilityId, string>> = {
  smithy: "#ff9540", alchemyhut: "#c879e8", scoutlodge: "#59d6c4", fendredger: "#8fd8ff",
  beaconshrine: "#ffd27a", caravanpost: "#e8c558", archive: "#9ab8ff", kitchen: "#ffb84d",
};

interface Agent { x: number; y: number; tx: number; ty: number; speed: number; color: string; bob: number }
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number }

export class VillageRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private ground: HTMLCanvasElement;
  private agents: Agent[] = [];
  private particles: Particle[] = [];
  private cart = { x: -20, dir: 1 };
  private t = 0;
  onFacilityClick: ((fac: FacilityId) => void) | null = null;
  private hovered: FacilityId | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    canvas.width = VW; canvas.height = VH;
    this.ctx = canvas.getContext("2d")!;
    this.ctx.imageSmoothingEnabled = false;
    this.ground = document.createElement("canvas");
    this.ground.width = VW; this.ground.height = VH;
    this.paintGround();
    this.fit();
    window.addEventListener("resize", () => this.fit());
    canvas.addEventListener("pointermove", (e) => { this.hovered = this.hitTest(e); });
    canvas.addEventListener("pointerleave", () => { this.hovered = null; });
    canvas.addEventListener("pointerdown", (e) => {
      const fac = this.hitTest(e);
      if (fac && this.onFacilityClick) this.onFacilityClick(fac);
    });
  }

  /** Integer-upscale the canvas to fill its holder, keeping pixels crisp. */
  fit(): void {
    const holder = this.canvas.parentElement;
    if (!holder) return;
    const scale = Math.max(1, Math.min(
      Math.floor(holder.clientWidth / VW),
      Math.floor(holder.clientHeight / VH),
    ));
    this.canvas.style.width = `${VW * scale}px`;
    this.canvas.style.height = `${VH * scale}px`;
  }

  private hitTest(e: PointerEvent): FacilityId | null {
    const r = this.canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * VW;
    const y = ((e.clientY - r.top) / r.height) * VH;
    for (const s of SPOTS) {
      if (x >= s.x - 2 && x <= s.x + s.w + 2 && y >= s.y - 8 && y <= s.y + s.h + 2) return s.fac;
    }
    return null;
  }

  private paintGround(): void {
    const g = this.ground.getContext("2d")!;
    const rnd = mulberry32(1337);
    g.fillStyle = "#263428";
    g.fillRect(0, 0, VW, VH);
    // mossy variation
    for (let i = 0; i < 2600; i++) {
      const x = Math.floor(rnd() * VW), y = Math.floor(rnd() * VH);
      const v = rnd();
      g.fillStyle = v < 0.45 ? "#2c3e2e" : v < 0.8 ? "#223024" : "#334731";
      g.fillRect(x, y, 2, 1);
    }
    // road (east-west) + paths to guild hall
    g.fillStyle = "#4a4036";
    g.fillRect(0, 118, VW, 7);
    for (let i = 0; i < 220; i++) {
      g.fillStyle = rnd() < 0.5 ? "#544839" : "#403729";
      g.fillRect(Math.floor(rnd() * VW), 118 + Math.floor(rnd() * 7), 2, 1);
    }
    const path = (x1: number, y1: number, x2: number, y2: number) => {
      const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
      for (let i = 0; i <= steps; i += 2) {
        const x = Math.round(x1 + ((x2 - x1) * i) / steps + (rnd() - 0.5) * 2);
        const y = Math.round(y1 + ((y2 - y1) * i) / steps);
        g.fillStyle = "#4a4036";
        g.fillRect(x - 1, y, 3, 2);
      }
    };
    path(160, 92, 160, 118);  // guildhall → road
    path(113, 95, 142, 84);   // warehouse → guildhall
    path(42, 60, 100, 80);    // lumber → center
    path(160, 92, 196, 96);   // → kitchen
    path(68, 30, 150, 66);    // mines → center
    path(160, 118, 250, 110); // road → caravan
    path(160, 66, 160, 30);   // → beacon/shrine
    // trees around edges
    for (let i = 0; i < 70; i++) {
      const x = Math.floor(rnd() * VW), y = Math.floor(rnd() * VH);
      const onRoad = y > 108 && y < 134;
      const inCore = x > 20 && x < 300 && y > 16 && y < 168;
      if (onRoad || (inCore && rnd() < 0.82)) continue;
      g.fillStyle = "#1c2a20"; g.fillRect(x - 2, y - 3, 5, 5);
      g.fillStyle = "#243826"; g.fillRect(x - 1, y - 4, 3, 4);
      g.fillStyle = "#2f4630"; g.fillRect(x, y - 5, 1, 2);
    }
    // pond near fen corner
    g.fillStyle = "#1d2c3e"; g.fillRect(288, 156, 26, 16);
    g.fillStyle = "#24364a"; g.fillRect(290, 158, 22, 12);
  }

  /** Sync ambient walker agents with current workforce. */
  private syncAgents(s: GameState): void {
    const want = Math.min(10, 1 + s.members.filter((m) => m.status !== "expedition").length);
    const rnd = Math.random;
    while (this.agents.length < want) {
      const spot = SPOTS[Math.floor(rnd() * SPOTS.length)];
      this.agents.push({
        x: 150 + rnd() * 20, y: 95 + rnd() * 10,
        tx: spot.x + spot.w / 2, ty: spot.y + spot.h + 2,
        speed: 8 + rnd() * 6,
        color: ["#d8b06a", "#8fb8d8", "#c898d8", "#9ad89a", "#d89898"][Math.floor(rnd() * 5)],
        bob: rnd() * Math.PI * 2,
      });
    }
    if (this.agents.length > want) this.agents.length = want;
  }

  private spawnParticles(s: GameState): void {
    const add = (p: Particle) => { if (this.particles.length < 120) this.particles.push(p); };
    // smithy sparks
    if (s.facilities.smithy.level > 0 && Math.random() < 0.3) {
      add({ x: 107 + Math.random() * 4, y: 30, vx: (Math.random() - 0.5) * 14, vy: -12 - Math.random() * 10, life: 0.5, max: 0.5, color: "#ffb84d", size: 1 });
    }
    // alchemy bubbles
    if (s.facilities.alchemyhut.level > 0 && Math.random() < 0.25) {
      add({ x: 74 + Math.random() * 6, y: 146, vx: 0, vy: -6, life: 0.9, max: 0.9, color: "#c879e8", size: 1 });
    }
    // chimney smoke from guild hall + kitchen
    if (Math.random() < 0.2) add({ x: 172, y: 64, vx: 2, vy: -4, life: 1.6, max: 1.6, color: "#55506a", size: 2 });
    if (s.facilities.kitchen.level > 0 && Math.random() < 0.18) {
      add({ x: 206, y: 86, vx: 1.5, vy: -4, life: 1.4, max: 1.4, color: "#55506a", size: 1 });
    }
    // beacon motes
    const glow = s.prestige.beaconProgress / 100 + (s.prestige.beaconsRestoredTotal > 0 ? 0.4 : 0.1);
    if (Math.random() < glow * 0.4) {
      add({ x: BEACON.x + 2 + Math.random() * 6, y: BEACON.y + 4, vx: (Math.random() - 0.5) * 4, vy: -8, life: 1.2, max: 1.2, color: "#ffd27a", size: 1 });
    }
    // fen dredger glints
    if (s.facilities.fendredger.level > 0 && Math.random() < 0.15) {
      add({ x: 268 + Math.random() * 10, y: 150, vx: 0, vy: -3, life: 1.0, max: 1.0, color: "#8fd8ff", size: 1 });
    }
  }

  render(s: GameState, dt: number): void {
    this.t += dt;
    const c = this.ctx;
    c.drawImage(this.ground, 0, 0);

    this.syncAgents(s);
    this.spawnParticles(s);

    // caravan cart on the road
    if (s.facilities.caravanpost.level > 0) {
      this.cart.x += this.cart.dir * dt * 22;
      if (this.cart.x > VW + 20) { this.cart.x = -20; }
      const cx = Math.round(this.cart.x), cy = 119;
      c.fillStyle = "#6a4a30"; c.fillRect(cx, cy, 9, 4);
      c.fillStyle = "#8a6242"; c.fillRect(cx + 1, cy - 2, 7, 3);
      c.fillStyle = "#2a2118"; c.fillRect(cx + 1, cy + 3, 2, 2); c.fillRect(cx + 6, cy + 3, 2, 2);
      c.fillStyle = "#3d3428"; c.fillRect(cx - 4, cy, 4, 2); // ox
      c.fillStyle = s.rival.caravanDamaged ? "#e8635a" : "#e8c558";
      c.fillRect(cx + 3, cy - 3, 2, 1);
    }

    // buildings
    for (const spot of SPOTS) {
      const lvl = s.facilities[spot.fac].level;
      const unlockedRegion = s.regions[FACILITIES[spot.fac].region].unlocked;
      if (!unlockedRegion) continue;
      if (lvl <= 0) {
        // buildable silhouette
        c.fillStyle = "rgba(120,120,160,0.16)";
        c.fillRect(spot.x, spot.y, spot.w, spot.h);
        c.strokeStyle = "rgba(160,160,210,0.35)";
        c.strokeRect(spot.x + 0.5, spot.y + 0.5, spot.w - 1, spot.h - 1);
        continue;
      }
      this.drawBuilding(spot, lvl, s);
    }
    this.drawBeacon(s);

    // agents (little walking villagers)
    for (const a of this.agents) {
      const dx = a.tx - a.x, dy = a.ty - a.y;
      const d = Math.hypot(dx, dy);
      if (d < 2) {
        const spot = SPOTS[Math.floor(Math.random() * SPOTS.length)];
        a.tx = spot.x + spot.w / 2 + (Math.random() - 0.5) * 8;
        a.ty = spot.y + spot.h + 2;
      } else {
        a.x += (dx / d) * a.speed * dt;
        a.y += (dy / d) * a.speed * dt;
      }
      a.bob += dt * 9;
      const bobY = Math.round(Math.sin(a.bob)) * 0.5;
      c.fillStyle = "#1a1426"; c.fillRect(Math.round(a.x) - 1, Math.round(a.y + 2), 3, 1);
      c.fillStyle = a.color; c.fillRect(Math.round(a.x) - 1, Math.round(a.y - 2 + bobY), 3, 3);
      c.fillStyle = "#e8d0b0"; c.fillRect(Math.round(a.x), Math.round(a.y - 3 + bobY), 1, 1);
    }

    // particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.life <= 0) { this.particles.splice(i, 1); continue; }
      c.globalAlpha = Math.max(0, p.life / p.max);
      c.fillStyle = p.color;
      c.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      c.globalAlpha = 1;
    }

    // drifting cloud shadows
    c.globalAlpha = 0.10;
    c.fillStyle = "#0a0818";
    const cl = (this.t * 5) % (VW + 160) - 80;
    c.beginPath(); c.ellipse(cl, 50, 48, 14, 0, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.ellipse((cl + 190) % (VW + 160) - 40, 130, 60, 16, 0, 0, Math.PI * 2); c.fill();
    c.globalAlpha = 1;

    // Gloam vignette — recedes as regions unlock
    const unlocked = regionsUnlockedCount(s);
    const fog = Math.max(0, 0.55 - unlocked * 0.08);
    const grad = c.createRadialGradient(VW / 2, VH / 2, 50, VW / 2, VH / 2, 200);
    grad.addColorStop(0, "rgba(18,12,40,0)");
    grad.addColorStop(1, `rgba(18,12,40,${0.35 + fog})`);
    c.fillStyle = grad;
    c.fillRect(0, 0, VW, VH);

    // hover outline + label
    if (this.hovered && s.regions[FACILITIES[this.hovered].region].unlocked) {
      const spot = SPOTS.find((x) => x.fac === this.hovered)!;
      c.strokeStyle = "#ffd27a";
      c.strokeRect(spot.x - 1.5, spot.y - 1.5, spot.w + 3, spot.h + 3);
      const name = FACILITIES[this.hovered].name;
      c.font = "7px monospace";
      const tw = c.measureText(name).width;
      const lx = Math.min(VW - tw - 4, Math.max(2, spot.x + spot.w / 2 - tw / 2));
      const ly = Math.max(8, spot.y - 4);
      c.fillStyle = "rgba(10,8,22,0.85)"; c.fillRect(lx - 2, ly - 7, tw + 4, 9);
      c.fillStyle = "#ffd27a"; c.fillText(name, lx, ly);
    }
  }

  private drawBuilding(spot: BuildingSpot, lvl: number, s: GameState): void {
    const c = this.ctx;
    const { x, y, w, h } = spot;
    // shadow + walls + roof
    c.fillStyle = "rgba(8,6,18,0.45)"; c.fillRect(x + 1, y + h - 1, w, 3);
    c.fillStyle = "#3d3450"; c.fillRect(x, y + 4, w, h - 4);
    c.fillStyle = "#564a6e"; c.fillRect(x + 1, y + 5, w - 2, 2);
    const roof = ROOF[spot.fac] ?? "#6a5a48";
    c.fillStyle = roof; c.fillRect(x - 1, y, w + 2, 6);
    c.fillStyle = "rgba(255,255,255,0.12)"; c.fillRect(x - 1, y, w + 2, 1);
    // door + windows with warm light flicker
    const flicker = 0.75 + 0.25 * Math.sin(this.t * 6 + x);
    c.fillStyle = "#2a2138"; c.fillRect(x + Math.floor(w / 2) - 2, y + h - 7, 4, 7);
    c.fillStyle = `rgba(255,184,77,${0.5 + 0.4 * flicker})`;
    c.fillRect(x + 3, y + 8, 3, 3);
    if (w > 20) c.fillRect(x + w - 6, y + 8, 3, 3);
    // accent feature
    const acc = ACCENT[spot.fac];
    if (acc) {
      c.fillStyle = acc;
      if (spot.fac === "watchtower") { c.fillRect(x + 3, y - 6, 6, 6); c.fillStyle = "#ffd27a"; c.fillRect(x + 5, y - 4, 2, 2); }
      else c.fillRect(x + Math.floor(w / 2) - 1, y - 2, 3, 2);
    }
    if (spot.fac === "trainingyard") { // training dummies
      c.fillStyle = "#8a6242"; c.fillRect(x + 4, y + h + 1, 1, 3); c.fillRect(x + 10, y + h + 1, 1, 3);
      c.fillStyle = "#d8b06a"; c.fillRect(x + 3, y + h, 3, 1); c.fillRect(x + 9, y + h, 3, 1);
    }
    // level pips
    c.fillStyle = "#ffd27a";
    for (let i = 0; i < Math.min(lvl, 8); i++) c.fillRect(x + 1 + i * 3, y + h - 2, 2, 1);
    // buffer-ready indicator (bouncing chevron)
    const def = FACILITIES[spot.fac];
    if (def.produces && (s.buffers[spot.fac] ?? 0) > producerRate(s, spot.fac) * BUFFER_SECONDS * 0.35) {
      const by = y - 7 + Math.round(Math.sin(this.t * 4) * 1.5);
      c.fillStyle = "#59d6c4";
      c.fillRect(x + w / 2 - 2, by, 5, 2); c.fillRect(x + w / 2 - 1, by + 2, 3, 1); c.fillRect(x + w / 2, by + 3, 1, 1);
    }
    // damage marker
    if (spot.fac === "caravanpost" && s.rival.caravanDamaged) {
      c.fillStyle = "#e8635a"; c.font = "8px monospace"; c.fillText("!", x + w + 1, y + 6);
    }
  }

  private drawBeacon(s: GameState): void {
    const c = this.ctx;
    const { x, y, w, h } = BEACON;
    c.fillStyle = "#4a4258"; c.fillRect(x, y + 4, w, h - 4);
    c.fillStyle = "#5d5470"; c.fillRect(x + 1, y + 4, 2, h - 4);
    c.fillStyle = "#3a3448"; c.fillRect(x - 2, y + h - 2, w + 4, 3);
    const prog = s.prestige.beaconProgress / 100;
    const lit = s.prestige.beaconsRestoredTotal > 0 ? 1 : prog;
    // flame cradle
    c.fillStyle = "#2a2138"; c.fillRect(x - 1, y, w + 2, 5);
    if (lit > 0.02) {
      const fl = 0.7 + 0.3 * Math.sin(this.t * 8);
      c.fillStyle = `rgba(255,210,122,${0.5 + 0.5 * lit * fl})`;
      c.fillRect(x + 2, y - 2, w - 4, 5);
      c.fillStyle = `rgba(255,160,60,${0.6 * lit * fl})`;
      c.fillRect(x + 3, y - 4, w - 6, 3);
      // glow halo
      const g = c.createRadialGradient(x + w / 2, y, 1, x + w / 2, y, 26 + lit * 22);
      g.addColorStop(0, `rgba(255,200,110,${0.22 * lit + 0.05})`);
      g.addColorStop(1, "rgba(255,200,110,0)");
      c.fillStyle = g;
      c.fillRect(x - 50, y - 30, 110, 70);
    }
  }
}
