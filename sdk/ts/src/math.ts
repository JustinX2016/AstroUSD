// Pure bigint mirrors of the aUSD rounding rules (docs/TECHNICAL_SPEC.md §2.3).
// Collateral value / user payouts round DOWN; debt / fees / MCR checks round UP.

import type { PSMGate, RedemptionQueueBand } from "./types.js";

export const PRICE_SCALE = 100_000_000n; // 1e8
export const USD_SCALE = 100_000_000n; // 1e8
export const AUSD_SCALE = 1_000_000n; // 1e6
export const AUSD_DECIMALS = 6;
export const UGNOT_SCALE = 1_000_000n;
export const USD_TO_AUSD_FACTOR = 100n;
export const ACC_SCALE = 1_000_000_000_000_000_000n; // 1e18
export const SCALE_FACTOR = 1_000_000_000n; // 1e9
export const BPS_SCALE = 10_000n;
export const BPS_TO_E18 = ACC_SCALE / BPS_SCALE; // 1e14
export const SEC_PER_YEAR = 31_536_000n;
export const RATE_COOLDOWN_SEC = 604_800n;
export const DEFAULT_REDEEM_HALF_LIFE_SEC = 21_600n; // 6 hours (H-03 / ECON-07)
export const MAX_UINT64 = (1n << 64n) - 1n;
/** Sentinel ICR for debt-free positions. */
export const ICR_INFINITE = MAX_UINT64;

export const SP_INTEREST_SHARE_BPS = 7500n;
export const RESERVE_INTEREST_SHARE_BPS = 1500n;
export const ECOSYSTEM_INTEREST_SHARE_BPS = 1000n;

export function divFloor(a: bigint, b: bigint): bigint {
  if (b === 0n) throw new RangeError("division by zero");
  if (a < 0n || b < 0n) throw new RangeError("divFloor expects non-negative operands");
  return a / b;
}

export function divCeil(a: bigint, b: bigint): bigint {
  if (b === 0n) throw new RangeError("division by zero");
  if (a < 0n || b < 0n) throw new RangeError("divCeil expects non-negative operands");
  return a === 0n ? 0n : (a + b - 1n) / b;
}

export function mulDivFloor(a: bigint, b: bigint, d: bigint): bigint {
  return divFloor(a * b, d);
}

export function mulDivCeil(a: bigint, b: bigint, d: bigint): bigint {
  return divCeil(a * b, d);
}

export const pow10 = (n: number): bigint => 10n ** BigInt(n);

/** `floor(collAmount * priceUsd8 / 10^collDec)` */
export function collValueUsd8(collAmount: bigint, priceUsd8: bigint, collDecimals: number): bigint {
  return mulDivFloor(collAmount, priceUsd8, pow10(collDecimals));
}

export function usd8ToAusd6Floor(usd8: bigint): bigint {
  return usd8 / USD_TO_AUSD_FACTOR;
}

export function usd8ToAusd6Ceil(usd8: bigint): bigint {
  return divCeil(usd8, USD_TO_AUSD_FACTOR);
}

/** Simple-interest accrual: `ceil(principal * rateBps * dt / (BPS * SecPerYear))`. */
export function accruedInterest(principal: bigint, annualRateBps: bigint | number, dtSec: bigint | number): bigint {
  const dt = BigInt(dtSec);
  if (dt <= 0n || principal === 0n) return 0n;
  return mulDivCeil(principal * BigInt(annualRateBps), dt, BPS_SCALE * SEC_PER_YEAR);
}

/** `floor(collValueUsd8 * BPS / (totalDebtAusd * 100))`; returns ICR_INFINITE when debt is 0. */
export function icrBps(collValue: bigint, totalDebtAusd: bigint): bigint {
  if (totalDebtAusd === 0n) return ICR_INFINITE;
  return mulDivFloor(collValue, BPS_SCALE, totalDebtAusd * USD_TO_AUSD_FACTOR);
}

