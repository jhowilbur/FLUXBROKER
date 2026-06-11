// Tiny DOM helpers + shared UI fragments.

import { RESOURCES } from "../core/balance";
import { canAfford } from "../core/state";
import { formatNumber } from "../core/format";
import type { GameState, ResourceId } from "../core/types";

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, attrs?: Record<string, string>, ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") node.className = v;
      else if (k === "html") node.innerHTML = v;
      else node.setAttribute(k, v);
    }
  }
  for (const c of children) node.append(c);
  return node;
}

export function btn(label: string, onClick: () => void, cls = ""): HTMLButtonElement {
  const b = el("button", cls ? { class: cls } : undefined, label);
  b.addEventListener("click", (e) => { e.stopPropagation(); onClick(); });
  return b;
}

/** "40 𝍌 Timber · 20 ◉ Coin" with red highlighting for unaffordable parts. */
export function costSpan(s: GameState, cost: Partial<Record<ResourceId, number>>): HTMLElement {
  const span = el("span", { class: "cost" });
  const parts = Object.entries(cost);
  parts.forEach(([res, amt], i) => {
    const meta = RESOURCES[res as ResourceId];
    const ok = s.resources[res as ResourceId] >= (amt ?? 0);
    const piece = el("span", ok ? undefined : { class: "lack" }, `${formatNumber(amt ?? 0)} ${meta.icon} ${meta.name}`);
    span.append(piece);
    if (i < parts.length - 1) span.append(" · ");
  });
  return span;
}

export function affordable(s: GameState, cost: Partial<Record<ResourceId, number>>): boolean {
  return canAfford(s, cost);
}

/** Tiny procedural portrait drawn into a data-URL canvas. */
export function portrait(seedNum: number, hero: boolean): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = 13; c.height = 13;
  c.className = "portrait";
  const g = c.getContext("2d")!;
  let a = seedNum * 2654435761 % 4294967296;
  const rnd = () => { a = (a * 1103515245 + 12345) % 2147483648; return a / 2147483648; };
  const skins = ["#e8d0b0", "#d8b890", "#c8a070", "#b08858"];
  const hairs = ["#3a2a18", "#6a4a28", "#a87838", "#8a8a98", "#4a3a4a", "#c8b888"];
  const cloth = hero ? ["#8a4f3d", "#3d6a70", "#5d4878", "#704848"] : ["#5f7040", "#6d5a43", "#586070", "#6a5470"];
  g.fillStyle = "#1d1836"; g.fillRect(0, 0, 13, 13);
  g.fillStyle = cloth[Math.floor(rnd() * cloth.length)];
  g.fillRect(2, 8, 9, 5);
  g.fillStyle = skins[Math.floor(rnd() * skins.length)];
  g.fillRect(4, 3, 5, 5);
  g.fillStyle = hairs[Math.floor(rnd() * hairs.length)];
  g.fillRect(3, 2, 7, 2);
  if (rnd() < 0.5) g.fillRect(3, 3, 1, 3);
  if (rnd() < 0.5) g.fillRect(9, 3, 1, 3);
  g.fillStyle = "#1a1426";
  g.fillRect(5, 5, 1, 1); g.fillRect(7, 5, 1, 1);
  if (hero) { g.fillStyle = "#ffd27a"; g.fillRect(10, 8, 2, 4); } // sword glint
  return c;
}

export function clearChildren(node: HTMLElement): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}
