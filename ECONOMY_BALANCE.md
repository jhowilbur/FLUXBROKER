# GLOAMWARD — Economy & Balance

All numbers live in `src/core/balance.ts` (single source of truth). This document
explains the formulas, the assumptions behind them, and known risks. Values shown
are the shipped defaults.

## 1. Production model

### Producers (Lumber Camp, Mining Camp, Forager's Hut, Caravan Post, Fen Dredger, Scout Lodge, Guild Hall dues)

```
rate/sec = baseRate × level × workerMult × researchMult × prestigeMult × tempBuffMult
workerMult = 1 + Σ_assigned (0.40 × efficiency × traitMod)
```

- Output of material producers accrues into a **local buffer** capped at
  `BUFFER_SECONDS = 120` seconds of current production. While full, production
  continues at `OVERFLOW_TRICKLE = 50%` directly into the Warehouse (soft, visible
  bottleneck — never a hard stop). Collecting moves buffer → Warehouse (respecting
  caps; what doesn't fit stays in the buffer).
- Offline, buffers are bypassed: production goes straight to storage at offline
  efficiency (closing the game is never worse than ignoring the screen).

| Producer | base/sec at L1 | Worker job |
|---|---|---|
| Lumber Camp (Timber) | 0.80 | Gatherer |
| Mining Camp (Ore) | 0.55 | Miner |
| Forager's Hut (Herbs) | 0.50 | Herbalist |
| Caravan Post (Coin) | 0.80 (cost growth 1.62) | Caravan Master |
| Fen Dredger (Moonstone) | 0.035 | Moon-dredger |
| Scout Lodge (Intel tokens) | 0.01 (≈1 per 100 s) | Scout |
| Guild Hall (Coin dues) | 0.25 × level | — |

### Converters (Kitchen, Smithy, Alchemy Hut, Beacon Shrine)

```
cycles/sec = baseConvRate × level × workerMult (consume inputs, emit outputs)
```

Converters stall (with a "waiting for X" alert) when inputs are missing or output
storage is full; they consume nothing while stalled.

| Converter | Recipe | base cycles/sec at L1 |
|---|---|---|
| Kitchen | 2 Timber → 1 Provision | 0.25 |
| Smithy | 3 Ore → 1 Iron Gear | 0.10 |
| Alchemy Hut | 3 Herbs → 1 Potion | 0.09 |
| Beacon Shrine | 6 Moonstone + 1 Relic → 1 Beacon Flame | 0.01 (plus manual craft button) |

## 2. Costs and scaling

- Facility upgrade cost: `cost(L→L+1) = baseCost × COST_GROWTH^L` with
  `COST_GROWTH = 1.55` (per-facility overrides allowed; Caravan Post uses 1.62 to curb coin-spam dominance). Building (L0→L1) uses
  `baseCost`.
- Recruit cost: `30 × 1.55^(recruits so far)` Coin, mildly discounted by prestige.
- Warehouse caps: `cap(tier) = tierBase × (1 + 0.75 × (warehouseLevel − 1)) × prestige/storage research`
  with tierBase: raw (Timber/Ore/Herbs) 240, Provisions 150, crafted (Gear/
  Potions) 90, magical (Moonstone/Relics) 60, Beacon Flames 12. Coin & Dawnshards
  uncapped. Intel tokens cap: `6 + 4×ScoutLodgeLevel` (+ research).

## 3. Region thresholds

See GAME_SPEC §9. Thresholds use **lifetime** stats (not current stock) so
spending never re-locks progress. After requirements are met the player pays a
one-time unlock cost (a deliberate "expedition to open the route").

## 4. Expeditions

```
strength  = Σ_heroes (3 + 1.2×level) × trainingMult × (1 + 0.25×gearEquipped)
roll      = strength / difficulty × policyRisk × (1 + 0.15×potions) × rand(0.75..1.25, seeded)
tier      = roll < 0.6 → poor · < 1.0 → fair · < 1.5 → good · ≥1.5 → great
rewards   = regionTable × tierMult (poor 0.35 / fair 1.0 / good 1.6 / great 2.4) × policy reward weights
```

Provision cost = `8 × partySize × durationMin × policyCostMod` (Rationing −20%).
Injury on poor tier (60% × policy injuryMult, Steady −30%); risky policies (injuryMult>1) also carry a small `(injuryMult−1)×6%` injury chance on ANY tier so Bold never becomes the safe choice: hero rests
for `duration × 1.5`. XP per hero = `10 × difficultyIndex × tierMult`; level-up at
`25 × 1.4^level` XP. Durations 90 s (Outskirts) → 600 s (Gloamwild depths).

## 5. Rival economy

Encounter cadence: every 240 s of game time (online prompt grace 90 s, then the
configured policy auto-resolves). Stakes scale with `caravanLevel + regionTier`,
and **all losses are capped at 12% of current Coin and 15% of any one resource**
— a single bad round can never end a run. Watchtower reduces raid losses 12%/level
(max 60%). Outcome table (player perspective, base values before scaling):

| Player \ Rival | Trade | Guard | Raid |
|---|---|---|---|
| **Trade** | both +40 Coin | **win:** +70 Coin, +5 rep | **lose:** −12% Coin (capped), caravan damage chance 25% |
| **Guard** | **lose:** wasted patrol (−10 Provisions, opportunity) | small mutual nothing (+5 Coin) | **win:** +50 Coin bounty, +2 Intel, rival cooldown |
| **Raid** | **win:** steal +60 Coin + 10% of a random rival stock (materials) | **lose:** −10% Coin fine, 1 hero injured chance 30% | both −6% Coin (attrition) |

## 6. Offline efficiency

```
offlineEff = BASE_OFFLINE_EFF (0.50)
           + 0.15 per Offline Logistics research (max 2)
           + 0.10 if Archivist manager slotted
           + 0.04 × prestige "Twilight Ledgers" level
           (+0.25 portion for Tireless workers on their facility)
clamped to ≤ 1.0; applied to production/conversion rates only.
```

Timers (expeditions, rival cadence, mission cadence) run at **full speed**
offline. Offline cap: `OFFLINE_CAP_HOURS = 12` (configurable constant). Negative
elapsed time → treated as 0 (clock safety).

## 7. Prestige formula

```
dawnshards = floor(sqrt(lifetimeCoinThisRun / 25,000))
           + 2 × (regionsUnlocked − 1)
           + 6 × beaconsRestoredThisRun
           + floor(lifetimeRelicsThisRun / 10)
× (1 + 0.10 × DawnshardGain prestige level)
```

First prestige expectation: ~5 regions + 1 beacon + ~150K lifetime coin ≈
**16–20 Dawnshards**, enough for 3–4 meaningful permanent upgrades. Permanent
upgrade costs scale `base × 1.8^level`.

## 8. Active mission rewards

Beacon Ritual: global production ×(1.25 + 0.15×perfects) for 120–240 s.
Moonstone Rush: 1 Moonstone per node (Perfect ×2, Moon-Touched +25%).
Caravan Ambush: 60–150 Coin + materials + caravan ×1.5 for 180 s.
**Ignored/expired/exited missions auto-resolve at baseline:** ~25% of a fair
active result, never negative. Mission cadence 210 s, expiry 45 s.

## 9. Balance assumptions & known risks

- Pacing tuned around the first-session targets in GAME_SPEC §2; verified with
  debug time-warp rather than full real-time runs (MVP limitation).
- Buffer-collect loop assumes auto-collect arrives by mid-game (research tier 1);
  if players miss it, the 50% trickle keeps progress acceptable.
- Raid-loss caps make the rival system safe but may make Guard slightly
  under-rewarded for very large hoards; revisit with telemetry.
- Converter chains can starve if players over-recruit gatherers late; bottleneck
  alerts + recommendations mitigate.
- Prestige formula is coin-dominated by design (coin is the universal output);
  risk: relic farming undervalued — relic term added to compensate.
- Probe-measured pacing (greedy scripted player, 3 seeds): first upgrade ~1 min, Ironroot 8.5–9.5 min, Whisperwood ~15 min, Moonfen ~30 min, Ashen Spire ~60–66 min, first prestige 102–133 min at 14 Dawnshards — within all GAME_SPEC §2 targets.
- Caravan+Lumber coin-spam was measured 5× converter builds for raw coin and was nerfed (rate 1.0→0.8, growth 1.62); converters still gate all region progression, so spam cannot finish a run.
- Always-Trade vs Sentinel won 53% of stances (with slightly negative coin EV); Sentinel's counter-trade adaptation was raised 0.5→0.8.
- Exponential 1.55 cost growth vs linear production growth forces breadth
  (new facilities/regions) over tall single-facility spam; intended.
