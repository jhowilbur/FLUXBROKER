# GLOAMWARD: IDLE GUILD ADVENTURE — Game Specification

> **Provisional working title.** "Gloamward" is a working title only. Legal and
> storefront name clearance must be completed before any public release. No
> trademark availability is claimed.

**Tagline:** Build your guild. Send heroes into the twilight. Return to a stronger world.

**Genre:** Top-down pixel-art idle guild-management adventure with optional active
missions, strategic automation, offline progression, rival-guild psychology, and a
prestige loop.

**Platform:** Desktop-first browser game (1280×720 internal 16:9 layout, DOM UI +
pixel-art canvas viewport, nearest-neighbor scaling).

---

## 1. Vision

The player inherits a nearly abandoned adventurers' guild in the village of
**Mosslight**, at the edge of a spreading supernatural dusk called the **Gloam**.
Ancient beacons that once held the dark back have gone out. The guild rebuilds,
gathers, crafts, explores, negotiates with a rival guild, restores beacons, and
finally performs a **prestige reset** (relighting an Ancient Beacon) for permanent
**Dawnshard** bonuses.

**Primary design rule: THIS IS AN IDLE GAME FIRST.** The world progresses without
the player. Active play improves efficiency and adds boosts; it is never required
for baseline progress. Closing the game is never punished.

### The three dimensions

| Dimension | Role | Systems |
|---|---|---|
| **Macro** (primary) | Systems, automation, optimization | Facilities, workers, assignments, resource chains, storage, research, regions, automation managers, prestige timing |
| **Mezzo** | Imperfect information, adaptation | Rival guild stances (Trade/Guard/Raid), four rival personalities, intelligence tokens, offline rival policies |
| **Micro** (optional) | Short active execution | 30–90s top-down missions: Beacon Ritual, Moonstone Rush, Caravan Ambush; timing rings; auto-resolve baseline when ignored |

---

## 2. Central idle loop

1. Workers and heroes perform assigned jobs automatically.
2. Producer facilities accumulate output into a local **buffer** (~2 minutes of
   production); when full, output trickles through at 50% directly to storage so
   nothing fully stops.
3. The player **collects** buffers (click facility or Collect All) — later
   automated by the Guild Steward manager / Auto-Collect research.
4. The player buys upgrades, facilities, research, recruits.
5. Production gets faster and more complex; new bottlenecks appear (visible alerts).
6. New regions unlock; expeditions run on timers and resolve automatically.
7. The player closes the game; the guild continues (offline simulation, default
   cap 12h, base 50% efficiency, improvable).
8. The player returns to an **offline summary**, collects rewards, makes decisions.
9. Beacons are restored; eventually the player **prestiges** for Dawnshards and
   permanent upgrades; the next cycle is faster and more automated.

### Session targets
- **First session (10–20 min):** understand auto-progress in <1 min, first upgrade
  in ~1 min, first recruit ~2–3 min, Kitchen + first expedition ~5–8 min, offline
  reward example shown by the tutorial, first visible bottleneck, Ironroot Hills
  unlock reachable, clear reason to return.
- **Return session (2–10 min):** offline summary → collect → review expeditions →
  spend → adjust assignments/policies → optionally one active mission.
- **First prestige:** reachable in a few hours of mixed active/offline play
  (verifiable in minutes via debug time-warp).

---

## 3. Resources

Resources are revealed progressively (hidden until first relevant unlock/gain).

