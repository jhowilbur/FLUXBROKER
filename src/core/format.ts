// Large-number formatting: 1,250 · 12.4K · 3.2M · 1.08B · 12.7T · Qa · Qi

const UNITS = ["", "K", "M", "B", "T", "Qa", "Qi"];

export function formatNumber(n: number): string {
  if (!isFinite(n)) return "∞";
  const neg = n < 0; const abs = Math.abs(n);
  let s: string;
  if (abs < 10_000) {
    s = abs < 100 && abs % 1 !== 0
      ? (Math.floor(abs * 10) / 10).toFixed(1)
      : Math.floor(abs).toLocaleString("en-US");
  } else {
    let tier = Math.floor(Math.log10(abs) / 3);
    tier = Math.min(tier, UNITS.length - 1);
    let v = abs / Math.pow(10, tier * 3);
    let digits = v >= 100 ? 0 : v >= 10 ? 1 : 2;
    if (Number(v.toFixed(digits)) >= 1000 && tier < UNITS.length - 1) {
      tier += 1; v = abs / Math.pow(10, tier * 3); // 999,999 → 1.00M, not 1000K
      digits = 2;
    }
    s = `${v.toFixed(digits)}${UNITS[tier]}`;
  }
  return neg ? `−${s}` : s;
}

export function formatRate(perSec: number): string {
  if (Math.abs(perSec) < 0.005) return "0/s";
  const v = Math.abs(perSec) < 10 ? perSec.toFixed(2).replace(/\.?0+$/, "") : formatNumber(perSec);
  return `${v}/s`;
}

export function formatDuration(sec: number): string {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}
