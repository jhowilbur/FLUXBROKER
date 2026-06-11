// HUD: topbar chips, alerts, milestone tracker, toasts, modal system,
// offline summary, rival reveal, tutorial controller, debug panel.

import { REGIONS, RESOURCES, RESOURCE_ORDER } from "../core/balance";
import { formatDuration, formatNumber } from "../core/format";
import { intelCap, offlineEfficiency, storageCap } from "../core/state";
import type { GameState, OfflineReport, ResourceId, RivalRound, Stance } from "../core/types";
import { detectBottlenecks, nextLockedRegion, regionRequirementProgress, resourceVisible } from "../sim/unlock";
import { prestigeExplanation } from "../sim/prestige";
import { btn, el } from "./dom";

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------
export function toast(text: string, color: "teal" | "amber" | "red" | "magenta" = "teal", ms = 4200): void {
  const root = document.getElementById("toasts")!;
  const t = el("div", { class: `toast ${color}` }, text);
  root.append(t);
  if (root.children.length > 5) root.firstElementChild?.remove();
  setTimeout(() => { t.style.opacity = "0"; t.style.transition = "opacity 0.4s"; setTimeout(() => t.remove(), 450); }, ms);
}

// ---------------------------------------------------------------------------
// Modals
// ---------------------------------------------------------------------------
let modalOnClose: (() => void) | null = null;
export function showModal(build: (close: () => void) => HTMLElement, onClose?: () => void): void {
  const root = document.getElementById("modal-root")!;
  root.replaceChildren();
  modalOnClose = onClose ?? null;
  const close = closeModal;
  root.append(build(close));
  root.classList.add("open");
}
export function closeModal(): void {
  const root = document.getElementById("modal-root")!;
  root.classList.remove("open");
  root.replaceChildren();
  const cb = modalOnClose; modalOnClose = null;
  if (cb) cb();
}
export function modalOpen(): boolean {
  return document.getElementById("modal-root")!.classList.contains("open");
}

// ---------------------------------------------------------------------------
// Topbar
// ---------------------------------------------------------------------------
export function renderTopbar(s: GameState, onMute: () => void, paused: boolean): void {
  const bar = document.getElementById("topbar")!;
  bar.replaceChildren();
  for (const res of RESOURCE_ORDER) {
    if (!resourceVisible(s, res)) continue;
    const meta = RESOURCES[res];
    const cap = storageCap(s, res);
    const full = isFinite(cap) && s.resources[res] >= cap * 0.98;
    const chip = el("div", { class: `res-chip${full ? " full" : ""}`, id: `chip-${res}`, title: meta.name });
    chip.append(el("span", { class: "ico", style: `color:${meta.color}` }, meta.icon));
    chip.append(el("span", { class: "val" }, formatNumber(Math.floor(s.resources[res]))));
    if (isFinite(cap)) chip.append(el("span", { class: "cap" }, `/${formatNumber(cap)}`));
    bar.append(chip);
  }
  if (s.facilities.scoutlodge.level > 0) {
    const chip = el("div", { class: "res-chip", id: "chip-intel", title: "Intelligence tokens (Scout Lodge)" });
    chip.append(el("span", { class: "ico", style: "color:#59d6c4" }, "⬡"));
    chip.append(el("span", undefined, `${Math.floor(s.rival.intel)}`), el("span", { class: "cap" }, `/${intelCap(s)}`));
    bar.append(chip);
  }
  if (s.prestige.totalDawnshards > 0 || s.prestige.resets > 0) {
    const chip = el("div", { class: "res-chip", id: "chip-dawn", title: "Dawnshards (prestige currency)" });
    chip.append(el("span", { class: "ico", style: "color:#ffd27a" }, "✦"));
    chip.append(el("span", undefined, formatNumber(s.prestige.dawnshards)));
    bar.append(chip);
  }
  bar.append(el("div", { class: "spacer" }));
  if (paused) bar.append(el("span", { class: "tag" }, "PAUSED"));
  const muteB = btn(s.settings.mute ? "🔇" : "🔊", onMute);
  muteB.id = "btn-mute"; muteB.title = "Mute (M)";
  bar.append(muteB);
  bar.append(el("span", { id: "save-ind" }, "saved"));
}