/** ICR straight from collateral amount + price. */
export function vaultIcrBps(collAmount: bigint, priceUsd8: bigint, collDecimals: number, totalDebtAusd: bigint): bigint {
  return icrBps(collValueUsd8(collAmount, priceUsd8, collDecimals), totalDebtAusd);
}

/**
 * Maximum *total* debt (incl. gas reserve) a vault may carry at `mcrBps`:
 * `floor(collValueUsd8 * BPS / (mcr * 100))`.
 */
export function maxTotalDebtAusd(collAmount: bigint, priceUsd8: bigint, collDecimals: number, mcrBps: bigint | number): bigint {
  const v = collValueUsd8(collAmount, priceUsd8, collDecimals);
  return mulDivFloor(v, BPS_SCALE, BigInt(mcrBps) * USD_TO_AUSD_FACTOR);
}

/** Max mintable aUSD for a fresh vault (total debt cap minus the liquidation gas reserve). */
export function maxMintableAusd(
  collAmount: bigint,
  priceUsd8: bigint,
  collDecimals: number,
  mcrBps: bigint | number,
  liqGasReserveAusd: bigint
): bigint {
  const max = maxTotalDebtAusd(collAmount, priceUsd8, collDecimals, mcrBps);
  return max > liqGasReserveAusd ? max - liqGasReserveAusd : 0n;
}

/** Minimum collateral required to carry `totalDebtAusd` at `mcrBps` (rounded UP). */
export function minCollateralFor(totalDebtAusd: bigint, priceUsd8: bigint, collDecimals: number, mcrBps: bigint | number): bigint {
  if (priceUsd8 === 0n) throw new RangeError("price must be > 0");
  // coll * price / 10^dec * BPS >= debt * 100 * mcr
  return divCeil(totalDebtAusd * USD_TO_AUSD_FACTOR * BigInt(mcrBps) * pow10(collDecimals), priceUsd8 * BPS_SCALE);
}

/** Liquidation price (USD 1e8) at which ICR == MCR, rounded UP (conservative). */
export function liquidationPriceUsd8(collAmount: bigint, collDecimals: number, totalDebtAusd: bigint, mcrBps: bigint | number): bigint {
  if (collAmount === 0n) return 0n;
  return divCeil(totalDebtAusd * USD_TO_AUSD_FACTOR * BigInt(mcrBps) * pow10(collDecimals), collAmount * BPS_SCALE);
}

/** Upfront cooldown fee charged on max(oldRateBps, newRateBps) when changing rate early (0 once cooldown elapsed; ECON-05). */
export function rateChangeFeeAusd(
  totalDebtAusd: bigint,
  newRateBps: bigint | number,
  secSinceLastChange: bigint | number,
  cooldownSec: bigint | number = RATE_COOLDOWN_SEC,
  oldRateBps: bigint | number = 0n
): bigint {
  const since = BigInt(secSinceLastChange);
  const cd = BigInt(cooldownSec);
  if (cd <= 0n || since >= cd) return 0n;
  const oldR = BigInt(oldRateBps);
  const newR = BigInt(newRateBps);
  const effRate = oldR > newR ? oldR : newR;
  return mulDivCeil(totalDebtAusd * effRate, cd, BPS_SCALE * SEC_PER_YEAR);
}

/** Splits interest into 75% SP / 15% reserve / 10% ecosystem (SP + ecosystem floored, reserve absorbs rounding dust). */
export function splitInterest(interestAusd: bigint): { sp: bigint; reserve: bigint; ecosystem: bigint } {
  const sp = mulDivFloor(interestAusd, SP_INTEREST_SHARE_BPS, BPS_SCALE);
  const ecosystem = mulDivFloor(interestAusd, ECOSYSTEM_INTEREST_SHARE_BPS, BPS_SCALE);
  return { sp, reserve: interestAusd - sp - ecosystem, ecosystem };
}

// ---------------- Redemption queue ----------------

