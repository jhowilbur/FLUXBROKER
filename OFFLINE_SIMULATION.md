# GLOAMWARD — Offline Simulation

Offline progression is mandatory and implemented in `src/sim/offline.ts`. It runs
on every load (and on tab-visibility return) when elapsed time ≥ 60 s.

## 1. Save fields involved

The save (localStorage key `gloamward.save`, see `src/save/save.ts`) stores:
`schema` (version), `lastActive` (wall-clock ms, refreshed every autosave/
visibility change), full inventories, facility levels + buffers + damage,
roster + assignments + statuses + rest timers, crafting/converter state,
active expeditions (with `remaining` game-seconds) + auto-repeat flags, research,
automation managers, rival state (personality, weights inputs: both histories,
outcome record, intel, offline policy, encounter timer), active temp buffs,
mission scheduler state, region unlocks + progress, prestige state + permanent
upgrades, statistics, settings, tutorial state, milestones.

## 2. Elapsed-time logic

```
elapsedSec = (now − save.lastActive) / 1000
if elapsedSec < 0        → clamp to 0   (clock set backwards; report nothing)
if elapsedSec > CAP      → clamp to OFFLINE_CAP_HOURS × 3600 (default 12 h)
if elapsedSec < 60       → apply silently, no summary modal
```

## 3. Aggregate simulation approach

The offline simulator **reuses the exact same `simTick(state, dt, opts)` function
as online play**, called in N coarse chunks:

```
N  = clamp(ceil(elapsedSec / 30), 1, 720)   // ≤720 chunks ≈ O(ms) cost
dt = elapsedSec / N
opts = { offline: true, efficiency: computeOfflineEff(state) }
```

This guarantees online/offline consistency (one code path to test) while staying
fast. Within offline ticks:

- **Production/conversion rates** are multiplied by offline efficiency
  (base 50%, see ECONOMY_BALANCE §6). Buffers are bypassed — output lands in the
  Warehouse directly. Storage caps are enforced; overflow is tallied and reported
  as losses in the summary.
- **Timers run at full speed** (×1.0, not efficiency-scaled): expedition
  completion, hero rest recovery, rival cadence, temp-buff expiry.
- **Expeditions** resolve with the same seeded outcome logic; with Auto-Expedition
  research + Scout Captain manager (and sufficient Provisions) they re-chain.
- **Rival encounters**: an encounter left pending when the player closed the game is resolved by the standing policy first; then every 240 s of offline time (hard-capped at 40 APPLIED encounters per absence — the cap limits what happens, not merely what is reported),
  the configured offline policy (Balanced / Defensive / Cooperative /
  Opportunistic / Scout-Led / Custom) picks the player stance via
  `src/sim/policy.ts`; the rival AI picks via its normal weighted model (same
  code, seeded RNG); outcomes apply with the same caps. Scout-Led consumes intel
  tokens while available.
- **Active missions never spawn offline.** The scheduler instead counts the
  missions that *would* have been offered (capped at 8) and applies the neutral
  auto-resolve baseline for each — a small bonus, never a penalty.
- Milestones/unlock thresholds are evaluated each chunk and recorded.

## 4. Offline summary

A modal reports: time away (clamped note if capped), per-resource gains (and
overflow losses if any), Provisions consumed, expeditions completed (with
tiers/loot), heroes leveled/recovered, rival encounters (policy used, W/L/T,
coin delta, notable rival shift), missions auto-resolved, milestones reached,
progress toward next unlock — with a single **Collect** button (gains are staged
and applied on collect; collection plays feedback audio). Details are inspectable
in one screen; no popup chains.

## 5. Clock-manipulation protection (and honest limitations)

- Negative elapsed → 0 (rejects clock-back exploits and timezone jumps).
- Elapsed is clamped to the 12 h cap, so clock-forward jumps yield at most one
  capped absence.
- `lastActive` only moves forward (`max(lastActive, now)` on write).
- **Limitations (accepted, documented):** with no backend there is no
  authoritative time source. A player can repeatedly set the clock forward to
  farm capped offline windows, or edit the save (export/import is a feature).
  This is a single-player game; defending further (signatures, server time) is
  deliberately out of scope. The cap keeps the impact bounded.

## 6. Edge cases handled

- Corrupt/unparseable save → backed up to `gloamward.save.corrupt`, fresh state,
  visible notice (corruption fallback test in `tests/save.test.ts`).
- Save from a newer schema → refuses to destroy it; offers export.
- Absence while an expedition has no provisions for re-chain → expedition simply
  completes once; nothing blocks.
- Warehouse already full → production tallied as overflow loss, alerts on return.
- Tutorial uses the same simulator with a fixed simulated absence (a safe demo
  that exercises the real code path).
