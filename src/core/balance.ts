// ============================================================================
// GLOAMWARD — central balance / tuning constants.
// Every number that shapes pacing or economy lives here (see ECONOMY_BALANCE.md).
// ============================================================================
import type {
  ExpeditionPolicyId, FacilityId, OfflinePolicyId, OutcomeTier, RegionId,
  ResourceId, RivalPersonality, Stance, TraitId,
} from "./types";

export const SCHEMA_VERSION = 1;

// ---- timing ----------------------------------------------------------------
export const TICK_SECONDS = 0.25;          // online sim tick
export const AUTOSAVE_SECONDS = 15;
export const OFFLINE_CAP_HOURS = 12;
export const OFFLINE_MIN_SECONDS = 60;     // below this, apply silently
export const OFFLINE_MAX_CHUNKS = 720;
export const OFFLINE_CHUNK_TARGET = 30;    // seconds per chunk target
export const BASE_OFFLINE_EFF = 0.5;

// ---- buffers ---------------------------------------------------------------
export const BUFFER_SECONDS = 120;         // producer local buffer = 120s of output
export const OVERFLOW_TRICKLE = 0.5;       // full buffer → 50% direct to storage

// ---- resources -------------------------------------------------------------
export interface ResourceMeta {
  name: string; icon: string; tier: 1 | 2 | 3; capBase: number | null; color: string;
}
export const RESOURCES: Record<ResourceId, ResourceMeta> = {
  coin:       { name: "Coin",         icon: "◉", tier: 1, capBase: null, color: "#e8c558" },
  timber:     { name: "Timber",       icon: "𝍌", tier: 1, capBase: 240,  color: "#b07a4a" },
  provisions: { name: "Provisions",   icon: "🍞", tier: 1, capBase: 150, color: "#d8a05a" },
  ore:        { name: "Ore",          icon: "⛏", tier: 2, capBase: 240,  color: "#9aa7b8" },
  herbs:      { name: "Herbs",        icon: "❧", tier: 2, capBase: 240,  color: "#7fc06a" },
  irongear:   { name: "Iron Gear",    icon: "⚙", tier: 2, capBase: 90,   color: "#c8d2e0" },
  potions:    { name: "Potions",      icon: "⚗", tier: 2, capBase: 90,   color: "#c879e8" },
  moonstone:  { name: "Moonstone",    icon: "☾", tier: 3, capBase: 60,   color: "#8fd8ff" },
  relics:     { name: "Relics",       icon: "♜", tier: 3, capBase: 60,   color: "#e8a0c8" },
  beaconflame:{ name: "Beacon Flame", icon: "🔥", tier: 3, capBase: 12,  color: "#ffb84d" },
};
export const RESOURCE_ORDER: ResourceId[] = [
  "coin","timber","provisions","ore","herbs","irongear","potions","moonstone","relics","beaconflame",
];

export const WAREHOUSE_CAP_GROWTH = 0.75;  // +75% of base per warehouse level past 1
export const COST_GROWTH = 1.55;           // facility upgrade cost growth

// ---- facilities ------------------------------------------------------------
export interface ConverterDef { inputs: Partial<Record<ResourceId, number>>; output: ResourceId; outQty: number; rate: number; }
export interface FacilityDef {
  id: FacilityId; name: string; desc: string; region: RegionId;
  baseCost: Partial<Record<ResourceId, number>>;
  costGrowth?: number;
  maxLevel: number;
  produces?: { resource: ResourceId; rate: number };  // per sec at L1, scales ×level
  converter?: ConverterDef;                            // rate = cycles/sec at L1
  workerSlots: number;       // assignable worker slots per facility (×level capped at slotsMax)
  slotsMax: number;
  startLevel?: number;
  special?: "warehouse" | "guildhall" | "hirelings" | "scout" | "watchtower" | "training" | "archive" | "shrine";
}