export function flashSaveIndicator(): void {
  const ind = document.getElementById("save-ind");
  if (!ind) return;
  ind.textContent = "✓ saved";
  ind.classList.add("flash");
  setTimeout(() => { ind.classList.remove("flash"); ind.textContent = "saved"; }, 900);
}

// ---------------------------------------------------------------------------
// Alerts + milestone tracker
// ---------------------------------------------------------------------------
export function renderAlerts(s: GameState): void {
  const root = document.getElementById("alerts")!;
  root.replaceChildren();
  for (const a of detectBottlenecks(s)) {
    root.append(el("div", { class: `alert ${a.severity}` },
      el("span", { class: "badge" }, a.severity === "warn" ? "BOTTLENECK" : "NOTE"),
      el("span", undefined, a.text),
      el("span", { class: "tip" }, `— ${a.tip}`)));
  }
}

export function renderMilestone(s: GameState): void {
  const root = document.getElementById("milestone-bar")!;
  root.replaceChildren();
  const next = nextLockedRegion(s);
  if (!next) {
    root.append(el("span", { class: "dim" }, "All regions open. The Gloamwild is yours to delve."));
  } else {
    root.append(el("span", { class: "dim" }, "Next region:"), el("strong", undefined, REGIONS[next].name));
    root.append(el("span", { class: "dim small" }, regionRequirementProgress(s, next)));
  }
  root.append(el("span", { class: "dim small", style: "margin-left:auto", title: "Production rate while the game is closed (research, the Archivist and prestige improve it)" },
    `away: ${Math.round(offlineEfficiency(s) * 100)}% eff.`));
}

export function renderBuffs(s: GameState): void {
  const root = document.getElementById("buff-row")!;
  root.replaceChildren();
  for (const b of s.buffs) {
    root.append(el("div", { class: "buff-pill" }, `${b.label} ×${b.mult} · ${formatDuration(b.remaining)}`));
  }
}

