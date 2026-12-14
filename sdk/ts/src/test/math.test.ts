import { test } from "node:test";
import assert from "node:assert/strict";
import {
  accruedInterest,
  bucketizeQueue,
  collValueUsd8,
  decayBaseRateBps,
  divCeil,
  evaluatePsmGates,
  formatBps,
  formatUnits,
  ICR_INFINITE,
  icrBps,
  liquidationPriceUsd8,
  maxMintableAusd,
  minCollateralFor,
  parseUnits,
  psmMintRoomAusd,
  quotePsmSwapIn,
  quotePsmSwapOut,
  quoteRedemption,
  rateChangeFeeAusd,
  redemptionRisk,
  splitInterest,
  stabilityPoolAprBps,
  suggestSafeRateBps,
  usd8ToAusd6Ceil,
  usd8ToAusd6Floor,
  vaultIcrBps,
} from "../math.js";
import type { RedemptionQueueBand } from "../types.js";

const A = 1_000_000n; // 1 aUSD

test("collateral valuation floors and ICR follows spec formula", () => {
  // 1000 GNOT @ $1.50 → $1500 (usd8)
  assert.equal(collValueUsd8(1000n * A, 150_000_000n, 6), 150_000_000_000n);
  // 1 wei of wETH @ $3000 floors to 0
  assert.equal(collValueUsd8(1n, 300_000_000_000n, 18), 0n);
  // ICR = 1500 / 1000 = 150.00%
  assert.equal(icrBps(150_000_000_000n, 1000n * A), 15000n);
  assert.equal(vaultIcrBps(1000n * A, 150_000_000n, 6, 1000n * A), 15000n);
  assert.equal(icrBps(1n, 0n), ICR_INFINITE);
  // floor: 1499.99999999 / 1000 → 14999
  assert.equal(icrBps(149_999_999_999n, 1000n * A), 14999n);
});

test("usd8 ↔ aUSD6 rounding", () => {
  assert.equal(usd8ToAusd6Floor(199n), 1n);
  assert.equal(usd8ToAusd6Ceil(199n), 2n);
  assert.equal(usd8ToAusd6Ceil(200n), 2n);
  assert.equal(divCeil(0n, 7n), 0n);
});

test("interest accrual rounds up and is zero for dt<=0", () => {
  // 10,000 aUSD @ 5% for 1 year = 500 aUSD
  assert.equal(accruedInterest(10_000n * A, 500, 31_536_000), 500n * A);
  // 1 second on 1 aUSD @ 0.5% → ceil(tiny) = 1 micro
  assert.equal(accruedInterest(A, 50, 1), 1n);
  assert.equal(accruedInterest(A, 50, 0), 0n);
  assert.equal(accruedInterest(0n, 50, 100), 0n);
});

test("max mintable / min collateral / liquidation price are consistent", () => {
  const coll = 1000n * A;
  const price = 150_000_000n; // $1.50
  const max = maxMintableAusd(coll, price, 6, 15000, 10n * A);
  assert.equal(max, 990n * A); // 1000 total - 10 gas reserve
  const minColl = minCollateralFor(1000n * A, price, 6, 15000);
  assert.equal(minColl, 1000n * A);
  assert.ok(vaultIcrBps(minColl, price, 6, 1000n * A) >= 15000n);
  assert.equal(liquidationPriceUsd8(coll, 6, 1000n * A, 15000), 150_000_000n);
  // wETH 18 decimals: 1 wETH @ $3000, MCR 125% → max total debt 2400
  assert.equal(maxMintableAusd(10n ** 18n, 300_000_000_000n, 18, 12500, 10n * A), 2390n * A);
});

