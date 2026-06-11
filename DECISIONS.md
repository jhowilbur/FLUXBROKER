# GLOAMWARD — Decisions Log

Meaningful design/technical decisions, trade-offs, and deviations from the brief.

## D1 — Stack: vanilla TypeScript + Canvas + DOM, no Phaser
The brief prefers Phaser but explicitly allows "another suitable lightweight
framework" and a Canvas fallback. Chosen: **Vite + vanilla TS**, pixel-art
village on a low-res `<canvas>` (nearest-neighbor upscaled), all panels/menus in
DOM. Rationale: an idle game is 80% UI (panels, lists, buttons, tooltips) where
DOM is strictly better than a game-engine scene graph; zero runtime dependencies
removes install/build risk; the sim stays pure TS and unit-testable in Node
without a browser. Phaser 4.x is also a new major (API churn risk). Trade-off:
we hand-roll the mission engine (~small) and input handling.

## D2 — Versions pinned to known-stable majors
Vite ^7 / Vitest ^3 rather than the newest 8/4 majors, to avoid config-API
surprises during an autonomous build. TypeScript ^5 strict.

## D3 — Collect loop via facility buffers (not direct accrual, not click-farming)
Producers fill a local buffer (120 s of output); full buffers trickle 50%
straight to storage. This gives the tutorial a real "collect Timber" beat, makes
Auto-Collect research/Guild Steward manager genuinely valuable, creates the
first visible bottleneck — while guaranteeing progress never hard-stops and no
rapid clicking is ever needed. Offline bypasses buffers entirely so closing the
game is never worse than idling on-screen.

## D4 — One sim code path for online and offline
`simTick(state, dt, opts)` is dt-scalable; offline = the same function in ≤720
coarse chunks with an efficiency multiplier (see OFFLINE_SIMULATION.md). One
path → one test surface, no online/offline drift. Trade-off: rates must be
written dt-proportional (enforced by tests with varying dt).

## D5 — Game-time timers vs efficiency-scaled rates offline
Expeditions/rest/rival cadence run at full speed offline; only production rates
are efficiency-scaled. Feels generous, avoids "my expedition didn't finish
overnight" frustration, and matches genre convention.

## D6 — Single roster, `worker | hero` kinds
One `members` array with a `kind` field instead of two systems. Workers multiply
facility output; heroes run expeditions. Keeps the assignment UI and save schema
simple; traits cover the strategic flavor. Deviation: brief lists many worker
role names — these are job labels derived from the assigned facility, not
separate classes.

## D7 — Rival outcomes capped, never run-ending
All rival losses capped (12% coin / 15% of one resource). The brief demands "no
single round should destroy the run" — caps are the simplest provable guarantee.

## D8 — Rival AI is honest by construction
Stance selection reads only: personality base weights, *past* player stances,
*past* outcomes, fake-manifest injections, and a seeded RNG. The player's
current choice is not an input (`chooseRivalStance` is called with history
only). Probability clamps [0.12, 0.76] guarantee a randomness floor and no
deterministic loop; Trickster additionally has a 25% pattern-break roll.

## D9 — Mission rollout: three first, six total (superseded)
v0.1 shipped Beacon Ritual, Moonstone Rush, Caravan Ambush per the brief's
"one polished type first, more only if stable". After the engine and e2e suite
proved stable, v0.2 added the remaining three on the same engine: Dungeon
Rescue (limited-vision search + escort), Monster Hunt (telegraphed lunges),
Emergency Defense (defend three structures). Each type is gated to a region so
they introduce themselves gradually; all share the timing-ring grading,
reduced-intensity scaling and never-punish baselines.

## D10 — Fen Dredger replaces a generic 12th facility
The brief's facility list has Watchtower etc. but no dedicated Moonstone
producer; expeditions alone made Ashen Spire pacing too RNG-dependent. Added
**Fen Dredger** (slow Moonstone producer in Moonfen) to keep tier-3 pacing
plannable. Counted within the 16-facility budget (brief's #16 Ancient Beacon is
implemented as a special progression structure, not a normal facility card).

## D11 — Managers are functional, not cosmetic
Each of the 7 managers maps to one concrete automation behavior (auto-collect,
auto-craft, auto-expedition, instant rival policy, auto-repair, offline
efficiency, auto-flame-crafting) gated by limited slots (2 + research + prestige).
Archivist's "research allocation" became +10% offline efficiency — honest about
the deviation; auto-buying research would self-solve the game.

## D12 — Prestige keeps QoL, resets power
Reset: resources, facilities, roster, regions 2+, research, managers, buffs,
runs. Kept: Dawnshards, permanent tree, settings, stats, milestones/achievements,
tutorial completion. Tutorial does not replay after prestige.

## D13 — Storage abstraction for saves
`save.ts` takes a `KVStorage` interface (localStorage in browser, in-memory map
in tests) — full save/load/migrate/corrupt-fallback coverage in Vitest without a
DOM. Export format: `GLOAM1.<base64(json)>` with schema versioning.

## D14 — Working title disclaimer
"Gloamward" treated strictly as a working title; disclaimer lives in README and
GAME_SPEC (not on screen, per brief). No trademark claims.

## D15 — Repo name vs game name
The repository is `FLUXBROKER` (a superseded earlier brief). The game inside is
Gloamward; renaming the repo is an external action left to the owner.

## D16 — Audio: tiny procedural synth, no assets
One `audio.ts` WebAudio module: oscillator/noise envelopes for ~18 SFX + a soft
twilight ambience (slow detuned sines + filtered noise). Mute/volume/reduced
persisted in settings. No external files keeps licensing clean.

## D17 — Deferred (post-MVP) items
Custom rule-builder beyond stance-weight sliders; hero equipment slots (gear is
consumed as expedition supplies instead); achievements UI beyond milestone
records; cloud/save-slot management; mobile layout; Steam/storefront concerns;
localization.

## D18 — Gloamwild Deep Delves (post-prestige depth)
The brief asks the post-prestige region for "replayable long-term progression".
Implemented as a depth counter: every non-poor Gloamwild expedition goes one
level deeper (+15% rewards, +12% difficulty per level, constants in
balance.ts). Depth resets on prestige; the deepest-delve record persists in
statistics. This creates an open-ended risk ladder without new content types.

## D19 — Push blocked by repo permissions (external)
The session's GitHub credentials are read-only for jhowilbur/FLUXBROKER (git
push 403, API "Resource not accessible by integration"). All work is committed
locally on claude/fervent-franklin-p7vqph and delivered as a git bundle in
chat; granting the Claude GitHub App write access enables direct push.