// ---------------------------------------------------------------------------
// Offline summary modal
// ---------------------------------------------------------------------------
export function showOfflineSummary(s: GameState, r: OfflineReport, onCollect: () => void): void {
  showModal((close) => {
    const m = el("div", { class: "modal", id: "offline-summary" });
    m.append(el("h2", undefined, "WHILE YOU WERE AWAY"));
    m.append(el("div", { class: "dim" },
      `${formatDuration(r.elapsed)} passed in the twilight${r.capped ? " (capped at 12h — the guild rests eventually)" : ""}.`));

    const gains = el("div", { style: "margin-top:10px" });
    const entries = Object.entries(r.gains).filter(([, v]) => (v ?? 0) >= 1);
    if (entries.length) {
      for (const [res, v] of entries) {
        const meta = RESOURCES[res as ResourceId];
        gains.append(el("div", { class: "gain-row" },
          el("span", undefined, `${meta.icon} ${meta.name}`),
          el("span", { class: "v" }, `+${formatNumber(Math.floor(v ?? 0))}`)));
      }
    } else {
      gains.append(el("div", { class: "dim" }, "Little was gathered — the warehouse may be full."));
    }
    for (const [res, v] of Object.entries(r.overflowLost)) {
      const meta = RESOURCES[res as ResourceId];
      gains.append(el("div", { class: "gain-row" },
        el("span", undefined, `${meta.icon} ${meta.name} lost to full storage`),
        el("span", { class: "v neg" }, `−${formatNumber(Math.floor(v ?? 0))}`)));
    }
    if (r.provisionsUsed > 0) {
      gains.append(el("div", { class: "gain-row" }, el("span", undefined, "🍞 Provisions consumed"), el("span", { class: "v neg" }, `−${formatNumber(r.provisionsUsed)}`)));
    }
    m.append(gains);

    if (r.expeditions.length) {
      m.append(el("h3", { style: "margin-top:12px" }, `EXPEDITIONS (${r.expeditions.length})`));
      for (const e of r.expeditions.slice(0, 6)) {
        const rew = Object.entries(e.rewards).map(([res, v]) => `+${formatNumber(v ?? 0)} ${RESOURCES[res as ResourceId].icon}`).join(" ");
        m.append(el("div", { class: "small" }, `${REGIONS[e.region].name}: `, el("strong", undefined, e.tier.toUpperCase()), ` ${rew} — ${e.story}`));
      }
      if (r.expeditions.length > 6) m.append(el("div", { class: "dim small" }, `…and ${r.expeditions.length - 6} more.`));
    }
    if (r.levelUps.length) m.append(el("div", { class: "small", style: "color:var(--teal);margin-top:4px" }, `Leveled up: ${[...new Set(r.levelUps)].join(", ")}`));
    if (r.recovered.length) m.append(el("div", { class: "small dim" }, `Recovered: ${[...new Set(r.recovered)].join(", ")}`));

    if (r.rivalRounds.length) {
      const w = r.rivalRounds.filter((x) => x.result === "win").length;
      const l = r.rivalRounds.filter((x) => x.result === "lose").length;
      const t = r.rivalRounds.length - w - l;
      const coin = r.rivalRounds.reduce((a, x) => a + x.coinDelta, 0);
      m.append(el("h3", { style: "margin-top:12px" }, `RIVAL DEALINGS (${r.rivalRounds.length})`));
      m.append(el("div", { class: "small" },
        `Policy "${r.policyUsed}" went `,
        el("span", { style: "color:var(--teal)" }, `${w}W `), el("span", { style: "color:var(--red)" }, `${l}L `),
        `${t}T · net `, el("span", { style: `color:var(--${coin >= 0 ? "teal" : "red"})` }, `${coin >= 0 ? "+" : ""}${formatNumber(coin)} ◉`)));
      if (r.rivalShiftNote) m.append(el("div", { class: "small", style: "color:var(--moon)" }, r.rivalShiftNote));
    }
    if (r.missions.count > 0) {
      const rew = Object.entries(r.missions.rewards).map(([res, v]) => `+${formatNumber(v ?? 0)} ${RESOURCES[res as ResourceId].icon}`).join(" ");
      m.append(el("div", { class: "small dim", style: "margin-top:6px" },
        `${r.missions.count} call${r.missions.count > 1 ? "s" : ""} for help resolved by the guild on its own ${rew ? `(${rew})` : ""}.`));
    }
    if (r.milestones.length) {
      m.append(el("div", { class: "small", style: "color:var(--amber);margin-top:6px" }, `Milestones: ${r.milestones.join(" · ")}`));
    }
    const next = nextLockedRegion(s);
    if (next) m.append(el("div", { class: "dim small", style: "margin-top:6px" }, `Next goal — ${REGIONS[next].name}: ${regionRequirementProgress(s, next)}`));

    const actions = el("div", { class: "actions" });
    const collect = btn("⛏ Collect everything", () => { onCollect(); close(); }, "primary");
    collect.id = "btn-collect-offline";
    actions.append(collect);
    m.append(actions);
    return m;
  });
}