test("rate change cooldown fee honors custom cooldownSec", () => {
  // 10,000 aUSD, new rate 5%, inside cooldown → 7 days of interest, ceil
  const fee = rateChangeFeeAusd(10_000n * A, 500, 3600);
  assert.equal(fee, divCeil(10_000n * A * 500n * 604_800n, 10_000n * 31_536_000n));
  assert.equal(rateChangeFeeAusd(10_000n * A, 500, 604_800), 0n);
  // Custom 3-day cooldown scales by cd (259_200), not hardcoded 7d
  const fee3d = rateChangeFeeAusd(10_000n * A, 500, 100, 259_200);
  assert.equal(fee3d, divCeil(10_000n * A * 500n * 259_200n, 10_000n * 31_536_000n));
  // ECON-05: Down-jump 2000 -> 50 inside cooldown still charges on max(2000, 50) = 2000 bps
  const feeDown = rateChangeFeeAusd(10_000n * A, 50, 100, 604_800, 2000);
  assert.equal(feeDown, divCeil(10_000n * A * 2000n * 604_800n, 10_000n * 31_536_000n));
  assert.equal(rateChangeFeeAusd(10_000n * A, 500, 0, 0), 0n);
});

test("interest split 75/15/10 conserves total and gives dust to reserve", () => {
  for (const x of [0n, 1n, 7n, 999n, 123_456_789n]) {
    const s = splitInterest(x);
    assert.equal(s.sp + s.reserve + s.ecosystem, x);
    assert.ok(s.reserve >= 0n);
  }
  assert.deepEqual(splitInterest(100n), { sp: 75n, reserve: 15n, ecosystem: 10n });
  // Parity with p/ausd/math/interest.gno:92-97: 1 unit floors sp=0, eco=0 -> reserve=1
  assert.deepEqual(splitInterest(1n), { sp: 0n, reserve: 1n, ecosystem: 0n });
  assert.deepEqual(splitInterest(7n), { sp: 5n, reserve: 2n, ecosystem: 0n });
});

const bands: RedemptionQueueBand[] = [
  { rateBps: 100, debtAusd: 100_000n * A, vaultCount: 3 },
  { rateBps: 300, debtAusd: 200_000n * A, vaultCount: 5 },
  { rateBps: 450, debtAusd: 424_000n * A, vaultCount: 9 },
  { rateBps: 800, debtAusd: 276_000n * A, vaultCount: 4 },
];

test("redemption risk: % of debt ahead in queue", () => {
  const r = redemptionRisk(bands, 450);
  assert.equal(r.totalDebtAusd, 1_000_000n * A);
  assert.equal(r.debtAheadAusd, 724_000n * A);
  assert.equal(r.pctAheadBps, 7240); // "72.4% of debt ahead of you"
  assert.equal(r.level, "safe");
  assert.equal(redemptionRisk(bands, 50).pctAheadBps, 0);
  assert.equal(redemptionRisk(bands, 50).level, "danger");
  assert.equal(redemptionRisk(bands, 150).level, "caution"); // 10%
  assert.equal(redemptionRisk([], 100).pctAheadBps, 10000);
});

test("suggestSafeRateBps finds the lowest rate above the 15% zone", () => {
  assert.equal(suggestSafeRateBps(bands, 1500, 50, 5000, 10), 300);
  assert.equal(suggestSafeRateBps(bands, 10000, 50, 900, 10), 800);
  assert.equal(suggestSafeRateBps(bands, 10001, 50, 900, 10), 900);
});

test("bucketizeQueue groups vaults into bands", () => {
  const b = bucketizeQueue(
    [
      { rateBps: 120, debtAusd: 5n },
      { rateBps: 149, debtAusd: 5n },
      { rateBps: 50, debtAusd: 1n },
    ],
    50
  );
  assert.deepEqual(b, [
    { rateBps: 50, debtAusd: 1n, vaultCount: 1 },
    { rateBps: 100, debtAusd: 10n, vaultCount: 2 },
  ]);
});