export interface RedemptionRisk {
  /** Debt redeemed before a vault at the chosen rate (strictly lower rates + same-rate older vaults). */
  debtAheadAusd: bigint;
  totalDebtAusd: bigint;
  /** debtAhead / totalDebt in bps (10000 = 100%). Higher = safer. */
  pctAheadBps: number;
  level: "danger" | "caution" | "safe";
}

/**
 * Computes the share of branch debt that sits ahead of a new vault in the
 * ascending-rate redemption queue. A new vault receives the highest ID, so
 * existing vaults at the *same* rate are redeemed first (they count as ahead).
 */
export function redemptionRisk(bands: RedemptionQueueBand[], rateBps: number, safeAheadBps = 1500): RedemptionRisk {
  let total = 0n;
  let ahead = 0n;
  for (const b of bands) {
    total += b.debtAusd;
    if (b.rateBps <= rateBps) ahead += b.debtAusd;
  }
  const pct = total === 0n ? 10000 : Number((ahead * BPS_SCALE) / total);
  const level = pct < Math.floor(safeAheadBps / 2) ? "danger" : pct < safeAheadBps ? "caution" : "safe";
  return { debtAheadAusd: ahead, totalDebtAusd: total, pctAheadBps: pct, level };
}

/**
 * Lowest rate (on `stepBps` grid within [minRate, maxRate]) that keeps at least
 * `targetAheadBps` of branch debt ahead in the redemption queue — the same rule
 * the Auto-Rate Delegate bot uses (default 15%).
 */
export function suggestSafeRateBps(
  bands: RedemptionQueueBand[],
  targetAheadBps = 1500,
  minRateBps = 50,
  maxRateBps = 5000,
  stepBps = 10
): number {
  for (let r = minRateBps; r <= maxRateBps; r += stepBps) {
    if (redemptionRisk(bands, r).pctAheadBps >= targetAheadBps) return r;
  }
  return maxRateBps;
}

/** Re-buckets a list of (rate, debt) vault entries into fixed-width bands. */
export function bucketizeQueue(
  vaults: { rateBps: number; debtAusd: bigint }[],
  bandWidthBps = 50
): RedemptionQueueBand[] {
  const map = new Map<number, RedemptionQueueBand>();
  for (const v of vaults) {
    const key = Math.floor(v.rateBps / bandWidthBps) * bandWidthBps;
    const cur = map.get(key) ?? { rateBps: key, debtAusd: 0n, vaultCount: 0 };
    cur.debtAusd += v.debtAusd;
    cur.vaultCount += 1;
    map.set(key, cur);
  }
  return [...map.values()].sort((a, b) => a.rateBps - b.rateBps);
}

// ---------------- Redemption fee (BaseRate decay) ----------------

const LN2_E18 = 693_147_180_559_945_309n;

/**
 * Integer-only exponential decay matching `gno/p/ausd/math` & `offchain/pkg/mathfuzz`:
 * `floor(base * F / 1e18) >> k` where `k = dt / halfLife`, `r = dt % halfLife`,
 * `y = floor(r * ln(2)*1e18 / halfLife)`, and `F = exp(-y/1e18)` via exact integer
 * alternating Taylor series until term == 0.
 */
export function decayBaseRateBps(
  baseBps: bigint | number,
  dtSec: bigint | number,
  halfLifeSec: bigint | number = DEFAULT_REDEEM_HALF_LIFE_SEC
): bigint {
  const base = BigInt(baseBps);
  const dt = BigInt(dtSec);
  const hl = BigInt(halfLifeSec);
  if (base === 0n || dt <= 0n || hl <= 0n) return base;
  const k = dt / hl;
  if (k >= 64n) return 0n;
  const rem = dt % hl;
  if (rem === 0n) return base >> k;
  const y = (rem * LN2_E18) / hl;
  let sumEven = ACC_SCALE;
  let sumOdd = 0n;
  let term = ACC_SCALE;
  for (let n = 1n; ; n++) {
    term = (term * y) / (ACC_SCALE * n);
    if (term === 0n) break;
    if ((n & 1n) === 1n) sumOdd += term;
    else sumEven += term;
  }
  const factor = sumEven > sumOdd ? sumEven - sumOdd : 0n;
  return ((base * factor) / ACC_SCALE) >> k;
}

