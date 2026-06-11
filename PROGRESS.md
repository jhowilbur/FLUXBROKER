# GLOAMWARD — Progress Log

Status legend: ✅ done+verified · 🔧 built, verification pending · ⏳ in progress · ⬜ not started

## Phase 0 — Environment & scaffold
- ✅ Environment inspected (Node 22.22.2, npm 10.9.7, Playwright 1.56.1, npm registry reachable)
- ✅ Scaffold: Vite 7 + TypeScript 5 (strict) + Vitest 3 + @playwright/test (0 vulnerabilities)
- ✅ Chromium headless shell installed for smoke tests
- ✅ Documentation set created (GAME_SPEC, ECONOMY_BALANCE, OFFLINE_SIMULATION, DECISIONS, TEST_PLAN, README)

## Phase 1 — Minimum verified idle loop ✅
- ✅ Title screen (Continue/New Game/Credits, procedural beacon art)
- ✅ Mosslight Hamlet with automatic Timber production into facility buffers
- ✅ Coin dues, Warehouse caps, collection (per-facility + Collect All)
- ✅ First upgrade flow; geometric cost growth
- ✅ localStorage save with schema version + corruption fallback (unit-tested)
- ✅ Offline simulation (12h cap, 50% base efficiency, negative-time safety) + summary modal
- ✅ Autosave (15s + on actions + visibilitychange/beforeunload)
- ✅ 16-step tutorial (skippable, replayable, includes real offline-sim demo)
- ✅ Debug panel (?debug=1 / Ctrl+Shift+D): time warp ×1/×10/×100, grants, offline sim, unlocks, triggers

## Phase 2 — Guild management ✅
- ✅ Recruiting workers/heroes (procedural names, traits, efficiency)
- ✅ Assignments multiply facility output (×(1+0.4·eff) per worker, slot-capped)
- ✅ Kitchen → Provisions converter; converter stall semantics
- ✅ Bottleneck alerts with recommendations (full storage, full buffers, starved
  converters, idle members, unmanned facilities, damaged caravan, intel full…)
- ✅ Guild Hall roster gates; Hireling Quarters worker capacity
- ✅ Production ledger (income/usage/net per resource) + offline-efficiency readout

## Phase 3 — Expeditions ✅
- ✅ Region map with progress bars, requirements, unlock costs
- ✅ Timed expeditions (game-time, full speed offline), party of 1–3, gear/potions
- ✅ Six policies; outcome tiers; injuries/rest; XP and leveling; story snippets
- ✅ Offline resolution + auto-repeat (research + Scout Captain)

## Phase 4 — Crafting & regions ✅
- ✅ Ironroot (Ore, Mining Camp, Smithy→Iron Gear, Caravan Post, Hirelings)
- ✅ Whisperwood (Herbs, Forager's Hut, Alchemy→Potions, Scout Lodge, Archive)
- ✅ 14-entry research tree gated by Archive level
- ✅ Lifetime-stat unlock thresholds (spending never re-locks)

## Phase 5 — Active missions ✅
- ✅ Mission engine on its own pixel canvas; offers every ~3.5 min, 45s expiry
- ✅ Beacon Ritual (timing rings → temp production buff)
- ✅ Moonstone Rush (extraction rings + wisp dodging + dash i-frames)
- ✅ Caravan Ambush (escort + aimed pulse bolts)
- ✅ Miss/Good/Perfect grading with audio/visual feedback
- ✅ Ignore/expire/Esc all auto-resolve at a neutral baseline; notifications toggle; reduced intensity

## Phase 6 — Rival guild ✅
- ✅ Moonfen unlock reveals the rival panel; Moonstone, Fen Dredger, Watchtower
- ✅ Trade/Guard/Raid resolution matrix; capped losses; outcome notes
- ✅ Four adaptive personalities (weighted model, [12%,76%] clamps, seeded, honest)
- ✅ Conceal→reveal encounter modal; history icons; W/L/T record
- ✅ Intel: history report, noisy prediction, shift detection, fake manifest
- ✅ Six offline policies incl. Scout-Led (token-consuming) and Custom (research)
- ✅ Offline rival resolution integrated into the offline summary

## Phase 7 — Prestige ✅
- ✅ Ashen Spire: Training Yard, Beacon Shrine (Moonstone+Relics→Flames)
- ✅ Ancient Beacon restoration (8 flames → 100%), fanfare
- ✅ Dawnshard preview formula; explicit confirm modal listing resets vs kept
- ✅ 10-upgrade permanent tree; post-reset acceleration (starting coin etc.)
- ✅ Gloamwild region gated behind first prestige

## Phase 8 — Polish ✅
- ✅ Pixel village: agents, caravan cart, forge sparks, cauldron bubbles, smoke,
  beacon glow, gloam vignette receding with regions, hover labels, click-to-collect
- ✅ ~24 procedural WebAudio SFX + twilight ambience; mute/volume/reduced modes
- ✅ Toasts, tab notification dots, buff pills, save indicator
- ✅ Panel hotkeys 1–9, M mute, Esc closes modals

## Verification log (actual command results)
- `npx vitest run` → **8 files, 84 tests, all passed** (sim, economy, offline,
  expeditions, rival, unlocks, prestige, save)
- `npm run build` (tsc --noEmit + vite build) → **clean**, 130 kB JS (43.6 kB gzip)
- `npx playwright test` (production build, Chromium) → **11/11 passed**, zero
  console errors asserted per test
- 17 screenshots captured to `shots/` and visually inspected (title, tutorial,
  producing guild, upgrades, offline summary incl. 12h-cap case, roster
  assignment, expedition, map, rival encounter + reveal + policy, mission offer
  + active mission, prestige ready/confirm, permanent tree, settings)

## v0.2 — post-review improvements ✅
- ✅ All six active mission types: added Dungeon Rescue (limited-vision search,
  free-with-ring, escort to the lantern), Monster Hunt (telegraphed lunges,
  HP pips), Emergency Defense (three homes, omnidirectional raiders) — region-
  gated pool, baselines for every type, screenshots verified
- ✅ Gloamwild Deep Delve: +15% rewards / +12% danger per successful delve,
  resets on prestige, deepest-delve record kept (tested)
- ✅ Accessibility/keyboard: focus-visible outlines, Y/N mission answers, "?"
  shortcut overlay, Enter on title
- ✅ Firefox added to the Playwright matrix → 22/22 e2e green on Chromium+Firefox
- ✅ Suite: 94 unit tests, clean build (141.8 kB / 47.1 kB gzip)

## Review outcome
- Adversarial probe review completed: 5 defects found, fixed, regression-tested (see TEST_PLAN §4). Pacing targets measured as PASS across 3 seeds. Final state: 88 unit tests + 11 e2e tests green.