export const FACILITIES: Record<FacilityId, FacilityDef> = {
  guildhall: {
    id: "guildhall", name: "Guild Hall", region: "mosslight",
    desc: "Heart of the guild. Each level adds roster capacity, collects dues, and opens new region tiers.",
    baseCost: { timber: 60, coin: 40 }, maxLevel: 12, workerSlots: 0, slotsMax: 0,
    produces: { resource: "coin", rate: 0.25 }, startLevel: 1, special: "guildhall",
  },
  warehouse: {
    id: "warehouse", name: "Warehouse", region: "mosslight",
    desc: "Raises storage caps for all materials and what can pile up while you are away.",
    baseCost: { timber: 30 }, maxLevel: 15, workerSlots: 0, slotsMax: 0, startLevel: 1, special: "warehouse",
  },
  lumbercamp: {
    id: "lumbercamp", name: "Lumber Camp", region: "mosslight",
    desc: "Fells Gloam-pale pines. Produces Timber automatically.",
    baseCost: { coin: 15 }, maxLevel: 15, produces: { resource: "timber", rate: 0.8 },
    workerSlots: 1, slotsMax: 4, startLevel: 1,
  },
  kitchen: {
    id: "kitchen", name: "Kitchen", region: "mosslight",
    desc: "Turns Timber-fired stores into Provisions for expeditions.",
    baseCost: { timber: 40, coin: 20 }, maxLevel: 12,
    converter: { inputs: { timber: 2 }, output: "provisions", outQty: 1, rate: 0.25 },
    workerSlots: 1, slotsMax: 3,
  },
  miningcamp: {
    id: "miningcamp", name: "Mining Camp", region: "ironroot",
    desc: "Digs iron-rich Ore from the Ironroot Hills.",
    baseCost: { timber: 80, coin: 60 }, maxLevel: 15, produces: { resource: "ore", rate: 0.55 },
    workerSlots: 1, slotsMax: 4,
  },
  smithy: {
    id: "smithy", name: "Smithy", region: "ironroot",
    desc: "Hammers Ore into Iron Gear. Sparks fly late into the dusk.",
    baseCost: { timber: 60, ore: 40, coin: 50 }, maxLevel: 12,
    converter: { inputs: { ore: 3 }, output: "irongear", outQty: 1, rate: 0.1 },
    workerSlots: 1, slotsMax: 3,
  },
  caravanpost: {
    id: "caravanpost", name: "Caravan Post", region: "ironroot",
    desc: "Runs trade carts along the dusk roads. Earns Coin; rivals notice.",
    baseCost: { timber: 100, coin: 80 }, costGrowth: 1.62, maxLevel: 12,
    produces: { resource: "coin", rate: 0.8 },
    workerSlots: 1, slotsMax: 3,
  },
  hirelings: {
    id: "hirelings", name: "Hireling Quarters", region: "ironroot",
    desc: "Bunks and board. Each level houses two more workers.",
    baseCost: { timber: 120, coin: 60 }, maxLevel: 10, workerSlots: 0, slotsMax: 0, special: "hirelings",
  },
  foragershut: {
    id: "foragershut", name: "Forager's Hut", region: "whisperwood",
    desc: "Gathers pale Herbs beneath the whispering boughs.",
    baseCost: { timber: 140, coin: 100 }, maxLevel: 15, produces: { resource: "herbs", rate: 0.5 },
    workerSlots: 1, slotsMax: 4,
  },
  alchemyhut: {
    id: "alchemyhut", name: "Alchemy Hut", region: "whisperwood",
    desc: "Brews Herbs into Potions over a teal flame.",
    baseCost: { timber: 120, herbs: 30, coin: 120 }, maxLevel: 12,
    converter: { inputs: { herbs: 3 }, output: "potions", outQty: 1, rate: 0.09 },
    workerSlots: 1, slotsMax: 3,
  },
  scoutlodge: {
    id: "scoutlodge", name: "Scout Lodge", region: "whisperwood",
    desc: "Scouts chart the Gloam and watch the rivals. Generates Intel tokens.",
    baseCost: { timber: 150, irongear: 6, coin: 150 }, maxLevel: 10,
    produces: { resource: "coin", rate: 0 }, // intel handled specially
    workerSlots: 1, slotsMax: 2, special: "scout",
  },
  archive: {
    id: "archive", name: "Research Archive", region: "whisperwood",
    desc: "Dusty shelves of guild lore. Unlocks research; higher levels open deeper tiers.",
    baseCost: { timber: 180, coin: 200 }, maxLevel: 3, workerSlots: 0, slotsMax: 0, special: "archive",
  },
  watchtower: {
    id: "watchtower", name: "Watchtower", region: "moonfen",
    desc: "Lantern-lit tower. Each level cuts Raid losses by 12% (max 60%).",
    baseCost: { timber: 200, irongear: 10, coin: 250 }, maxLevel: 5, workerSlots: 0, slotsMax: 0, special: "watchtower",
  },
  fendredger: {
    id: "fendredger", name: "Fen Dredger", region: "moonfen",
    desc: "Dredges glimmering Moonstone from the drowned ruins.",
    baseCost: { irongear: 12, coin: 400 }, maxLevel: 10, produces: { resource: "moonstone", rate: 0.035 },
    workerSlots: 1, slotsMax: 2,
  },
  trainingyard: {
    id: "trainingyard", name: "Training Yard", region: "ashenspire",
    desc: "Drills heroes. +10% expedition strength per level.",
    baseCost: { timber: 300, irongear: 20, coin: 600 }, maxLevel: 8, workerSlots: 0, slotsMax: 0, special: "training",
  },
  beaconshrine: {
    id: "beaconshrine", name: "Beacon Shrine", region: "ashenspire",
    desc: "Fuses Moonstone and Relics into Beacon Flames.",
    baseCost: { moonstone: 20, coin: 800 }, maxLevel: 6,
    converter: { inputs: { moonstone: 6, relics: 1 }, output: "beaconflame", outQty: 1, rate: 0.01 },
    workerSlots: 1, slotsMax: 2, special: "shrine",
  },
};