/** Base-rate bump `ceil(redeemed * 5000 / branchDebt)` (mirrors `p/ausd/math`). */
export function baseRateBumpBps(redeemedAusd: bigint, branchDebtAusd: bigint): bigint {
  if (redeemedAusd === 0n) return 0n;
  if (branchDebtAusd === 0n) return BPS_SCALE;
  return divCeil(redeemedAusd * 5000n, branchDebtAusd);
}

/** 1e18-precision base-rate bump `ceil(redeemed * 0.5e18 / branchDebt)` (H-03). */
export function baseRateIncreaseE18(redeemedAusd: bigint, branchDebtAusd: bigint): bigint {
  if (redeemedAusd === 0n) return 0n;
  if (branchDebtAusd === 0n) return ACC_SCALE;
  const inc = divCeil(redeemedAusd * (ACC_SCALE / 2n), branchDebtAusd);
  return inc > ACC_SCALE ? ACC_SCALE : inc;
}

export interface RedeemFeeQuote {
  newBaseBps: bigint;
  feeBps: bigint;
  feeAusd: bigint;
  netAusd: bigint;
  collateralOut: bigint;
}

/** Quotes a redemption using 1e18 base rate capped at maxFee - minFee (H-03 / ECON-07). */
export function quoteRedemption(params: {
  ausdAmount: bigint;
  baseRateBps: bigint | number;
  secSinceLastRedeem: bigint | number;
  halfLifeSec?: bigint | number;
  branchDebtAusd: bigint;
  minFeeBps?: bigint | number;
  maxFeeBps?: bigint | number;
  priceUsd8: bigint;
  collDecimals: number;
}): RedeemFeeQuote {
  const minFee = BigInt(params.minFeeBps ?? 50);
  const maxFee = BigInt(params.maxFeeBps ?? 500);
  const maxBaseBps = maxFee > minFee ? maxFee - minFee : 0n;
  const maxBaseE18 = maxBaseBps * BPS_TO_E18;
  const decayedE18 = decayBaseRateBps(
    BigInt(params.baseRateBps) * BPS_TO_E18,
    params.secSinceLastRedeem,
    params.halfLifeSec ?? DEFAULT_REDEEM_HALF_LIFE_SEC
  );
  const rawBaseE18 = decayedE18 + baseRateIncreaseE18(params.ausdAmount, params.branchDebtAusd);
  const cappedBaseE18 = maxBaseE18 > 0n && rawBaseE18 > maxBaseE18 ? maxBaseE18 : rawBaseE18 > ACC_SCALE ? ACC_SCALE : rawBaseE18;
  const newBase = divCeil(cappedBaseE18, BPS_TO_E18);
  let feeBps = minFee + newBase;
  if (feeBps < minFee) feeBps = minFee;
  if (feeBps > maxFee) feeBps = maxFee;
  const feeAusd = mulDivCeil(params.ausdAmount, feeBps, BPS_SCALE);
  const netAusd = params.ausdAmount - feeAusd;
  const collateralOut =
    params.priceUsd8 === 0n
      ? 0n
      : mulDivFloor(netAusd * USD_TO_AUSD_FACTOR, pow10(params.collDecimals), params.priceUsd8);
  return { newBaseBps: newBase, feeBps, feeAusd, netAusd, collateralOut };
}

// ---------------- PSM ----------------

/** Converts an amount between decimal scales (floor or ceil). */
export function normalizeDecimals(amount: bigint, fromDec: number, toDec: number, roundUp = false): bigint {
  if (fromDec === toDec) return amount;
  if (toDec > fromDec) return amount * pow10(toDec - fromDec);
  const d = pow10(fromDec - toDec);
  return roundUp ? divCeil(amount, d) : amount / d;
}

