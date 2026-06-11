// Shared type definitions for the whole game. Pure data — no logic here.

export type ResourceId =
  | "coin" | "timber" | "provisions"
  | "ore" | "herbs" | "irongear" | "potions"
  | "moonstone" | "relics" | "beaconflame";

export type FacilityId =
  | "guildhall" | "warehouse" | "lumbercamp" | "kitchen"
  | "miningcamp" | "smithy" | "caravanpost" | "hirelings"
  | "foragershut" | "alchemyhut" | "scoutlodge" | "archive"
  | "watchtower" | "fendredger" | "trainingyard" | "beaconshrine";

export type RegionId =
  | "mosslight" | "ironroot" | "whisperwood" | "moonfen" | "ashenspire" | "gloamwild";

export type Stance = "trade" | "guard" | "raid";

export type RivalPersonality = "predator" | "broker" | "sentinel" | "trickster";

export type OfflinePolicyId =
  | "balanced" | "defensive" | "cooperative" | "opportunistic" | "scoutled" | "custom";

export type ExpeditionPolicyId =
  | "cautious" | "balanced" | "bold" | "resource" | "relic" | "exploration";

export type TraitId =
  | "tireless" | "keeneyed" | "stalwart" | "silvertongued" | "daring"
  | "quickhanded" | "moontouched" | "steady" | "lucky";

export type MemberKind = "worker" | "hero";
export type MemberStatus = "idle" | "working" | "expedition" | "resting";

export interface Member {
  id: number;
  kind: MemberKind;
  name: string;
  trait: TraitId;
  efficiency: number;       // 0.85 .. 1.30
  level: number;
  xp: number;
  status: MemberStatus;
  assignedTo: FacilityId | null; // workers
  restRemaining: number;         // heroes, game seconds
}

export type MissionType = "ritual" | "rush" | "ambush" | "rescue" | "hunt" | "defense";

export interface MissionOffer {
  type: MissionType;
  expiresIn: number; // game seconds until auto-resolve
}

export interface TempBuff {
  id: string;
  label: string;
  target: "global" | "caravan";
  mult: number;
  remaining: number; // game seconds
}

export interface ExpeditionRun {
  id: number;
  region: RegionId;
  heroIds: number[];
  policy: ExpeditionPolicyId;
  remaining: number; // game seconds
  duration: number;
  gear: number;      // iron gear committed
  potions: number;   // potions committed
  autoRepeat: boolean;
}

export type OutcomeTier = "poor" | "fair" | "good" | "great";

export interface ExpeditionResult {
  region: RegionId;
  tier: OutcomeTier;
  rewards: Partial<Record<ResourceId, number>>;
  xpEach: number;
  levelUps: string[];   // member names that leveled
  injured: string[];    // member names injured
  progressAdded: number;
  story: string;
}

export interface RivalRound {
  player: Stance;
  rival: Stance;
  result: "win" | "lose" | "tie";
  coinDelta: number;
  note: string;
  auto: boolean; // resolved by policy (offline or grace expiry)
}

export interface RivalState {
  personality: RivalPersonality;
  playerHistory: Stance[];   // most recent last
  rivalHistory: Stance[];
  rounds: RivalRound[];      // capped log
  wins: number; losses: number; ties: number;
  nextIn: number;            // game seconds to next encounter
  pending: boolean;          // an encounter is awaiting resolution online
  pendingGrace: number;      // seconds left before policy auto-resolve
  intel: number;             // intelligence tokens
  fakeManifest: number;      // injected fake "trade" signals pending
  offlinePolicy: OfflinePolicyId;
  customWeights: { trade: number; guard: number; raid: number };
  caravanDamaged: boolean;   // halves caravan post output until repaired
  lastPrediction: { stance: Stance; conf: string } | null;
}

export interface RegionState {
  unlocked: boolean;
  progress: number; // 0..100 exploration progress
}

export interface Settings {
  mute: boolean;
  volume: number;            // 0..1
  reducedIntensity: boolean;
  missionNotifications: boolean;
  autosave: boolean;
}

export interface TutorialState {
  active: boolean;
  step: number;
  done: boolean;
  skipped: boolean;
}

export interface PrestigeState {
  dawnshards: number;
  totalDawnshards: number;
  resets: number;
  upgrades: Record<string, number>; // permanent upgrade levels
  beaconProgress: number;           // 0..100 current run beacon restoration
  beaconsRestoredRun: number;
  beaconsRestoredTotal: number;
}

export interface OfflineMissionSummary { count: number; rewards: Partial<Record<ResourceId, number>> }

export interface OfflineReport {
  elapsed: number;          // seconds actually simulated
  capped: boolean;
  gains: Partial<Record<ResourceId, number>>;
  overflowLost: Partial<Record<ResourceId, number>>;
  provisionsUsed: number;
  expeditions: ExpeditionResult[];
  rivalRounds: RivalRound[];
  rivalShiftNote: string | null;
  missions: OfflineMissionSummary;
  levelUps: string[];
  recovered: string[];
  milestones: string[];
  policyUsed: OfflinePolicyId;
}

export interface GameState {
  schema: number;
  seed: number;
  rngState: number;
  createdAt: number;
  lastActive: number;
  time: number; // total game seconds this run
  resources: Record<ResourceId, number>;
  lifetime: Record<ResourceId, number>; // lifetime earned this run (for unlocks/prestige)
  facilities: Record<FacilityId, { level: number }>;
  buffers: Partial<Record<FacilityId, number>>;
  members: Member[];
  nextMemberId: number;
  nextExpeditionId: number;
  expeditions: ExpeditionRun[];
  lastExpedition: ExpeditionResult | null;
  regions: Record<RegionId, RegionState>;
  research: Record<string, boolean>;
  managers: Record<string, boolean>;   // hired
  managerSlots: string[];              // slotted manager ids
  rival: RivalState;
  buffs: TempBuff[];
  missionOffer: MissionOffer | null;
  missionNextIn: number;
  prestige: PrestigeState;
  stats: Record<string, number>;
  settings: Settings;
  tutorial: TutorialState;
  milestonesSeen: string[];
  pendingOffline: OfflineReport | null; // staged offline gains awaiting Collect
  gloamDepth: number; // Gloamwild delve depth this run (+danger/+reward per level)
}