export const WORKER_BONUS = 0.4;            // each assigned worker: +40% × efficiency × trait
export const GUILDHALL_ROSTER_PER_LEVEL = 3; // total roster cap = 2 + 3×GH level
export const ROSTER_BASE = 2;
export const HIRELING_WORKERS_PER_LEVEL = 2;
export const RECRUIT_BASE_COST = 30;
export const RECRUIT_COST_GROWTH = 1.55;
export const HERO_RECRUIT_MULT = 2.0;       // heroes cost 2× a worker
export const TRAINING_STRENGTH_PER_LEVEL = 0.10;
export const WATCHTOWER_RAID_REDUCTION = 0.12; // per level, max 5 levels

// intel
export const INTEL_BASE_RATE = 0.01;        // per sec per scout lodge level
export const INTEL_CAP_BASE = 6;
export const INTEL_CAP_PER_LEVEL = 4;
export const INTEL_COSTS = { history: 1, prediction: 2, shift: 2, manifest: 3 };

// ---- traits ----------------------------------------------------------------
export interface TraitDef { id: TraitId; name: string; desc: string }
export const TRAITS: Record<TraitId, TraitDef> = {
  tireless:      { id: "tireless",      name: "Tireless",       desc: "+25% contribution while you are offline" },
  keeneyed:      { id: "keeneyed",      name: "Keen-Eyed",      desc: "+20% expedition loot and scouting" },
  stalwart:      { id: "stalwart",      name: "Stalwart",       desc: "+20% Guard outcome value" },
  silvertongued: { id: "silvertongued", name: "Silver-Tongued", desc: "+20% Trade outcome value" },
  daring:        { id: "daring",        name: "Daring",         desc: "+20% Raid outcome value" },
  quickhanded:   { id: "quickhanded",   name: "Quick-Handed",   desc: "+20% crafting speed" },
  moontouched:   { id: "moontouched",   name: "Moon-Touched",   desc: "+25% Moonstone yield" },
  steady:        { id: "steady",        name: "Steady",         desc: "−30% injury and downtime" },
  lucky:         { id: "lucky",         name: "Lucky",          desc: "8% chance of bonus loot" },
};
export const TRAIT_LIST = Object.keys(TRAITS) as TraitId[];