/** Remaining PSM mint room: `min(hardCap, supply * maxSupplyBps / BPS) - minted` (floored at 0). */
export function psmMintRoomAusd(mintedAusd: bigint, totalSupplyAusd: bigint, hardCapAusd: bigint, maxSupplyBps: bigint | number): bigint {
  const dyn = mulDivFloor(totalSupplyAusd, BigInt(maxSupplyBps), BPS_SCALE);
  const cap = dyn < hardCapAusd ? dyn : hardCapAusd;
  return cap > mintedAusd ? cap - mintedAusd : 0n;
}

export interface PSMSwapQuote {
  grossOut: bigint;
  feeOut: bigint;
  netOut: bigint;
  effectiveFeeBps?: bigint;
}

/** SwapInToAUSD quote: asset (tokenDecimals) → aUSD (6 dec), base fee + soft-depeg surcharge below $1.00 (ceil). */
export function quotePsmSwapIn(
  amountIn: bigint,
  tokenDecimals: number,
  feeInBps: bigint | number,
  priceUsd8: bigint = PRICE_SCALE
): PSMSwapQuote {
  const gross = normalizeDecimals(amountIn, tokenDecimals, AUSD_DECIMALS, false);
  let effFeeBps = BigInt(feeInBps);
  if (priceUsd8 > 0n && priceUsd8 < PRICE_SCALE) {
    effFeeBps += mulDivCeil(PRICE_SCALE - priceUsd8, BPS_SCALE, PRICE_SCALE);
  }
  const fee = mulDivCeil(gross, effFeeBps, BPS_SCALE);
  return { grossOut: gross, feeOut: fee, netOut: gross - fee, effectiveFeeBps: effFeeBps };
}

/** SwapOutFromAUSD quote: aUSD → asset, fee charged on output (asset floored). */
export function quotePsmSwapOut(ausdIn: bigint, tokenDecimals: number, feeOutBps: bigint | number): PSMSwapQuote {
  const fee = mulDivCeil(ausdIn, BigInt(feeOutBps), BPS_SCALE);
  const netAusd = ausdIn - fee;
  return {
    grossOut: normalizeDecimals(ausdIn, AUSD_DECIMALS, tokenDecimals, false),
    feeOut: normalizeDecimals(fee, AUSD_DECIMALS, tokenDecimals, true),
    netOut: normalizeDecimals(netAusd, AUSD_DECIMALS, tokenDecimals, false),
  };
}

/** Evaluates the 4 mandatory SwapInToAUSD gates (docs/TECHNICAL_SPEC.md §3.6). */
export function evaluatePsmGates(params: {
  paused: boolean;
  pausedIn: boolean;
  porHealthy: boolean;
  porReason: string;
  backingRatioBps: bigint;
  feedPriceUsd8: bigint;
  minFeedUsd8: bigint;
  mintedAusd: bigint;
  requestedAusd: bigint;
  totalSupplyAusd: bigint;
  hardCapAusd: bigint;
  maxSupplyBps: bigint | number;
}): { gates: PSMGate[]; swapInAllowed: boolean; swapOutAllowed: boolean } {
  const dynCap = mulDivFloor(params.totalSupplyAusd, BigInt(params.maxSupplyBps), BPS_SCALE);
  const after = params.mintedAusd + params.requestedAusd;
  const supplyOk = after <= dynCap;
  const hardOk = after <= params.hardCapAusd;
  const gates: PSMGate[] = [
    {
      id: "por",
      label: "PoR Bridge Health",
      ok: params.porHealthy,
      detail: params.porHealthy
        ? `IBCUSDC_BRIDGE backing ${formatBps(params.backingRatioBps)}`
        : `BLOCKED (${params.porReason})`,
    },
    {
      id: "depeg",
      label: "USDC Depeg Guard ≥ $0.985",
      ok: params.feedPriceUsd8 >= params.minFeedUsd8,
      detail: `USDC/USD $${formatUnits(params.feedPriceUsd8, 8, 4)}`,
    },
    {
      id: "supplyCap",
      label: `≤ ${formatBps(BigInt(params.maxSupplyBps), 0)} Supply Cap`,
      ok: supplyOk,
      detail: `${formatUnits(after, AUSD_DECIMALS, 0)} / ${formatUnits(dynCap, AUSD_DECIMALS, 0)} aUSD`,
    },
    {
      id: "hardCap",
      label: "Hard Cap",
      ok: hardOk,
      detail: `${formatUnits(after, AUSD_DECIMALS, 0)} / ${formatUnits(params.hardCapAusd, AUSD_DECIMALS, 0)} aUSD`,
    },
  ];
  const notPaused = !params.paused && !params.pausedIn;
  return { gates, swapInAllowed: notPaused && gates.every((g) => g.ok), swapOutAllowed: !params.paused };
}

