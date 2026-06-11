# GLOAMWARD — Test Plan & Results

## 1. Automated unit tests (Vitest, `npm test`)

| Suite | Covers | Result |
|---|---|---|
| `tests/format.test.ts` | number formatting incl. spec examples and the 999,999→1.00M tier-promotion edge | ✅ 6/6 |
| `tests/economy.test.ts` | producers, dt-invariance, worker/upgrade multipliers, buffers + 50% overflow trickle, auto-collect (research OR Steward), converter recipes/stalls/output-block, storage caps, cost growth | ✅ 16/16 |
| `tests/offline.test.ts` | accumulation, 12h cap flag, negative elapsed, <60s silent path, efficiency (+research), warehouse-cap overflow accounting, offline expedition resolution, offline rival resolution with APPLIED-encounter cap, pending-encounter policy resolution, missed-mission baselines, seeded reproducibility, offline ≥ unattended-online | ✅ 12/12 |
| `tests/expedition.test.ts` | start/provision cost/validation, rationing & cartography, timer completion, rewards/XP/leveling, policy effects (cautious safety, relic focus), gear strength, auto-repeat | ✅ 9/9 |
| `tests/rival.test.ts` | full resolution matrix + ties, weight validity within [0.12,0.76], personality differences, history adaptation, fake manifest, loss caps, watchtower, prediction, all 6 offline policies, seeded reproducibility, no-cheating, no deterministic loops | ✅ 19/19 |
| `tests/unlock.test.ts` | region thresholds (lifetime-based — spending never re-locks), facility/resource visibility gating, prestige gating | ✅ 8/8 |
| `tests/prestige.test.ts` | beacon feeding, dawnshard formula + attunement, reset vs retention, no auto-prestige in sim code, permanent upgrade costs/max/post-reset application | ✅ 8/8 |
| `tests/save.test.ts` | round-trip, fresh defaults, lastActive monotonicity, corruption backup+fallback, structural validation, newer-schema protection, export/import + invalid-import errors, reset, missing-field backfill | ✅ 10/10 |

| `tests/missions.test.ts` | all 6 mission baselines non-negative; locked-resource leak guard; region-gated mission pool; Gloamwild Deep Delve (depth increments on success only, scales rewards and danger, resets on prestige, record kept) | ✅ 10/10 |

**Total: 94/94 passed** (`npx vitest run`, Node 22).

## 2. Browser smoke tests (Playwright, `npm run e2e`)

`e2e/smoke.spec.ts` against the production build (vite preview): **22/22
passed — the full 11-test suite on BOTH Chromium and Firefox** — each test
asserting **zero console errors / pageerrors**. Covered: title boot · tutorial start + auto-advance on collect ·
automatic production · collect/upgrade/save/reload persistence · offline
simulation (1h summary + 13h capped case) + collect · roster recruit/assign ·
expedition launch · region map + requirement-gated Ironroot unlock · rival
encounter stance choice + conceal/reveal + history + intel prediction + offline
policy switch · mission offer → active mission → safe Esc baseline · prestige
(feed beacon → confirm modal → reset → permanent purchase → regions re-locked) ·
settings (mute, reduced intensity, export/import round-trip, invalid import
rejection, reset confirmation) · M-key mute + number-key panel hotkeys.

## 3. Screenshots (`shots/`, visually inspected)

20 captures: title, tutorial welcome, producing guild, upgrade panel, offline
summary, roster assignment, expedition panel, region map, rival encounter,
rival reveal, rival policy panel, mission offer, active mission, prestige
ready, prestige confirm, permanent tree, settings, plus v0.2 captures of
Dungeon Rescue, Monster Hunt and Emergency Defense.

## 4. Adversarial probe findings (fresh-context QA + balance simulation)

Scripted-player simulation across 3 seeds measured: first upgrade ~1 min,
Ironroot 8.5–9.5 min, Whisperwood ~15 min, Moonfen ~30 min, Ashen Spire
60–66 min, **first prestige 102–133 min at 14 Dawnshards** — all within
GAME_SPEC §2 targets. Probes found 5 defects, **all fixed and regression-tested**:
1. Offline rival cap only limited the report, not applied encounters (180
   applied vs 40 shown) → cap now applies to application.
2. An encounter left pending blocked all offline rival play → now resolved by
   the standing policy on absence.
3. Auto-Collect required research AND the Steward, contradicting its
   description → now either suffices.
4. `formatNumber(999999)` rendered "1000K" → tier promotion added.
5. Bold expedition policy was *safer* than Balanced at high strength (injuries
   only on poor tier) → risky policies now carry a small any-tier injury risk.
   Also: Caravan-spam coin dominance nerfed (rate 0.8, growth 1.62); Sentinel's
   counter-trade adaptation raised (always-Trade exploit at 53% win rate).

## 5. Known limitations

- Balance verified by scripted simulation and time-warp, not long-horizon human
  playtesting.
- Clock manipulation can farm capped offline windows (no backend by design).
- Keyboard navigation is partial (hotkeys incl. Y/N/?, Esc, M, Enter, focus
  outlines; no full focus traversal).
- Safari/WebKit not smoke-tested (needs system libraries absent here);
  Chromium and Firefox both fully green.
- The two review subagents hit a session usage cap before writing their reports;
  their probe suites were recovered, executed, and acted on directly (above).