// ---- regions ---------------------------------------------------------------
export interface RegionDef {
  id: RegionId; name: string; blurb: string;
  requirement: string; // human readable
  unlockCost: Partial<Record<ResourceId, number>>;
  difficulty: number;          // expedition difficulty index
  expedition: {
    name: string; duration: number; provisionCost: number;
    rewards: Partial<Record<ResourceId, number>>; // at "fair" tier
    progressPer: number;       // region progress % per expedition (fair tier)
    xp: number;
  };
}
export const REGIONS: Record<RegionId, RegionDef> = {
  mosslight: {
    id: "mosslight", name: "Mosslight Hamlet",
    blurb: "Your home village. Lantern-lit, half asleep, still hopeful.",
    requirement: "Available from the start", unlockCost: {}, difficulty: 4,
    expedition: { name: "Patrol the Outskirts", duration: 90, provisionCost: 10,
      rewards: { coin: 40, timber: 20 }, progressPer: 12, xp: 10 },
  },
  ironroot: {
    id: "ironroot", name: "Ironroot Hills",
    blurb: "Bare ridges veined with iron. The mines wait in the dusk.",
    requirement: "Guild Hall Lv 2 and 300 lifetime Timber",
    unlockCost: { coin: 100, timber: 150 }, difficulty: 8,
    expedition: { name: "Survey the Old Mines", duration: 150, provisionCost: 16,
      rewards: { coin: 70, ore: 25, relics: 0.3 }, progressPer: 10, xp: 16 },
  },
  whisperwood: {
    id: "whisperwood", name: "Whisperwood",
    blurb: "A forest that murmurs back. Herbs glow faintly along the paths.",
    requirement: "Craft 12 lifetime Iron Gear",
    unlockCost: { coin: 250, irongear: 8 }, difficulty: 13,
    expedition: { name: "Walk the Murmuring Paths", duration: 210, provisionCost: 24,
      rewards: { coin: 110, herbs: 30, relics: 0.6 }, progressPer: 9, xp: 24 },
  },
  moonfen: {
    id: "moonfen", name: "Moonfen Ruins",
    blurb: "Drowned halls where Moonstone gleams — and the Ravenmark watches.",
    requirement: "Build the Scout Lodge and reach 35% Whisperwood progress",
    unlockCost: { coin: 600, potions: 10 }, difficulty: 20,
    expedition: { name: "Dredge the Sunken Vaults", duration: 300, provisionCost: 36,
      rewards: { coin: 180, moonstone: 6, relics: 1 }, progressPer: 8, xp: 36 },
  },
  ashenspire: {
    id: "ashenspire", name: "Ashen Spire",
    blurb: "The dead beacon-tower. Its cold lantern crowns the storm clouds.",
    requirement: "Gather 40 lifetime Moonstone",
    unlockCost: { coin: 2500, moonstone: 30 }, difficulty: 30,
    expedition: { name: "Climb the Ashen Stair", duration: 420, provisionCost: 50,
      rewards: { coin: 320, moonstone: 9, relics: 2 }, progressPer: 7, xp: 50 },
  },
  gloamwild: {
    id: "gloamwild", name: "The Gloamwild",
    blurb: "Beyond every map. The dusk itself, alive and listening.",
    requirement: "Restore an Ancient Beacon (prestige once)",
    unlockCost: { coin: 5000 }, difficulty: 45,
    expedition: { name: "Delve the Living Dusk", duration: 600, provisionCost: 70,
      rewards: { coin: 700, moonstone: 16, relics: 4 }, progressPer: 6, xp: 80 },
  },
};
export const REGION_ORDER: RegionId[] = ["mosslight","ironroot","whisperwood","moonfen","ashenspire","gloamwild"];