// ---------------- Stability Pool APR ----------------

/**
 * SP APR (bps) = 75% of annual borrower interest / deposits + annualised
 * liquidation discount gains / deposits.
 */
export function stabilityPoolAprBps(params: {
  branchDebtAusd: bigint;
  avgRateBps: bigint | number;
  depositsAusd: bigint;
  annualLiquidationGainUsd8?: bigint;
}): { interestAprBps: bigint; liquidationAprBps: bigint; totalAprBps: bigint } {
  if (params.depositsAusd === 0n) return { interestAprBps: 0n, liquidationAprBps: 0n, totalAprBps: 0n };
  const annualInterest = mulDivFloor(params.branchDebtAusd, BigInt(params.avgRateBps), BPS_SCALE);
  const spShare = mulDivFloor(annualInterest, SP_INTEREST_SHARE_BPS, BPS_SCALE);
  const interestApr = mulDivFloor(spShare, BPS_SCALE, params.depositsAusd);
  const liqGainAusd = (params.annualLiquidationGainUsd8 ?? 0n) / USD_TO_AUSD_FACTOR;
  const liqApr = mulDivFloor(liqGainAusd, BPS_SCALE, params.depositsAusd);
  return { interestAprBps: interestApr, liquidationAprBps: liqApr, totalAprBps: interestApr + liqApr };
}

// ---------------- Formatting ----------------

/** Formats a fixed-point bigint with `decimals` places, trimming to `maxFrac` (floor). */
export function formatUnits(value: bigint, decimals: number, maxFrac = decimals, group = true): string {
  const neg = value < 0n;
  const abs = neg ? -value : value;
  const base = pow10(decimals);
  const whole = abs / base;
  let frac = (abs % base).toString().padStart(decimals, "0").slice(0, Math.max(0, maxFrac));
  frac = frac.replace(/0+$/, "");
  const wholeStr = group ? whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",") : whole.toString();
  return `${neg ? "-" : ""}${wholeStr}${frac ? "." + frac : ""}`;
}

/** Parses a user decimal string into a fixed-point bigint (truncates extra precision). */
export function parseUnits(input: string, decimals: number): bigint {
  const s = input.trim().replace(/,/g, "");
  if (s === "" || s === ".") return 0n;
  if (!/^\d*(\.\d*)?$/.test(s)) throw new Error(`invalid decimal amount: "${input}"`);
  const [w = "0", f = ""] = s.split(".");
  const frac = (f + "0".repeat(decimals)).slice(0, decimals);
  return BigInt(w || "0") * pow10(decimals) + BigInt(frac || "0");
}

/** `15000n` → `"150.00%"` (fixed `frac` decimals). */
export function formatBps(bps: bigint | number, frac = 2): string {
  const b = BigInt(bps);
  if (b >= ICR_INFINITE) return "∞";
  const neg = b < 0n;
  const abs = neg ? -b : b;
  const whole = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const f = (abs % 100n).toString().padStart(2, "0");
  const fracStr = frac <= 0 ? "" : "." + (f + "0".repeat(Math.max(0, frac - 2))).slice(0, frac);
  return `${neg ? "-" : ""}${whole}${fracStr}%`;
}
