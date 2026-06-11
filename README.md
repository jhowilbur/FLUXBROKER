# GLOAMWARD: Idle Guild Adventure

> **Provisional working title.** "Gloamward" is a working title used for
> development only. Complete legal and storefront name clearance before any
> public release. No trademark availability is claimed.

*Build your guild. Send heroes into the twilight. Return to a stronger world.*

A desktop-first, browser-playable **idle fantasy guild-management** game. You
inherit a near-abandoned adventurers' guild in the village of Mosslight at the
edge of the Gloam — a spreading supernatural dusk. Your guild gathers, crafts,
explores, and negotiates **even while the game is closed**. Return to collect,
optimize, push back the Gloam, and eventually relight an Ancient Beacon
(prestige) for permanent Dawnshard upgrades.

**This is an idle game first** — active play boosts you, but baseline progress
never requires it, and closing the game is never punished.

---

## Quick start

```bash
npm install          # install dev dependencies
npm run dev          # development server → http://127.0.0.1:5173
npm test             # Vitest unit suite (sim, economy, offline, rival, prestige, save)
npm run build        # typecheck + production build → dist/
npm run preview      # serve the production build → http://127.0.0.1:4173
npm run e2e          # Playwright browser smoke tests (builds on preview server)
```

Requires Node 18+. No runtime dependencies; all art and audio are procedural.

## The idle loop

1. Facilities produce automatically (Lumber Camp → Timber, etc.). Output fills a
   small local buffer; full buffers keep trickling at 50% so nothing ever stops.
2. **Collect** buffers (click the facility or Collect All) → Warehouse.
3. Spend on upgrades, new facilities, recruits, research.
4. New bottlenecks appear (clear on-screen alerts with recommendations) — solve
   them with assignments, storage, automation.
5. Unlock regions: Mosslight → Ironroot Hills → Whisperwood → Moonfen Ruins →
   Ashen Spire → the Gloamwild.
6. Close the game. Come back to an **offline summary** and collect what your
   guild did while you were away (default cap 12 h, base 50% efficiency —
   improvable via research, the Archivist manager, and prestige).

## Offline progression

On return, elapsed time is computed safely (negative time rejected, capped at
12 h), and the same simulation that runs online is replayed in coarse chunks:
production (at offline efficiency), crafting, expedition completion and
auto-repeat, rival encounters resolved by your chosen **offline policy**, and
missed active missions auto-resolved at a neutral baseline. See
`OFFLINE_SIMULATION.md` for details and honest clock-manipulation limitations.

## Guild management

Recruit workers and heroes (procedural names, traits like Tireless, Keen-Eyed,
Silver-Tongued…). Assign workers to facilities to multiply output; send heroes
on timed **expeditions** with policies (Cautious → Bold, Resource/Relic/
Exploration-focused), provisions, and optional gear/potions. Hire **automation
managers** (limited slots): Guild Steward auto-collects, Quartermaster
auto-crafts, Scout Captain repeats expeditions, Caravan Master resolves rival
encounters, Warden repairs, Archivist boosts offline efficiency, Beacon Keeper
crafts Beacon Flames.

## Rival guild (unlocked at Moonfen Ruins)

The Ravenmark Compact contests your routes. Periodically both sides secretly
pick a stance — **Raid beats Trade, Trade beats Guard, Guard beats Raid**, ties
are reduced/neutral. Four rival personalities (Predator, Broker, Sentinel,
Trickster) adapt to your behavior via an honest weighted model (bounded
probabilities, seeded in tests, never reads your current pick). Spend
intelligence tokens from the Scout Lodge on history reports, noisy predictions,
shift detection, and fake manifests. Configure an **offline rival policy**
(Balanced / Defensive / Cooperative / Opportunistic / Scout-Led / Custom) so
negotiations continue while you're away. Losses are always capped — one bad
round can never end a run.

## Active missions (optional, unlocked at Whisperwood)

Short (30–90 s) top-down pixel missions offered occasionally: **Beacon Ritual**
(timing rings → temp production multiplier), **Caravan Ambush** (escort and
defend), **Dungeon Rescue** (find and free a captive in the dark, lead them
home), **Moonstone Rush** (extract nodes, dodge wisps), **Monster Hunt** (slay
the lunging Fenmaw), and **Emergency Defense** (keep the village homes
standing). Later types unlock with later regions. Ignoring or exiting a
mission auto-resolves at a small neutral baseline — never a penalty.
Notifications can be disabled; a reduced-intensity mode is available.

### Controls (missions)
| Key | Action |
|---|---|
| WASD | move |
| Mouse | aim |
| Left click / Space | action (pulse / extract / fire) |
| Shift | dash |
| E | interact |
| Esc | exit mission (safe auto-resolve) / pause |
| M | mute |

Main view is mouse-driven; number keys 1–9 jump between panels, Esc closes
modals, M mutes anywhere, **Y/N** answers a mission offer, **?** opens a
shortcut overlay, Enter starts/continues from the title screen.

## Prestige

Craft Beacon Flames at the Beacon Shrine, restore the **Ancient Beacon**, and
prestige: most progress resets, you gain **Dawnshards** for a permanent upgrade
tree (production, offline efficiency, capacity, automation slots…). A preview
shows exactly what you'll earn, what resets, and what is kept; explicit
confirmation is always required.

## Save system

Autosaves every 15 s and after meaningful actions, plus on tab hide/close.
Stored in `localStorage` with a schema version, corruption fallback, and
**export / import** (Settings panel, `GLOAM1.…` string). Reset requires
confirmation.

## Debug mode

Open with `?debug=1` in the URL or **Ctrl+Shift+D** (hidden otherwise):
grant resources, time-warp ×1/×10/×100, simulate N offline hours, unlock
regions, trigger missions/rival encounters, preview prestige, set RNG seed,
reset test state.

## Known limitations

- Balance verified via time-warp and automated simulation, not long-horizon
  human playtesting; ECONOMY_BALANCE.md lists risks.
- Clock manipulation can farm capped offline windows (no backend by design —
  see OFFLINE_SIMULATION.md).
- All 6 specified active-mission types shipped.
- After the first prestige, the Gloamwild offers **Deep Delves**: every
  successful delve goes one level deeper (+15% rewards, +12% danger per level;
  depth resets on prestige, the deepest-delve record is kept).
- Desktop-first; small screens unsupported. Keyboard support: panel hotkeys,
  Esc, M, Y/N, ?, Enter, and visible focus outlines (full focus traversal
  deferred).
- Audio is intentionally minimal procedural synthesis.

See `GAME_SPEC.md`, `ECONOMY_BALANCE.md`, `OFFLINE_SIMULATION.md`,
`DECISIONS.md`, `PROGRESS.md`, `TEST_PLAN.md` for the full picture.