// ---- expeditions -----------------------------------------------------------
export const PARTY_MAX = 3;
export const HERO_BASE_POWER = 3;
export const HERO_POWER_PER_LEVEL = 1.2;
export const GEAR_STRENGTH_BONUS = 0.25;   // per gear equipped (1/hero max)
export const POTION_ROLL_BONUS = 0.15;     // per potion (1/hero max)
export const XP_LEVEL_BASE = 25;
export const XP_LEVEL_GROWTH = 1.4;
export const INJURY_CHANCE_POOR = 0.6;
export const REST_MULT = 1.5;              // rest time = duration × this
export const TIER_MULT: Record<OutcomeTier, number> = { poor: 0.35, fair: 1.0, good: 1.6, great: 2.4 };
export const TIER_THRESHOLDS = { fair: 0.6, good: 1.0, great: 1.5 }; // roll boundaries

export interface ExpeditionPolicyDef {
  id: ExpeditionPolicyId; name: string; desc: string;
  risk: number;       // multiplies roll (higher = better tiers)
  rewardMult: number; // multiplies rewards
  injuryMult: number; // multiplies injury chance
  costMult: number;   // provisions
  progressMult: number;
  relicMult: number;
  resourceMult: number; // non-coin material rewards
}
export const EXP_POLICIES: Record<ExpeditionPolicyId, ExpeditionPolicyDef> = {
  cautious:    { id: "cautious",    name: "Cautious",            desc: "Safe and slow. Few injuries, smaller hauls.",      risk: 0.9,  rewardMult: 0.8, injuryMult: 0.2, costMult: 1.0, progressMult: 0.8, relicMult: 1, resourceMult: 1 },
  balanced:    { id: "balanced",    name: "Balanced",            desc: "A sensible middle road.",                          risk: 1.0,  rewardMult: 1.0, injuryMult: 1.0, costMult: 1.0, progressMult: 1.0, relicMult: 1, resourceMult: 1 },
  bold:        { id: "bold",        name: "Bold",                desc: "Push deeper. Better tiers, more injuries.",        risk: 1.2,  rewardMult: 1.15, injuryMult: 1.8, costMult: 1.1, progressMult: 1.1, relicMult: 1, resourceMult: 1 },
  resource:    { id: "resource",    name: "Resource-Focused",    desc: "Haul materials home over glory.",                  risk: 0.95, rewardMult: 1.0, injuryMult: 1.0, costMult: 1.0, progressMult: 0.7, relicMult: 0.5, resourceMult: 1.5 },
  relic:       { id: "relic",       name: "Relic-Focused",       desc: "Comb the ruins for Relics.",                       risk: 1.0,  rewardMult: 0.9, injuryMult: 1.2, costMult: 1.1, progressMult: 0.8, relicMult: 2.2, resourceMult: 0.7 },
  exploration: { id: "exploration", name: "Exploration-Focused", desc: "Chart ground; rewards are secondary.",             risk: 1.0,  rewardMult: 0.7, injuryMult: 1.0, costMult: 1.0, progressMult: 1.8, relicMult: 0.8, resourceMult: 0.8 },
};

// ---- rival -----------------------------------------------------------------
export const RIVAL_INTERVAL = 240;          // game seconds between encounters
export const RIVAL_GRACE = 90;              // online seconds before policy auto-resolve
export const RIVAL_OFFLINE_MAX = 40;        // max encounters per absence
export const RIVAL_PROB_MIN = 0.12;
export const RIVAL_PROB_MAX = 0.76;
export const RIVAL_HISTORY_WINDOW = 5;
export const RIVAL_LOG_CAP = 30;
export const RIVAL_LOSS_COIN_CAP = 0.12;    // max fraction of coin lost in one round
export const RIVAL_LOSS_RES_CAP = 0.15;     // max fraction of one resource stolen
export const TRICKSTER_BREAK = 0.25;