| Tier | Resource | Source | Used for |
|---|---|---|---|
| 1 | **Coin** | Guild Hall dues, Caravan Post, expeditions, Trade | recruits, buildings, research |
| 1 | **Timber** | Lumber Camp | early buildings/upgrades, Kitchen input, repairs |
| 1 | **Provisions** | Kitchen (from Timber-supported foraging) | expeditions, longer operations |
| 2 | **Ore** | Mining Camp (Ironroot Hills) | Smithy |
| 2 | **Herbs** | Forager's Hut (Whisperwood) | Alchemy Hut |
| 2 | **Iron Gear** | Smithy (3 Ore → 1) | expedition strength, unlock gates |
| 2 | **Potions** | Alchemy Hut (3 Herbs → 1) | expedition success, mission rewards |
| 3 | **Moonstone** | Moonfen expeditions, Moonstone Rush mission, Fen Dredger | advanced facilities, intel upgrades, Beacon Flames |
| 3 | **Relics** | expeditions, monster hunts | rare research, Beacon Flames |
| 3 | **Beacon Flames** | Beacon Shrine (Moonstone + Relics) | Ancient Beacon restoration → prestige |
| P | **Dawnshards** | Prestige reset | permanent upgrade tree (kept across resets) |

Storage: the Warehouse caps tiers 1–3 (Coin and Dawnshards are uncapped).
Overflow is alerted and (offline) reported as losses.

Number formatting: `1,250` → `12.4K` → `3.2M` → `1.08B` → `12.7T` (K/M/B/T/Qa/Qi).

---

## 4. Facilities (16)

| # | Facility | Region | Role |
|---|---|---|---|
| 1 | Guild Hall | Mosslight | hub; recruit capacity, assignment slots, region tier gates, small Coin dues |
| 2 | Warehouse | Mosslight | storage caps, offline accumulation capacity |
| 3 | Lumber Camp | Mosslight | auto Timber |
| 4 | Kitchen | Mosslight | Timber → Provisions converter |
| 5 | Mining Camp | Ironroot | auto Ore |
| 6 | Smithy | Ironroot | Ore → Iron Gear converter |
| 7 | Caravan Post | Ironroot | auto Coin; rival exposure; benefits from Guard |
| 8 | Forager's Hut | Whisperwood | auto Herbs |
| 9 | Alchemy Hut | Whisperwood | Herbs → Potions converter |
| 10 | Scout Lodge | Whisperwood | intelligence tokens (capped), map info, rival analysis |
| 11 | Watchtower | Moonfen | reduces Raid losses, protects caravans |
| 12 | Fen Dredger | Moonfen | slow auto Moonstone |
| 13 | Training Yard | Ashen Spire | hero strength multiplier, mission bonuses |
| 14 | Hireling Quarters | Ironroot | worker capacity |
| 15 | Research Archive | Whisperwood | unlocks research tree |
| 16 | Beacon Shrine | Ashen Spire | Moonstone+Relics → Beacon Flames |
| — | Ancient Beacon | Ashen Spire | consume Beacon Flames → restoration % → prestige |

Every facility card shows: level, current output/effect, upgrade cost, active
state, missing-input/bottleneck state, assigned workers. Facilities animate in the
village view (forge sparks, cauldron bubbles, beacon glow, walking workers,
caravan on the road).

---

## 5. Guild members and assignments

Single roster of **members**: `kind: worker | hero`.

- **Workers** are assigned to facilities; each assigned worker multiplies that
  facility's output (`+40% × efficiency` each, slot-capped by facility).
- **Heroes** go on expeditions, or train (idle heroes slowly heal/rest).

Each member has: procedural name, role, level, XP, efficiency (0.85–1.30), one
trait, status (idle / working / expedition / resting), small procedural portrait.

Traits: **Tireless** (+25% offline contribution), **Keen-Eyed** (+20% scouting/
expedition loot), **Stalwart** (+20% Guard outcomes), **Silver-Tongued** (+20%
Trade outcomes), **Daring** (+20% Raid outcomes), **Quick-Handed** (+20% crafting),
**Moon-Touched** (+25% Moonstone yield), **Steady** (−30% injury/downtime),
**Lucky** (+8% bonus-loot chance).

Capacity: Guild Hall gates total roster; Hireling Quarters adds worker slots.
Recruiting costs Coin (scaling); recruits are generated procedurally with a
role-weighted trait roll.

---

## 6. Expeditions

Player selects region → assigns 1–3 heroes → picks a policy → pays Provisions
(and optional Iron Gear / Potions per hero) → expedition runs on a game-time timer
→ result summary (also offline).