// ---------------------------------------------------------------------------
// Rival reveal modal (conceal → reveal beat)
// ---------------------------------------------------------------------------
export function showRivalReveal(round: RivalRound, rivalName: string, onDone: () => void): void {
  const sym: Record<Stance, [string, string]> = { trade: ["🤝", "TRADE"], guard: ["🛡", "GUARD"], raid: ["🗡", "RAID"] };
  showModal((close) => {
    const m = el("div", { class: "modal", id: "rival-reveal" });
    m.append(el("h2", undefined, "THE DUSK ROAD"));
    const grid = el("div", { style: "display:flex;gap:14px;justify-content:center;margin:12px 0" });
    const mk = (label: string, stance: Stance | null) => {
      const cardEl = el("div", { style: "flex:1;text-align:center;border:1px solid var(--border);padding:14px 8px;background:var(--panel2)" });
      cardEl.append(el("div", { class: "dim small" }, label));
      const face = el("div", { style: "font-size:30px;margin:8px 0" }, stance ? sym[stance][0] : "❓");
      const name = el("div", { style: "letter-spacing:2px" }, stance ? sym[stance][1] : "…");
      cardEl.append(face, name);
      return { cardEl, face, name };
    };
    const you = mk("YOU", round.player);
    const them = mk(rivalName.toUpperCase(), null);
    grid.append(you.cardEl, them.cardEl);
    m.append(grid);
    const verdict = el("div", { style: "text-align:center;font-size:16px;letter-spacing:2px;min-height:42px" });
    m.append(verdict);
    const note = el("div", { class: "dim small", style: "text-align:center;min-height:30px;margin-top:4px" });
    m.append(note);
    const actions = el("div", { class: "actions" });
    const ok = btn("Continue", () => close(), "primary");
    ok.disabled = true;
    actions.append(ok);
    m.append(actions);
    setTimeout(() => {
      them.face.textContent = sym[round.rival][0];
      them.name.textContent = sym[round.rival][1];
      const col = round.result === "win" ? "var(--teal)" : round.result === "lose" ? "var(--red)" : "var(--dim)";
      verdict.append(el("span", { style: `color:${col}` },
        round.result === "win" ? "YOU WIN THE ROUND" : round.result === "lose" ? "THEY GOT THE BETTER OF YOU" : "A WARY STANDOFF"));
      if (round.coinDelta) verdict.append(el("div", { class: "small" }, `${round.coinDelta > 0 ? "+" : ""}${formatNumber(round.coinDelta)} ◉`));
      note.textContent = round.note;
      ok.disabled = false;
    }, 800);
    return m;
  }, onDone);
}

// ---------------------------------------------------------------------------
// Prestige confirmation
// ---------------------------------------------------------------------------
export function showPrestigeConfirm(preview: number, onConfirm: () => void): void {
  const ex = prestigeExplanation();
  showModal((close) => {
    const m = el("div", { class: "modal", id: "prestige-confirm" });
    m.append(el("h2", undefined, "RELIGHT THE DAWN?"));
    m.append(el("div", undefined, `The beacon burns. Carry `, el("strong", { style: "color:var(--amber)" }, `${preview} Dawnshards ✦`), ` into the next age.`));
    const grid = el("div", { class: "grid2", style: "margin-top:10px" });
    grid.append(el("div", undefined, el("strong", { style: "color:var(--red)" }, "RESETS"), ...ex.resets.map((x) => el("div", { class: "small dim" }, `· ${x}`))));
    grid.append(el("div", undefined, el("strong", { style: "color:var(--teal)" }, "KEPT"), ...ex.keeps.map((x) => el("div", { class: "small dim" }, `· ${x}`))));
    m.append(grid);
    const actions = el("div", { class: "actions" });
    actions.append(btn("Not yet", () => close()));
    const go = btn("☀ Prestige", () => { close(); onConfirm(); }, "primary");
    go.id = "btn-prestige-confirm";
    actions.append(go);
    m.append(actions);
    return m;
  });
}

export function showConfirm(title: string, body: string, confirmLabel: string, onConfirm: () => void): void {
  showModal((close) => {
    const m = el("div", { class: "modal" });
    m.append(el("h2", undefined, title), el("div", undefined, body));
    const actions = el("div", { class: "actions" });
    actions.append(btn("Cancel", () => close()));
    const go = btn(confirmLabel, () => { close(); onConfirm(); }, "danger");
    go.id = "btn-confirm-danger";
    actions.append(go);
    m.append(actions);
    return m;
  });
}
