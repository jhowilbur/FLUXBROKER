import { describe, expect, it } from "vitest";
import { BUFFER_SECONDS, FACILITIES, OVERFLOW_TRICKLE } from "../src/core/balance";
import { newGame, createMember, producerRate, storageCap, upgradeCost, workerMult } from "../src/core/state";
import { collectAll, collectBuffer, simTick } from "../src/sim/tick";
import { detectBottlenecks } from "../src/sim/unlock";

const NOW = 1_750_000_000_000;
const ONLINE = { offline: false, efficiency: 1 };

function fresh(seed = 42) {
  const s = newGame(seed, NOW);
  s.tutorial.active = false;
  return s;
}

describe("producers", () => {
  it("lumber camp produces timber into its buffer at base rate", () => {
    const s = fresh();
    simTick(s, 10, ONLINE);
    expect(s.buffers.lumbercamp).toBeCloseTo(8, 1); // 0.8/s × 10s
    expect(s.resources.timber).toBe(0); // buffered, not yet collected
  });
  it("guild hall coin dues go straight to storage", () => {
    const s = fresh();
    simTick(s, 10, ONLINE);
    expect(s.resources.coin).toBeCloseTo(15 + 2.5, 1); // 0.25/s × L1 × 10s
  });
  it("is dt-invariant: many small ticks equal one big tick", () => {
    const a = fresh(); const b = fresh();
    for (let i = 0; i < 100; i++) simTick(a, 0.25, ONLINE);
    simTick(b, 25, ONLINE);
    expect(a.buffers.lumbercamp).toBeCloseTo(b.buffers.lumbercamp!, 3);
    expect(a.resources.coin).toBeCloseTo(b.resources.coin, 3);
  });
  it("level multiplies production", () => {
    const s = fresh();
    s.facilities.lumbercamp.level = 3;
    expect(producerRate(s, "lumbercamp")).toBeCloseTo(2.4, 5);
  });
  it("assigned workers multiply production", () => {
    const s = fresh();
    const w = createMember(s, "worker");
    w.efficiency = 1.0; w.trait = "steady";
    s.members.push(w);
    w.assignedTo = "lumbercamp"; w.status = "working";
    expect(workerMult(s, "lumbercamp")).toBeCloseTo(1.4, 5);
    expect(producerRate(s, "lumbercamp")).toBeCloseTo(0.8 * 1.4, 5);
  });
});

describe("buffers", () => {
  it("full buffer trickles 50% to storage and flags a bottleneck", () => {
    const s = fresh();
    const rate = producerRate(s, "lumbercamp");
    simTick(s, BUFFER_SECONDS, ONLINE);             // exactly fills the buffer
    expect(s.buffers.lumbercamp).toBeCloseTo(rate * BUFFER_SECONDS, 1);
    const before = s.resources.timber;
    simTick(s, 10, ONLINE);                          // overflow window
    expect(s.resources.timber - before).toBeCloseTo(rate * 10 * OVERFLOW_TRICKLE, 1);
    const alerts = detectBottlenecks(s);
    expect(alerts.some((a) => a.id === "buffer-lumbercamp")).toBe(true);
  });
  it("collect moves buffer to storage (cap-respecting remainder stays)", () => {
    const s = fresh();
    simTick(s, 60, ONLINE);
    const buffered = s.buffers.lumbercamp!;
    const got = collectBuffer(s, "lumbercamp");
    expect(got).toBeCloseTo(buffered, 3);
    expect(s.resources.timber).toBeCloseTo(buffered, 3);
    // now jam the warehouse and verify the remainder stays buffered
    s.resources.timber = storageCap(s, "timber");
    simTick(s, 30, ONLINE);
    const buf = s.buffers.lumbercamp!;
    const collected = collectAll(s);
    expect(collected.timber ?? 0).toBe(0);
    expect(s.buffers.lumbercamp).toBeCloseTo(buf, 3);
  });
});

describe("auto-collect", () => {
  it("research alone routes production straight to storage", () => {
    const s = fresh();
    s.research.autocollect = true;
    simTick(s, 10, ONLINE);
    expect(s.resources.timber).toBeCloseTo(8, 1);
    expect(s.buffers.lumbercamp ?? 0).toBe(0);
  });
  it("the Guild Steward manager alone also auto-collects", () => {
    const s = fresh();
    s.managers.steward = true;
    s.managerSlots = ["steward"];
    simTick(s, 10, ONLINE);
    expect(s.resources.timber).toBeCloseTo(8, 1);
  });
});

describe("converters", () => {
  it("kitchen converts 2 timber → 1 provision at its rate", () => {
    const s = fresh();
    s.facilities.kitchen.level = 1;
    s.resources.timber = 100;
    simTick(s, 10, ONLINE);
    // 0.25 cycles/s × 10 = 2.5 cycles → 5 timber consumed, 2.5 provisions
    expect(s.resources.provisions).toBeCloseTo(2.5, 2);
    expect(s.resources.timber).toBeCloseTo(95, 2);
  });
  it("converter stalls without inputs and consumes nothing", () => {
    const s = fresh();
    s.facilities.kitchen.level = 1;
    s.resources.timber = 0;
    simTick(s, 10, ONLINE);
    expect(s.resources.provisions).toBe(0);
    const alerts = detectBottlenecks(s);
    expect(alerts.some((a) => a.id === "starved-kitchen")).toBe(true);
  });
  it("smithy and alchemy follow their recipes", () => {
    const s = fresh();
    s.regions.ironroot.unlocked = s.regions.whisperwood.unlocked = true;
    s.facilities.smithy.level = 1; s.facilities.alchemyhut.level = 1;
    s.resources.ore = 30; s.resources.herbs = 30;
    simTick(s, 10, ONLINE);
    expect(s.resources.irongear).toBeCloseTo(1, 2);   // 0.1 cycles/s × 10
    expect(s.resources.ore).toBeCloseTo(27, 2);
    expect(s.resources.potions).toBeCloseTo(0.9, 2);  // 0.09 × 10
    expect(s.resources.herbs).toBeCloseTo(27.3, 1);
  });
  it("converter halts when output storage is full", () => {
    const s = fresh();
    s.facilities.kitchen.level = 1;
    s.resources.timber = 500;
    s.resources.provisions = storageCap(s, "provisions");
    const t0 = s.resources.timber;
    simTick(s, 10, ONLINE);
    expect(s.resources.timber).toBeCloseTo(t0, 3); // nothing consumed
  });
});

describe("storage", () => {
  it("warehouse level raises caps", () => {
    const s = fresh();
    const c1 = storageCap(s, "timber");
    s.facilities.warehouse.level = 3;
    expect(storageCap(s, "timber")).toBeGreaterThan(c1);
    expect(storageCap(s, "coin")).toBe(Infinity);
  });
  it("upgrade costs grow geometrically (×1.55 per level)", () => {
    const s = fresh();
    const c1 = upgradeCost(s, "lumbercamp").coin!;
    s.facilities.lumbercamp.level = 3;
    const c3 = upgradeCost(s, "lumbercamp").coin!;
    expect(c3 / c1).toBeCloseTo(1.55 * 1.55, 1);
  });
  it("facility definitions reference valid recipes", () => {
    for (const def of Object.values(FACILITIES)) {
      if (def.converter) {
        expect(def.converter.outQty).toBeGreaterThan(0);
        expect(Object.keys(def.converter.inputs).length).toBeGreaterThan(0);
      }
    }
  });
});
