import { describe, expect, it } from "vitest";
import { SAVE_CORRUPT_KEY, SAVE_KEY, SCHEMA_VERSION } from "../src/core/balance";
import { newGame, createMember } from "../src/core/state";
import {
  exportSave, hasSave, importSave, loadGame, MemoryStorage, resetSave, saveGame,
} from "../src/save/save";

const NOW = 1_750_000_000_000;

function populated() {
  const s = newGame(55, NOW);
  s.resources.timber = 123.45;
  s.facilities.lumbercamp.level = 4;
  s.members.push(createMember(s, "worker"));
  s.members[0].assignedTo = "lumbercamp"; s.members[0].status = "working";
  s.regions.ironroot.unlocked = true;
  s.research.autocollect = true;
  s.rival.intel = 3.5;
  s.stats.upgradesBought = 7;
  s.settings.mute = true;
  return s;
}

describe("save/load round-trip", () => {
  it("restores an identical state", () => {
    const store = new MemoryStorage();
    const s = populated();
    expect(saveGame(store, s, NOW)).toBe(true);
    expect(hasSave(store)).toBe(true);
    const loaded = loadGame(store, NOW + 1000, 1);
    expect(loaded.kind).toBe("loaded");
    if (loaded.kind === "loaded") {
      expect(loaded.state.resources.timber).toBeCloseTo(123.45, 5);
      expect(loaded.state.facilities.lumbercamp.level).toBe(4);
      expect(loaded.state.members.length).toBe(1);
      expect(loaded.state.members[0].assignedTo).toBe("lumbercamp");
      expect(loaded.state.regions.ironroot.unlocked).toBe(true);
      expect(loaded.state.research.autocollect).toBe(true);
      expect(loaded.state.settings.mute).toBe(true);
      expect(loaded.state.schema).toBe(SCHEMA_VERSION);
    }
  });
  it("returns safe fresh defaults with no save present", () => {
    const store = new MemoryStorage();
    const r = loadGame(store, NOW, 9);
    expect(r.kind).toBe("fresh");
    if (r.kind === "fresh") {
      expect(r.reason).toBe("none");
      expect(r.state.resources.coin).toBeGreaterThan(0);
    }
  });
  it("lastActive is monotonic on save", () => {
    const store = new MemoryStorage();
    const s = populated();
    s.lastActive = NOW + 99_999;
    saveGame(store, s, NOW); // earlier "now" must not move it backwards
    expect(s.lastActive).toBe(NOW + 99_999);
  });
});

describe("corruption fallback", () => {
  it("backs up corrupt saves and starts fresh", () => {
    const store = new MemoryStorage();
    store.setItem(SAVE_KEY, "{definitely not json");
    const r = loadGame(store, NOW, 2);
    expect(r.kind).toBe("fresh");
    if (r.kind === "fresh") expect(r.reason).toBe("corrupt");
    expect(store.getItem(SAVE_CORRUPT_KEY)).toBe("{definitely not json");
    expect(store.getItem(SAVE_KEY)).toBeNull();
  });
  it("rejects structurally-invalid JSON", () => {
    const store = new MemoryStorage();
    store.setItem(SAVE_KEY, JSON.stringify({ hello: "world" }));
    const r = loadGame(store, NOW, 2);
    expect(r.kind).toBe("fresh");
  });
  it("refuses to clobber a newer-schema save", () => {
    const store = new MemoryStorage();
    const s = populated();
    (s as { schema: number }).schema = SCHEMA_VERSION + 5;
    store.setItem(SAVE_KEY, JSON.stringify(s));
    const r = loadGame(store, NOW, 2);
    expect(r.kind).toBe("fresh");
    if (r.kind === "fresh") expect(r.reason).toBe("newer");
    expect(store.getItem(SAVE_KEY)).not.toBeNull(); // preserved on disk
  });
});

describe("export / import", () => {
  it("round-trips through the GLOAM1 string", () => {
    const s = populated();
    const text = exportSave(s);
    expect(text.startsWith("GLOAM1.")).toBe(true);
    const r = importSave(text, NOW);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.state.facilities.lumbercamp.level).toBe(4);
      expect(r.state.stats.upgradesBought).toBe(7);
    }
  });
  it("rejects invalid imports with readable errors", () => {
    expect(importSave("garbage", NOW).ok).toBe(false);
    expect(importSave("GLOAM1.!!!notbase64!!!", NOW).ok).toBe(false);
    const wrapped = "GLOAM1." + Buffer.from('{"a":1}', "utf8").toString("base64");
    const r = importSave(wrapped, NOW);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.length).toBeGreaterThan(5);
  });
  it("reset clears the save", () => {
    const store = new MemoryStorage();
    saveGame(store, populated(), NOW);
    resetSave(store);
    expect(hasSave(store)).toBe(false);
  });
});

describe("forward-compatible defaults", () => {
  it("backfills missing fields from old partial saves", () => {
    const store = new MemoryStorage();
    const s = populated();
    const raw = JSON.parse(JSON.stringify(s));
    delete raw.buffs; delete raw.missionOffer; delete raw.milestonesSeen; delete raw.lifetime;
    store.setItem(SAVE_KEY, JSON.stringify(raw));
    const r = loadGame(store, NOW, 2);
    expect(r.kind).toBe("loaded");
    if (r.kind === "loaded") {
      expect(Array.isArray(r.state.buffs)).toBe(true);
      expect(Array.isArray(r.state.milestonesSeen)).toBe(true);
      expect(r.state.lifetime.coin).toBeDefined();
    }
  });
});