test("base rate decay: exact half-lives, monotone, bounded", () => {
  assert.equal(decayBaseRateBps(400, 43_200, 43_200), 200n);
  assert.equal(decayBaseRateBps(400, 86_400, 43_200), 100n);
  assert.equal(decayBaseRateBps(400, 0, 43_200), 400n);
  assert.equal(decayBaseRateBps(400, 64 * 43_200, 43_200), 0n);
  let prev = 10_000n;
  for (let dt = 0; dt <= 200_000; dt += 997) {
    const v = decayBaseRateBps(10_000, dt, 43_200);
    assert.ok(v <= prev, `non-monotone at dt=${dt}`);
    assert.ok(v >= 0n);
    prev = v;
  }
  // ~0.5^(0.5) ≈ 0.7071 → Taylor approx within 1%
  const mid = decayBaseRateBps(10_000, 21_600, 43_200);
  assert.ok(mid > 7000n && mid < 7150n, `mid=${mid}`);
});

test("redemption quote clamps fee to [min,max] and floors collateral", () => {
  const q = quoteRedemption({
    ausdAmount: 1000n * A,
    baseRateBps: 0,
    secSinceLastRedeem: 0,
    branchDebtAusd: 1_000_000n * A,
    priceUsd8: 150_000_000n,
    collDecimals: 6,
  });
  // bump = ceil(1000*10000 / 2_000_000) = 5 bps → fee = 55 bps
  assert.equal(q.feeBps, 55n);
  assert.equal(q.feeAusd, 5_500_000n);
  assert.equal(q.netAusd, 994_500_000n);
  assert.equal(q.collateralOut, 663_000_000n); // 994.5 / 1.5 GNOT
  const big = quoteRedemption({
    ausdAmount: 500_000n * A,
    baseRateBps: 400,
    secSinceLastRedeem: 0,
    branchDebtAusd: 1_000_000n * A,
    priceUsd8: 150_000_000n,
    collDecimals: 6,
  });
  assert.equal(big.feeBps, 500n);
  // 0 redeemed produces 0 bump even when branchDebt == 0 (matches redemption.gno:71)
  const zeroRedeem = quoteRedemption({
    ausdAmount: 0n,
    baseRateBps: 0,
    secSinceLastRedeem: 0,
    branchDebtAusd: 0n,
    priceUsd8: 150_000_000n,
    collDecimals: 6,
  });
  assert.equal(zeroRedeem.newBaseBps, 0n);
  assert.equal(zeroRedeem.feeBps, 50n);
  // H-03 / ECON-07: huge redemption clamps base at maxFee - minFee (450 bps), and default half-life is 6h (21_600s)
  assert.equal(big.newBaseBps, 450n);
  assert.equal(decayBaseRateBps(400, 21_600), 200n);
  const dust = quoteRedemption({
    ausdAmount: 10_000n, // $0.01
    baseRateBps: 0,
    secSinceLastRedeem: 0,
    branchDebtAusd: 1_000_000n * A,
    priceUsd8: 150_000_000n,
    collDecimals: 6,
  });
  assert.equal(dust.newBaseBps, 1n); // ceil(0.5e18 * 1e4 / 1e12) = 5e9 -> ceil(/1e14) = 1 bps only once, NOT 1 bps per micro-dust loop
});

test("PSM quotes and cap room", () => {
  const inQ = quotePsmSwapIn(1000n * A, 6, 10);
  assert.equal(inQ.netOut, 999n * A);
  assert.equal(inQ.effectiveFeeBps, 10n);
  // Dynamic soft-depeg surcharge: $0.990 -> 10 + 100 = 110 bps; $0.985 -> 10 + 150 = 160 bps
  const depeg99 = quotePsmSwapIn(1000n * A, 6, 10, 99_000_000n);
  assert.equal(depeg99.effectiveFeeBps, 110n);
  assert.equal(depeg99.netOut, 989n * A);
  const depeg985 = quotePsmSwapIn(10_000n * A, 6, 10, 98_500_000n);
  assert.equal(depeg985.effectiveFeeBps, 160n);
  assert.equal(depeg985.netOut, 9840n * A);
  const outQ = quotePsmSwapOut(1000n * A, 6, 10);
  assert.equal(outQ.netOut, 999n * A);
  // 18-dec asset in
  assert.equal(quotePsmSwapIn(10n ** 18n, 18, 0).netOut, A);
  // room = min(250k, 25% * 600k = 150k) - 100k = 50k
  assert.equal(psmMintRoomAusd(100_000n * A, 600_000n * A, 250_000n * A, 2500), 50_000n * A);
  assert.equal(psmMintRoomAusd(300_000n * A, 600_000n * A, 250_000n * A, 2500), 0n);
});

