import { describe, expect, it } from "vitest";
import { formatDuration, formatNumber, formatRate } from "../src/core/format";

describe("formatNumber", () => {
  it("matches the spec examples", () => {
    expect(formatNumber(1250)).toBe("1,250");
    expect(formatNumber(12_400)).toBe("12.4K");
    expect(formatNumber(3_200_000)).toBe("3.20M");
    expect(formatNumber(1_080_000_000)).toBe("1.08B");
    expect(formatNumber(12_700_000_000_000)).toBe("12.7T");
  });
  it("handles small, zero, fractional, negative", () => {
    expect(formatNumber(0)).toBe("0");
    expect(formatNumber(9999)).toBe("9,999");
    expect(formatNumber(42.7)).toBe("42.7");
    expect(formatNumber(-12_400)).toBe("−12.4K");
  });
  it("caps at the largest unit", () => {
    expect(formatNumber(1e21)).toMatch(/Qi$/);
  });
  it("promotes the tier instead of rendering 1000K", () => {
    expect(formatNumber(999_999)).toBe("1.00M");
    expect(formatNumber(999_999_999)).toBe("1.00B");
  });
});

describe("formatRate / formatDuration", () => {
  it("renders rates", () => {
    expect(formatRate(0)).toBe("0/s");
    expect(formatRate(0.8)).toBe("0.8/s");
    expect(formatRate(12_400)).toBe("12.4K/s");
  });
  it("renders durations", () => {
    expect(formatDuration(45)).toBe("45s");
    expect(formatDuration(150)).toBe("2m 30s");
    expect(formatDuration(7300)).toBe("2h 1m");
  });
});