export const RIVAL_BASE_WEIGHTS: Record<RivalPersonality, Record<Stance, number>> = {
  predator:  { trade: 0.20, guard: 0.25, raid: 0.55 },
  broker:    { trade: 0.55, guard: 0.25, raid: 0.20 },
  sentinel:  { trade: 0.25, guard: 0.55, raid: 0.20 },
  trickster: { trade: 0.34, guard: 0.33, raid: 0.33 },
};
export const RIVAL_NAMES: Record<RivalPersonality, string> = {
  predator: "Vex of the Ravenmark", broker: "Mara Coinwhisper",
  sentinel: "Warden Ashgrave", trickster: "The Pale Jester",
};
export const RIVAL_ADAPT = 0.5;             // strength of counter-adaptation to player history
export const RIVAL_OUTCOME_SHIFT = 0.15;    // reaction to last outcome
export const RIVAL_LATE_SENSITIVITY = 0.3;  // extra adaptation per (regions unlocked − 4)

// base outcome values (scaled by stakes = 1 + 0.25×caravanLevel + 0.5×(regionsUnlocked−4))
export const RIVAL_OUTCOMES = {
  tradeTrade:  { coin: 40,  note: "Fair exchange on the dusk road — both guilds profit." },
  tradeGuard:  { coin: 70,  note: "Their patrols waited for raiders that never came; your caravans traded freely." },
  tradeRaid:   { coinLossFrac: 0.12, damageChance: 0.25, note: "Ambush! Your trade caravan was hit." },
  guardTrade:  { provisionsLoss: 10, note: "Your guards watched empty roads while they traded elsewhere." },
  guardGuard:  { coin: 5,   note: "Two wary guilds, nothing ventured." },
  guardRaid:   { coin: 50, intel: 2, note: "Their raiders walked into your lanterns. Bounty claimed." },
  raidTrade:   { coin: 60, stealFrac: 0.10, note: "Your riders took their shipment in the fog." },
  raidGuard:   { coinLossFrac: 0.10, injuryChance: 0.3, note: "Their watch was ready. Your riders fled with losses." },
  raidRaid:    { coinLossFrac: 0.06, note: "Raiders met raiders in the dark; both sides bled." },
};

export interface OfflinePolicyDef { id: OfflinePolicyId; name: string; desc: string; unlock?: string }
export const OFFLINE_POLICIES: Record<OfflinePolicyId, OfflinePolicyDef> = {
  balanced:      { id: "balanced",      name: "Balanced",      desc: "Rotate stances with mild adaptation to recent results." },
  defensive:     { id: "defensive",     name: "Defensive",     desc: "Prefer Guard, doubly so after recent rival Raids." },
  cooperative:   { id: "cooperative",   name: "Cooperative",   desc: "Prefer Trade unless rival aggression rises." },
  opportunistic: { id: "opportunistic", name: "Opportunistic", desc: "Prefer Raid after repeated rival Trade behavior." },
  scoutled:      { id: "scoutled",      name: "Scout-Led",     desc: "Spend 1 Intel per encounter to counter the rival's likely stance." },
  custom:        { id: "custom",        name: "Custom",        desc: "Your own stance weights.", unlock: "research:custompolicy" },
};

// ---- missions --------------------------------------------------------------
export const MISSION_INTERVAL = 210;        // game seconds between offers
export const MISSION_EXPIRY = 45;
export const MISSION_OFFLINE_MAX = 8;       // baseline auto-resolves counted per absence
export const MISSION_BASELINE_FRAC = 0.25;  // baseline = 25% of a fair active result
export const RITUAL_BUFF_BASE = 1.25;
export const RITUAL_BUFF_PER_PERFECT = 0.15;
export const RITUAL_BUFF_DURATION = 150;    // +30s per perfect
export const RUSH_NODE_MOONSTONE = 1;
export const AMBUSH_COIN = 90;
export const AMBUSH_CARAVAN_BUFF = 1.5;
export const AMBUSH_CARAVAN_DURATION = 180;
export const MISSION_BASELINES: Record<string, { coin?: number; moonstone?: number; relics?: number; note: string }> = {
  ritual:  { coin: 15, note: "Wardens steadied the ritual without you." },
  rush:    { moonstone: 1, note: "Dredgers picked a little Moonstone." },
  ambush:  { coin: 20, note: "The caravan fought through on its own." },
  rescue:  { coin: 20, note: "A search party brought them home, slowly." },
  hunt:    { coin: 25, note: "Trappers drove the beast off for a small bounty." },
  defense: { coin: 20, note: "The militia held the lane without you." },
};
export const HUNT_RELICS = 1;            // base relic bounty for a kill
export const DEFENSE_HUT_HP = 3;
export const RESCUE_TIME = 75;           // seconds

