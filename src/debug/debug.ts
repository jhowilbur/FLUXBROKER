// Debug panel — hidden unless ?debug=1 or Ctrl+Shift+D. Test/QA tooling only.

import type { GameState } from "../core/types";
import { btn, el } from "../ui/dom";

export interface DebugHost {
  state: GameState;
  timewarp: number;
  setTimewarp(x: number): void;
  simulateHours(h: number): void;
  grant(): void;
  unlockNext(): void;
  triggerMission(): void;
  triggerEncounter(): void;
  previewPrestigeNow(): void;
  resetAll(): void;
  refresh(): void;
}

export function setupDebug(host: DebugHost): void {
  const panel = document.getElementById("debug-panel")!;
  const urlOn = new URLSearchParams(location.search).get("debug") === "1";
  let visible = urlOn;

  const render = () => {
    panel.replaceChildren();
    panel.classList.toggle("open", visible);
    if (!visible) return;
    panel.append(el("h3", undefined, "DEBUG (dev only)"));
    const tw = el("div", { class: "drow" });
    for (const x of [1, 10, 100]) {
      const b = btn(`×${x}`, () => { host.setTimewarp(x); render(); }, host.timewarp === x ? "primary" : "");
      b.id = `dbg-warp-${x}`;
      tw.append(b);
    }
    panel.append(el("div", { class: "small" }, "time warp"), tw);
    const rows = el("div", { class: "drow" });
    const mk = (label: string, fn: () => void, id?: string) => {
      const b = btn(label, () => { fn(); host.refresh(); });
      if (id) b.id = id;
      rows.append(b);
    };
    mk("+ resources", () => host.grant(), "dbg-grant");
    mk("offline 1h", () => host.simulateHours(1), "dbg-off1");
    mk("offline 13h", () => host.simulateHours(13), "dbg-off13");
    mk("unlock next region", () => host.unlockNext(), "dbg-unlock");
    mk("trigger mission", () => host.triggerMission(), "dbg-mission");
    mk("trigger encounter", () => host.triggerEncounter(), "dbg-encounter");
    mk("prestige preview", () => host.previewPrestigeNow(), "dbg-prestige");
    mk("reset save", () => host.resetAll(), "dbg-reset");
    panel.append(rows);
    panel.append(el("div", { class: "small dim" }, `seed ${host.state.seed} · t ${Math.floor(host.state.time)}s`));
  };

  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey && e.shiftKey && e.code === "KeyD") {
      e.preventDefault();
      visible = !visible;
      render();
    }
  });
  render();
  // re-render on demand
  (panel as HTMLElement & { refreshDebug?: () => void }).refreshDebug = render;
}

export function refreshDebugPanel(): void {
  const panel = document.getElementById("debug-panel") as (HTMLElement & { refreshDebug?: () => void }) | null;
  panel?.refreshDebug?.();
}
