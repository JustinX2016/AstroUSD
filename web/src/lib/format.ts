import { formatBps, formatUnits, ICR_INFINITE } from "@ausd/sdk";

export const fmtAusd = (v: bigint, frac = 2) => formatUnits(v, 6, frac);
export const fmtTok = (v: bigint, dec: number, frac = 4) => formatUnits(v, dec, frac);
export const fmtUsd8 = (v: bigint, frac = 2) => `$${formatUnits(v, 8, frac)}`;
export const fmtUsdFromAusd = (v: bigint) => `$${compact(v, 6)}`;
export const pct = (bps: bigint | number, frac = 2) => formatBps(bps, frac);

/** 1234567_000000 → "1.23M" */
export function compact(v: bigint, dec: number): string {
  const n = Number(v) / 10 ** dec;
  if (!Number.isFinite(n)) return "∞";
  const abs = Math.abs(n);
  if (abs >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (abs >= 1e4) return `${(n / 1e3).toFixed(1)}K`;
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export function icrTone(icr: bigint, mcr: number, ccr: number): "danger" | "warn" | "ok" {
  if (icr >= ICR_INFINITE) return "ok";
  if (icr < BigInt(mcr)) return "danger";
  if (icr < BigInt(ccr)) return "warn";
  return "ok";
}

export function shortAddr(a: string): string {
  return a.length > 14 ? `${a.slice(0, 7)}…${a.slice(-5)}` : a;
}

export function ago(sec: number): string {
  if (sec < 0) return "—";
  if (sec < 60) return `${sec}s ago`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
  return `${Math.floor(sec / 86400)}d ago`;
}

export function safeParse(input: string, dec: number): bigint {
  const s = input.trim().replace(/,/g, "");
  if (!/^\d*(\.\d*)?$/.test(s) || s === "" || s === ".") return 0n;
  const [w = "0", f = ""] = s.split(".");
  return BigInt(w || "0") * 10n ** BigInt(dec) + BigInt((f + "0".repeat(dec)).slice(0, dec) || "0");
}