test("PSM 4-gate evaluation: depeg blocks swap-in but not swap-out", () => {
  const base = {
    paused: false,
    pausedIn: false,
    porHealthy: true,
    porReason: "ok",
    backingRatioBps: 10_000n,
    feedPriceUsd8: 100_000_000n,
    minFeedUsd8: 98_500_000n,
    mintedAusd: 50_000n * A,
    requestedAusd: 1_000n * A,
    totalSupplyAusd: 1_000_000n * A,
    hardCapAusd: 250_000n * A,
    maxSupplyBps: 2500,
  };
  const ok = evaluatePsmGates(base);
  assert.equal(ok.gates.length, 4);
  assert.deepEqual(ok.gates.map((g) => g.id), ["por", "depeg", "supplyCap", "hardCap"]);
  assert.ok(ok.swapInAllowed);
  const depeg = evaluatePsmGates({ ...base, feedPriceUsd8: 95_000_000n });
  assert.equal(depeg.swapInAllowed, false);
  assert.equal(depeg.swapOutAllowed, true);
  assert.equal(depeg.gates.find((g) => g.id === "depeg")!.ok, false);
  const exploit = evaluatePsmGates({ ...base, porHealthy: false, porReason: "undercollateralized_circuit_breaker" });
  assert.equal(exploit.swapInAllowed, false);
  const cap = evaluatePsmGates({ ...base, mintedAusd: 249_500n * A, totalSupplyAusd: 2_000_000n * A });
  assert.equal(cap.gates.find((g) => g.id === "hardCap")!.ok, false);
  assert.equal(evaluatePsmGates({ ...base, pausedIn: true }).swapInAllowed, false);
});

test("stability pool APR: 75% of borrow interest + liquidation gains", () => {
  const r = stabilityPoolAprBps({
    branchDebtAusd: 1_000_000n * A,
    avgRateBps: 600,
    depositsAusd: 500_000n * A,
    annualLiquidationGainUsd8: 10_000n * 100_000_000n, // $10k
  });
  // 60k interest * 75% = 45k / 500k = 9.00%
  assert.equal(r.interestAprBps, 900n);
  assert.equal(r.liquidationAprBps, 200n);
  assert.equal(r.totalAprBps, 1100n);
  assert.equal(stabilityPoolAprBps({ branchDebtAusd: 1n, avgRateBps: 1, depositsAusd: 0n }).totalAprBps, 0n);
});

test("formatting helpers", () => {
  assert.equal(formatUnits(1_234_567_890n, 6, 2), "1,234.56");
  assert.equal(formatUnits(1_000_000n, 6), "1");
  assert.equal(formatUnits(-1_500_000n, 6), "-1.5");
  assert.equal(parseUnits("1,234.5678919", 6), 1_234_567_891n);
  assert.equal(parseUnits("", 6), 0n);
  assert.equal(parseUnits(".5", 18), 5n * 10n ** 17n);
  assert.throws(() => parseUnits("1e5", 6));
  assert.equal(formatBps(15000), "150.00%");
  assert.equal(formatBps(2500, 0), "25%");
  assert.equal(formatBps(7240, 1), "72.4%");
  assert.equal(formatBps(ICR_INFINITE), "∞");
});