// Gloamwild Deep Delve: each completed (non-poor) delve goes one level deeper
export const GLOAM_DEPTH_DANGER = 0.12;  // +12% difficulty per depth
export const GLOAM_DEPTH_REWARD = 0.15;  // +15% rewards per depth

// ---- research --------------------------------------------------------------
export interface ResearchDef {
  id: string; name: string; desc: string; tier: 1 | 2 | 3;
  cost: Partial<Record<ResourceId, number>>;
}
export const RESEARCH: ResearchDef[] = [
  { id: "autocollect",  name: "Auto-Collect",        tier: 1, desc: "Facility buffers empty into the Warehouse on their own.", cost: { coin: 200, timber: 100 } },
  { id: "sharptools",   name: "Sharp Tools",         tier: 1, desc: "+25% Timber, Ore and Herb gathering.", cost: { coin: 150, irongear: 5 } },
  { id: "rationing",    name: "Rationing",           tier: 1, desc: "−20% expedition Provision cost.", cost: { coin: 150, provisions: 40 } },
  { id: "offlinelog1",  name: "Offline Logistics I", tier: 1, desc: "+15% offline efficiency.", cost: { coin: 250, timber: 120 } },
  { id: "cartography",  name: "Cartography",         tier: 2, desc: "+20% expedition speed.", cost: { coin: 400, herbs: 60 } },
  { id: "bellows",      name: "Bellows",             tier: 2, desc: "+30% Smithy speed.", cost: { coin: 350, ore: 80 } },
  { id: "distillation", name: "Distillation",        tier: 2, desc: "+30% Alchemy speed.", cost: { coin: 350, herbs: 80 } },
  { id: "signalcodes",  name: "Signal Codes",        tier: 2, desc: "+50% Intel rate, +5 Intel storage.", cost: { coin: 400, potions: 8 } },
  { id: "autoexpedition", name: "Auto-Expedition",   tier: 2, desc: "Expeditions can repeat automatically.", cost: { coin: 600, provisions: 80 } },
  { id: "watchrotations", name: "Watch Rotations",   tier: 3, desc: "−25% Raid losses.", cost: { coin: 800, irongear: 15 } },
  { id: "autocraft",    name: "Auto-Craft",          tier: 3, desc: "Quartermaster can keep converters fed with reserve buffers.", cost: { coin: 800, potions: 12 } },
  { id: "offlinelog2",  name: "Offline Logistics II",tier: 3, desc: "+15% offline efficiency.", cost: { coin: 1200, moonstone: 15 } },
  { id: "custompolicy", name: "Custom Policy",       tier: 3, desc: "Unlock custom rival stance weights.", cost: { coin: 1000, moonstone: 10 } },
  { id: "managerslot",  name: "Steward's Desk",      tier: 3, desc: "+1 automation manager slot.", cost: { coin: 1500, relics: 5 } },
];
export const ARCHIVE_TIER_LEVEL: Record<number, number> = { 1: 1, 2: 2, 3: 3 }; // research tier → archive level needed