- **Strength** = Σ hero level-power × training multiplier × gear bonus; potions
  add outcome-roll bonus.
- **Outcome tiers** (poor / fair / good / great) from strength vs region
  difficulty + seeded roll; rewards scale by tier; injuries cause timed "resting"
  on poor outcomes (Cautious policy prevents most).
- **Policies:** Cautious, Balanced, Bold, Resource-Focused, Relic-Focused,
  Exploration-Focused (reward/risk/region-progress weighting).
- Expeditions add **region progress** (gates some unlocks, shown on map).
- **Auto-repeat** via research + Scout Captain manager; expeditions continue and
  chain offline if Provisions allow. Expeditions never block other production.

---

## 7. Rival guild (Mezzo) — unlocked at Moonfen Ruins

The **Ravenmark Compact** contests the frontier. Encounters occur every ~4 min of
game time. Player picks a stance (or an offline/auto policy resolves it).

**Resolution:** Raid > Trade > Guard > Raid. Matching stances → reduced/neutral
outcome, clearly explained.

Outcomes are proportional and capped (no run-ending loss): mutual trade coin,
trade windfalls, raid steals (Watchtower-reduced), defensive bounties + intel,
wasted patrols, mutual raid attrition, caravan damage (repairable; Warden
auto-repairs).

**Personalities:** Predator (raids into repeated Trade, punishes weakness),
Broker (prefers profitable Trade, adapts fast after losses), Sentinel (guards
after losses, defensive near milestones), Trickster (deliberately breaks
patterns). AI = transparent weighted-choice model: personality base weights +
player-history counters + outcome reactions + late-stage modifier, clamped to
[12%, 76%] with a randomness floor, seeded for tests, **never reads the player's
current secret pick** (no cheating).

