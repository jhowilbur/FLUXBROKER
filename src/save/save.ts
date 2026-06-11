// Save system: schema-versioned localStorage persistence with corruption
// fallback, export/import, and a storage abstraction for tests.

import { EXPORT_PREFIX, SAVE_CORRUPT_KEY, SAVE_KEY, SCHEMA_VERSION } from "../core/balance";
import type { GameState } from "../core/types";
import { newGame } from "../core/state";

export interface KVStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export class MemoryStorage implements KVStorage {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

export type LoadResult =
  | { kind: "loaded"; state: GameState }
  | { kind: "fresh"; state: GameState; reason: "none" | "corrupt" | "newer" };

/** Minimal structural validation — enough to reject garbage confidently. */
function looksLikeSave(o: unknown): o is GameState {
  if (typeof o !== "object" || o === null) return false;
  const s = o as Record<string, unknown>;
  return typeof s.schema === "number"
    && typeof s.lastActive === "number"
    && typeof s.resources === "object" && s.resources !== null
    && typeof s.facilities === "object" && s.facilities !== null
    && Array.isArray(s.members)
    && typeof s.rival === "object" && s.rival !== null
    && typeof s.prestige === "object" && s.prestige !== null;
}

/** Migration hook: currently schema 1 only; older schemas would upgrade here. */
function migrate(s: GameState): GameState {
  if (s.schema === SCHEMA_VERSION) return s;
  // future: if (s.schema === 1) { ...; s.schema = 2; }
  return s;
}

/** Backfill fields that newer code expects but an old save may lack. */
function applyDefaults(s: GameState, now: number): GameState {
  const fresh = newGame(s.seed ?? 1, now);
  const merged: GameState = { ...fresh, ...s };
  merged.resources = { ...fresh.resources, ...s.resources };
  merged.lifetime = { ...fresh.lifetime, ...(s.lifetime ?? {}) };
  merged.facilities = { ...fresh.facilities, ...s.facilities };
  merged.regions = { ...fresh.regions, ...(s.regions ?? {}) };
  merged.rival = { ...fresh.rival, ...(s.rival ?? {}) };
  merged.prestige = { ...fresh.prestige, ...(s.prestige ?? {}) };
  merged.settings = { ...fresh.settings, ...(s.settings ?? {}) };
  merged.tutorial = { ...fresh.tutorial, ...(s.tutorial ?? {}) };
  merged.stats = { ...(s.stats ?? {}) };
  merged.buffers = { ...(s.buffers ?? {}) };
  return merged;
}

export function saveGame(storage: KVStorage, s: GameState, nowMs: number): boolean {
  try {
    s.lastActive = Math.max(s.lastActive, nowMs); // monotonic
    storage.setItem(SAVE_KEY, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}

export function loadGame(storage: KVStorage, nowMs: number, seed: number): LoadResult {
  const raw = storage.getItem(SAVE_KEY);
  if (raw === null) return { kind: "fresh", state: newGame(seed, nowMs), reason: "none" };
  try {
    const parsed = JSON.parse(raw);
    if (!looksLikeSave(parsed)) throw new Error("invalid structure");
    if (parsed.schema > SCHEMA_VERSION) {
      // refuse to destroy a newer save; play fresh in-memory, keep it on disk
      return { kind: "fresh", state: newGame(seed, nowMs), reason: "newer" };
    }
    return { kind: "loaded", state: applyDefaults(migrate(parsed), nowMs) };
  } catch {
    storage.setItem(SAVE_CORRUPT_KEY, raw); // preserve evidence for the player
    storage.removeItem(SAVE_KEY);
    return { kind: "fresh", state: newGame(seed, nowMs), reason: "corrupt" };
  }
}

export function hasSave(storage: KVStorage): boolean {
  return storage.getItem(SAVE_KEY) !== null;
}

export function resetSave(storage: KVStorage): void {
  storage.removeItem(SAVE_KEY);
}

// ---- export / import --------------------------------------------------------

function toB64(json: string): string {
  if (typeof btoa === "function") return btoa(unescape(encodeURIComponent(json)));
  return Buffer.from(json, "utf8").toString("base64");
}
function fromB64(b64: string): string {
  if (typeof atob === "function") return decodeURIComponent(escape(atob(b64)));
  return Buffer.from(b64, "base64").toString("utf8");
}

export function exportSave(s: GameState): string {
  return EXPORT_PREFIX + toB64(JSON.stringify(s));
}

export type ImportResult = { ok: true; state: GameState } | { ok: false; error: string };

export function importSave(text: string, nowMs: number): ImportResult {
  const trimmed = text.trim();
  if (!trimmed.startsWith(EXPORT_PREFIX)) return { ok: false, error: "Not a Gloamward save string (missing GLOAM1. prefix)." };
  try {
    const parsed = JSON.parse(fromB64(trimmed.slice(EXPORT_PREFIX.length)));
    if (!looksLikeSave(parsed)) return { ok: false, error: "Save string is damaged or incomplete." };
    if (parsed.schema > SCHEMA_VERSION) return { ok: false, error: "Save is from a newer game version." };
    return { ok: true, state: applyDefaults(migrate(parsed), nowMs) };
  } catch {
    return { ok: false, error: "Could not decode the save string." };
  }
}