// ---- automation managers ----------------------------------------------------
export interface ManagerDef { id: string; name: string; desc: string; cost: number; requires?: string }
export const MANAGERS: ManagerDef[] = [
  { id: "steward",      name: "Guild Steward",  desc: "Auto-collects all facility buffers.", cost: 300 },
  { id: "quartermaster",name: "Quartermaster",  desc: "Keeps converters running while preserving a 20-unit input reserve.", cost: 500, requires: "research:autocraft" },
  { id: "scoutcaptain", name: "Scout Captain",  desc: "Auto-repeats expeditions you flag, if Provisions allow.", cost: 500, requires: "research:autoexpedition" },
  { id: "caravanmaster",name: "Caravan Master", desc: "Resolves rival encounters instantly using your offline policy.", cost: 400 },
  { id: "warden",       name: "Warden",         desc: "Auto-repairs damaged caravans (50 Timber + 50 Coin).", cost: 350 },
  { id: "archivist",    name: "Archivist",      desc: "+10% offline efficiency from meticulous ledgers.", cost: 450 },
  { id: "beaconkeeper", name: "Beacon Keeper",  desc: "Auto-crafts Beacon Flames, keeping 10 Moonstone in reserve.", cost: 600 },
];
export const MANAGER_SLOTS_BASE = 2;
export const QUARTERMASTER_RESERVE = 20;
export const BEACONKEEPER_RESERVE = 10;
export const REPAIR_COST = { timber: 50, coin: 50 };

// ---- offline ----------------------------------------------------------------
export const OFFLINE_EFF_RESEARCH = 0.15;   // per offline logistics research
export const ARCHIVIST_OFFLINE_BONUS = 0.10;
export const TIRELESS_OFFLINE_BONUS = 0.25;

// ---- prestige ----------------------------------------------------------------
export const PRESTIGE_COIN_DIV = 25_000;
export const PRESTIGE_REGION_SHARDS = 2;
export const PRESTIGE_BEACON_SHARDS = 6;
export const PRESTIGE_RELIC_DIV = 10;
export const BEACON_FLAMES_TO_RESTORE = 8;  // flames consumed for 100% restoration
export const PRESTIGE_UPG_GROWTH = 1.8;

export interface PrestigeUpgradeDef {
  id: string; name: string; desc: string; baseCost: number; maxLevel: number; per: number;
}
export const PRESTIGE_UPGRADES: PrestigeUpgradeDef[] = [
  { id: "dawnproduction", name: "Dawnlit Tools",     desc: "+10% all production per level",      baseCost: 3, maxLevel: 10, per: 0.10 },
  { id: "twilightledgers",name: "Twilight Ledgers",  desc: "+4% offline efficiency per level",   baseCost: 3, maxLevel: 8,  per: 0.04 },
  { id: "oldcoin",        name: "Old Coin Caches",   desc: "+150 starting Coin per level",       baseCost: 2, maxLevel: 10, per: 150 },
  { id: "bunkrooms",      name: "Bunk Rooms",        desc: "+1 roster capacity per level",       baseCost: 4, maxLevel: 6,  per: 1 },
  { id: "trailblazing",   name: "Trailblazing",      desc: "+10% expedition speed per level",    baseCost: 4, maxLevel: 5,  per: 0.10 },
  { id: "moonsense",      name: "Moonsense",         desc: "+15% Moonstone yield per level",     baseCost: 5, maxLevel: 5,  per: 0.15 },
  { id: "masonsfavor",    name: "Mason's Favor",     desc: "−5% facility costs per level",       baseCost: 5, maxLevel: 5,  per: 0.05 },
  { id: "deeppockets",    name: "Deep Pockets",      desc: "+5 Intel storage per level",         baseCost: 3, maxLevel: 4,  per: 5 },
  { id: "stewardship",    name: "Stewardship",       desc: "+1 manager slot per level",          baseCost: 8, maxLevel: 2,  per: 1 },
  { id: "shardattune",    name: "Shard Attunement",  desc: "+10% Dawnshard gain per level",      baseCost: 6, maxLevel: 5,  per: 0.10 },
];

// ---- misc -------------------------------------------------------------------
export const START_RESOURCES: Partial<Record<ResourceId, number>> = { coin: 15 };
export const MILESTONE_LOG_CAP = 60;
export const SAVE_KEY = "gloamward.save";
export const SAVE_CORRUPT_KEY = "gloamward.save.corrupt";
export const EXPORT_PREFIX = "GLOAM1.";