**Intelligence tokens** (Scout Lodge): history reports, noisy prediction,
aggression/caution shift detection, fake caravan manifest (injects fake Trade
signals into the rival's model of you), improved offline Scout-Led policy.
Exact probabilities are never shown during normal play.

**Offline policies:** Balanced, Defensive, Cooperative, Opportunistic, Scout-Led
(consumes tokens), Custom (weight sliders; research unlock). Offline summary
reports encounters, both sides' choices, W/L/T, coin/resources won or lost,
and notable rival behavior shifts.

---

## 8. Active missions (Micro) — optional, unlocked at Whisperwood

Offered every ~3.5 min online (toggleable notifications), expire in 45 s; expired
or ignored missions **auto-resolve at a neutral baseline** (small reward, never a
penalty, never a softlock). 30–90 s each. Reduced-intensity mode: larger/slower
timing rings, slower hazards, lower hazard count.

Controls: WASD move, mouse aim, Left click/Space action, Shift dash, E interact,
Esc exit (auto-resolves at baseline), M mute.

Timing rings: shrinking ring; press in window → **Miss / Good / Perfect** with
clear visual+audio feedback; baseline forgiving, Perfect noticeably better.

| Mission | Play | Reward |
|---|---|---|
| **Beacon Ritual** | activate 5 ritual nodes with timing rings | temp global production multiplier (scales with Good/Perfect) |
| **Moonstone Rush** | extract glowing nodes (timing ring) while dodging gloam wisps | Moonstone |
| **Caravan Ambush** | escort cart; fire pulse bolts at raiders; dash through gaps | Coin + materials + temp caravan bonus |

| **Dungeon Rescue** | find the captive in dark ruins (limited vision), free them with a timing ring, lead them to the lantern | Iron Gear + Relics; one resting member recovers instantly |
| **Monster Hunt** | duel the Fenmaw — it telegraphs, then lunges; dash through and shoot | Relics + crafting materials + hero XP |
| **Emergency Defense** | raiders converge on three village homes; hold the lane | Coin per home saved, caravan repair + Militia Watch buff, resting members recover 2× |

Rescue is available from Whisperwood; Rush and Hunt join at Moonfen; Defense at
the Ashen Spire.

---

## 9. Regions

| # | Region | Unlock requirement | Introduces |
|---|---|---|---|
| 1 | **Mosslight Hamlet** | start | Guild Hall, Warehouse, Lumber Camp, Kitchen, Coin/Timber/Provisions, recruiting, first expedition, offline rewards |
| 2 | **Ironroot Hills** | Guild Hall L2 + 300 lifetime Timber, cost 100 Coin + 150 Timber | Ore, Mining Camp, Smithy, Iron Gear, Caravan Post, Hireling Quarters, storage pressure |
| 3 | **Whisperwood** | 12 lifetime Iron Gear, cost 250 Coin + 8 Iron Gear | Herbs, Forager's Hut, Alchemy Hut, Potions, Scout Lodge, Research Archive, active missions, expedition policies |
| 4 | **Moonfen Ruins** | Scout Lodge built + 35% Whisperwood progress, cost 600 Coin + 10 Potions | Moonstone, Fen Dredger, Watchtower, rival guild, intel, offline rival policies |
| 5 | **Ashen Spire** | 40 lifetime Moonstone, cost 2,500 Coin + 30 Moonstone | Beacon Shrine, Beacon Flames, Training Yard, advanced research, prestige path |
| 6 | **The Gloamwild** | restore first Ancient Beacon (prestige ≥ 1) | Dawnshard tree, Deep Delves (each success: +15% rewards, +12% danger, deeper), post-prestige loop |

The region map shows locked silhouettes under Gloam fog, progress bars, beacon
states; the Gloam visually recedes as regions unlock.

---

## 10. Research, automation, prestige

**Research Archive** (resource-cost entries, tiered by Archive level): Auto-Collect,
Offline Logistics I/II (+offline efficiency), Cartography (expedition speed),
Rationing (provision cost), Sharp Tools / Bellows / Distillation (production),
Signal Codes (intel), Watch Rotations (raid losses), Auto-Expedition, Auto-Craft,
Custom Policy, Manager Slot.

**Automation managers** (hire with Coin, limited slots: 2 base, +1 research, +1
prestige): Guild Steward (auto-collect), Quartermaster (auto-craft with reserve
buffers), Scout Captain (auto-repeat expeditions), Caravan Master (instant policy
resolution of rival encounters), Warden (auto-repair), Archivist (+10% offline
efficiency), Beacon Keeper (auto-craft Beacon Flames above reserves).

**Prestige:** Restoring the Ancient Beacon (consuming Beacon Flames to 100%)
unlocks prestige. Preview shows exact Dawnshards
(`floor(sqrt(lifetimeCoin/25,000)) + 2×(regions−1) + 6×beacons + relic bonus`).
Explicit confirmation required; clearly lists what resets (resources, facility
levels, roster, regions 2+, research, managers, active runs) and what is kept
(Dawnshards, permanent upgrades, settings, statistics, achievements/milestone
records, tutorial completion). Permanent tree (10 upgrades): production, offline
efficiency, starting Coin, worker/hero capacity, expedition speed, Moonstone
yield, cheaper facilities, intel storage, manager slot, Dawnshard gain.

---

## 11. UI surfaces

Title (Continue / New Game / Settings / Credits) · Main guild view (animated
village canvas + resource bar + milestone tracker + alerts + save indicator) ·
Build panel · Roster panel · Expedition panel · Region map · Rival panel ·
Research panel · Automation panel · Prestige panel · Statistics · Settings
(mute, volume, reduced intensity, notifications, autosave, export/import/reset) ·
Offline summary modal · Tutorial overlay (18 steps, skippable, replayable) ·
Debug panel (URL `?debug=1` or Ctrl+Shift+D; hidden otherwise).

Bottleneck alerts: warehouse full, buffers full, converter starved, expedition
blocked (provisions/heroes), idle workers, intel storage full, caravan
underprotected, damaged facilities, beacon stalled, and more — each with a
recommendation line.

## 12. Scope boundaries

No online multiplayer, backend, accounts, external APIs, microtransactions,
real-money anything, NFT/blockchain, copyrighted assets, or external art/audio
files. All sprites and sounds are procedural and original.
