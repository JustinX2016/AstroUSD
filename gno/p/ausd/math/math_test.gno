package math

import (
	"testing"

	"gno.land/p/astrooracle/types_v2"
	"gno.land/p/ausd/fp"
	"gno.land/p/ausd/types"
)

const (
	maxU = ^uint64(0)
	e18  = fp.AccScale
	e9   = fp.ScaleFactor
)

func u(v uint64) types_v2.U128 { return fp.U128From64(v) }

func absDiff(a, b uint64) uint64 {
	if a > b {
		return a - b
	}
	return b - a
}

// =====================================================================================
// Valuation, ICR / TCR
// =====================================================================================

func TestCollValueAndICR(t *testing.T) {
	// 1000 GNOT (6 dec) @ $2.50 = $2500
	v := CollValueUsd8(1_000_000_000, 250_000_000, 6)
	if v.Hi != 0 || v.Lo != 250_000_000_000 {
		t.Fatalf("coll value %s", fp.U128String(v))
	}
	// debt 1000 aUSD -> ICR 250%
	if icr := ICRBps(1_000_000_000, 250_000_000, 6, 1_000_000_000); icr != 25_000 {
		t.Fatalf("icr=%d", icr)
	}
	// floor: 1 ugnot @ $1 vs 3 units debt -> 1e8/1e6=100 usd8 *100/3 = 3333
	if icr := ICRBps(1, 100_000_000, 6, 3); icr != 3_333 {
		t.Fatalf("icr floor=%d", icr)
	}
	// 18 decimals: 1.5 ETH @ $3000 = $4500 ; debt 3000 aUSD -> 150%
	if icr := ICRBps(1_500_000_000_000_000_000, 300_000_000_000, 18, 3_000_000_000); icr != 15_000 {
		t.Fatalf("icr 18dec=%d", icr)
	}
	// 24 decimals (> 19 digit divisor path): 2e24 units = 2 tokens @ $10 = $20
	v24 := CollValueUsd8(2_000_000_000_000_000_000, 1_000_000_000, 21) // 2e18 / 1e21 * 1e9 = 2e6
	if v24.Lo != 2_000_000 {
		t.Fatalf("21-dec value %s", fp.U128String(v24))
	}
	if x, ok := CollValueUsd8U64(maxU, maxU, 0); ok || x != 0 {
		t.Fatalf("U64 narrow must fail")
	}
	// debt 0 -> infinite; saturation on huge collateral
	if ICRBps(1, 1, 6, 0) != MaxICR {
		t.Fatalf("debt 0")
	}
	if ICRBps(maxU, maxU, 0, 1) != MaxICR {
		t.Fatalf("saturate")
	}
	if TCRBps(3_000_000_000, 250_000_000, 6, 5_000_000_000) != 15_000 {
		t.Fatalf("tcr")
	}
	if !MeetsCR(15_000, 15_000) || MeetsCR(14_999, 15_000) {
		t.Fatalf("MeetsCR")
	}
}

func TestMCRBoundsAreTight(t *testing.T) {
	type c struct {
		coll, price uint64
		dec         uint8
		mcr         uint64
	}
	cases := []c{
		{1_000_000_000, 250_000_000, 6, 15_000},
		{123_456_789, 333_333_333, 6, 15_000},
		{1_500_000_000_000_000_000, 312_345_678_901, 18, 12_500},
		{7, 99_999_999, 6, 11_000},
		{987_654_321_987, 1, 8, 14_000},
	}
	for i, k := range cases {
		maxDebt := MaxDebtForCollateral(k.coll, k.price, k.dec, k.mcr)
		if maxDebt > 0 && ICRBps(k.coll, k.price, k.dec, maxDebt) < k.mcr {
			t.Fatalf("case %d: maxDebt breaks MCR", i)
		}
		if ICRBps(k.coll, k.price, k.dec, maxDebt+1) >= k.mcr {
			t.Fatalf("case %d: maxDebt not tight", i)
		}
	}
	debts := []uint64{1, 3, 100_000_000, 1_234_567_891, 500_000_000_000}
	for _, d := range debts {
		for _, k := range cases {
			minColl, ok := MinCollateralForDebt(d, k.price, k.dec, k.mcr)
			if !ok {
				// only acceptable when even MaxUint64 collateral cannot back the debt
				if MaxDebtForCollateral(maxU, k.price, k.dec, k.mcr) >= d {
					t.Fatalf("minColl spurious overflow d=%d", d)
				}
				continue
			}
			if ICRBps(minColl, k.price, k.dec, d) < k.mcr {
				t.Fatalf("minColl does not satisfy MCR d=%d", d)
			}
			if minColl > 0 && ICRBps(minColl-1, k.price, k.dec, d) >= k.mcr {
				t.Fatalf("minColl not tight d=%d coll=%d", d, minColl)
			}
		}
	}
	if _, ok := MinCollateralForDebt(1, 0, 6, 15_000); ok {
		t.Fatalf("zero price must fail")
	}
	if x, ok := MinCollateralForDebt(0, 1, 6, 15_000); !ok || x != 0 {
		t.Fatalf("zero debt")
	}
	if _, ok := MinCollateralForDebt(maxU, 1, 30, 15_000); ok {
		t.Fatalf("overflow must fail")
	}
	if MaxDebtForCollateral(1, 1, 0, 0) != maxU {
		t.Fatalf("mcr 0")
	}
}

func TestAusdToCollateral(t *testing.T) {
	// 100 aUSD @ GNOT $2.50 -> 40 GNOT
	if c, ok := AusdToCollateral(100_000_000, 250_000_000, 6, false); !ok || c != 40_000_000 {
		t.Fatalf("40 GNOT got %d", c)
	}
	// 100 aUSD @ ETH $3000 (18 dec) -> 0.0333.. ETH floor/ceil
	f, ok1 := AusdToCollateral(100_000_000, 300_000_000_000, 18, false)
	c, ok2 := AusdToCollateral(100_000_000, 300_000_000_000, 18, true)
	if !ok1 || !ok2 || f != 33_333_333_333_333_333 || c != f+1 {
		t.Fatalf("eth floor=%d ceil=%d", f, c)
	}
	if _, ok := AusdToCollateral(1, 0, 6, false); ok {
		t.Fatalf("zero price")
	}
	if x, ok := AusdToCollateral(0, 1, 6, true); !ok || x != 0 {
		t.Fatalf("zero")
	}
	if _, ok := AusdToCollateral(maxU, 1, 18, false); ok {
		t.Fatalf("overflow")
	}
}

// =====================================================================================
// Interest, borrow index, rate-change fee, fee split
// =====================================================================================

func TestAccruedInterest(t *testing.T) {
	// 1000 aUSD at 5%/yr for 1 year = 50 aUSD exactly
	if i, ok := AccruedInterest(1_000_000_000, 500, int64(fp.SecPerYear)); !ok || i != 50_000_000 {
		t.Fatalf("1y interest %d", i)
	}
	// 1 second always rounds up to >= 1 unit
	if i, ok := AccruedInterest(1_000_000_000, 500, 1); !ok || i != 2 {
		t.Fatalf("1s interest %d", i) // 1e9*500/3.1536e11 = 1.585 -> 2
	}
	if i, ok := AccruedInterest(1, 1, 1); !ok || i != 1 {
		t.Fatalf("dust interest rounds up, got %d", i)
	}
	if i, ok := AccruedInterest(1_000_000_000, 500, 0); !ok || i != 0 {
		t.Fatalf("dt 0")
	}
	if i, ok := AccruedInterest(1_000_000_000, 500, -100); !ok || i != 0 {
		t.Fatalf("dt negative")
	}
	if _, ok := AccruedInterest(maxU, maxU, int64(^uint64(0)>>1)); ok {
		t.Fatalf("overflow must fail")
	}
	// exact 192-bit path: max principal, 50% for 1 year = max/2 (ceil)
	if i, ok := AccruedInterest(maxU, 5_000, int64(fp.SecPerYear)); !ok || i != maxU/2+1 {
		t.Fatalf("max principal interest %d", i)
	}
	if d, ok := TotalDebt(100, 20, 3); !ok || d != 123 {
		t.Fatalf("TotalDebt")
	}
	if _, ok := TotalDebt(maxU, 1, 0); ok {
		t.Fatalf("TotalDebt overflow")
	}
	if _, ok := TotalDebt(maxU-1, 1, 1); ok {
		t.Fatalf("TotalDebt overflow 2")
	}
	if d, ok := VaultTotalDebt(1_000_000_000, 5, 500, 100, 100+int64(fp.SecPerYear)); !ok || d != 1_050_000_005 {
		t.Fatalf("VaultTotalDebt %d", d)
	}
}

func TestAggregateInterestAndIndex(t *testing.T) {
	debts := []uint64{1_000_000_000, 250_000_000, 7_777_777}
	rates := []uint64{500, 1_200, 50}
	var sum types_v2.U128
	var indiv uint64
	dt := int64(86_400 * 30)
	for i := range debts {
		sum, _ = fp.AddU128(sum, WeightedDebtRate(debts[i], rates[i]))
		x, _ := AccruedInterest(debts[i], rates[i], dt)
		indiv += x
	}
	agg, ok := AggregateInterest(sum, dt)
	if !ok || agg > indiv || indiv-agg > uint64(len(debts)) {
		t.Fatalf("aggregate %d vs individual %d", agg, indiv)
	}
	if a, ok := AggregateInterest(sum, 0); !ok || a != 0 {
		t.Fatalf("agg dt 0")
	}
	// AggregateInterestFloorWithRem conservation across frequent streaming vs single vault accrual
	var rem, streamed uint64
	for step := 0; step < 30; step++ {
		var q uint64
		q, rem, ok = AggregateInterestFloorWithRem(sum, 86_400, rem)
		if !ok || rem >= interestDenom {
			t.Fatalf("stream step %d: q=%d rem=%d ok=%v", step, q, rem, ok)
		}
		streamed += q
	}
	if streamed > indiv || indiv-streamed > uint64(len(debts)) {
		t.Fatalf("streamed floor=%d vs individual ceil=%d", streamed, indiv)
	}
	// index: 10% for one year -> 1.1
	idx, ok := AccrueBorrowIndex(u(e18), 1_000, int64(fp.SecPerYear))
	if !ok || idx.Lo != 1_100_000_000_000_000_000 {
		t.Fatalf("index %s", fp.U128String(idx))
	}
	// rounding up: 1 second at 1 bps
	idx2, _ := AccrueBorrowIndex(u(e18), 1, 1)
	if idx2.Lo != e18+3_170_980 { // 1e18*1/3.1536e11 = 3170979.198 -> 3170980
		t.Fatalf("index ceil %s", fp.U128String(idx2))
	}
	if same, _ := AccrueBorrowIndex(u(e18), 1_000, 0); same.Lo != e18 {
		t.Fatalf("dt 0 index")
	}
	if _, ok := AccrueBorrowIndex(u(e18), maxU, 2); ok {
		t.Fatalf("rate*dt overflow")
	}
	if _, ok := AccrueBorrowIndex(types_v2.U128{Hi: maxU, Lo: maxU}, 10_000, int64(fp.SecPerYear)); ok {
		t.Fatalf("index overflow")
	}
}

func TestRateChangeFee(t *testing.T) {
	cd := types.DefaultRateCooldownSec
	// 1000 aUSD, old=400, new=1000, inside 7 days: 1e9*1000*604800/3.1536e11 = 1917808.2 -> 1917809
	fee, ok := RateChangeFee(1_000_000_000, 400, 1_000, 1_000_000, 1_000_000-100, cd)
	if !ok || fee != 1_917_809 {
		t.Fatalf("fee %d", fee)
	}
	// Down-jump anti-evasion (ECON-05): jumping 800 bps -> 50 bps inside cooldown pays 7d at 800 bps!
	downFee, ok := RateChangeFee(1_000_000_000, 800, 50, 1_000_000, 1_000_000-10, cd)
	upFee, _ := RateChangeFee(1_000_000_000, 50, 800, 1_000_000, 1_000_000-10, cd)
	if !ok || downFee != upFee || downFee != 1_534_247 {
		t.Fatalf("down-jump fee mismatch: down=%d up=%d", downFee, upFee)
	}
	// exactly at cooldown boundary -> free
	if fee, _ := RateChangeFee(1_000_000_000, 400, 1_000, 1_000_000+cd, 1_000_000, cd); fee != 0 {
		t.Fatalf("boundary fee %d", fee)
	}
	if fee, _ := RateChangeFee(1_000_000_000, 400, 1_000, 1_000_000+cd-1, 1_000_000, cd); fee == 0 {
		t.Fatalf("1s before boundary must charge")
	}
	if fee, _ := RateChangeFee(1_000_000_000, 400, 1_000, 5, 0, 0); fee != 0 {
		t.Fatalf("cooldown disabled")
	}
	if !InRateCooldown(10, 5, 6) || InRateCooldown(11, 5, 6) {
		t.Fatalf("InRateCooldown")
	}
	if _, ok := RateChangeFee(maxU, maxU, maxU, 1, 0, types.MaxRateCooldownSec); ok {
		t.Fatalf("overflow")
	}
}

func TestSplitFeeConservation(t *testing.T) {
	sp, res, eco := SplitFee(100)
	if sp != 75 || res != 15 || eco != 10 {
		t.Fatalf("100 split %d/%d/%d", sp, res, eco)
	}
	sp, res, eco = SplitFee(1)
	if sp != 0 || eco != 0 || res != 1 {
		t.Fatalf("dust goes to reserve")
	}
	vals := []uint64{0, 1, 7, 99, 1_917_809, 123_456_789_012, maxU}
	for _, v := range vals {
		sp, res, eco := SplitFee(v)
		if sp+res+eco != v {
			t.Fatalf("split not conserved for %d", v)
		}
		if res < eco || sp < res && v >= 100 {
			t.Fatalf("split ordering for %d", v)
		}
	}
	if x, _ := ApplyBpsFloor(999, 5_000); x != 499 {
		t.Fatalf("ApplyBpsFloor")
	}
	if x, _ := ApplyBpsCeil(999, 5_000); x != 500 {
		t.Fatalf("ApplyBpsCeil")
	}
}

// =====================================================================================
// Stability Pool — unit cases
// =====================================================================================

func TestSPBasicOffsetAndYield(t *testing.T) {
	st := NewSPState()
	if st.P != e18 || st.Validate() != nil {
		t.Fatalf("fresh state")
	}
	st, _ = SPAddDeposit(st, 1_000_000_000) // 1000 aUSD, single depositor snapshot P=1e18, S=0
	// liquidate 400 aUSD debt for 200 GNOT
	r, err := SPOffset(st, 400_000_000, 200_000_000)
	if err != nil || r.Depleted || r.SEpoch != 0 || r.SScale != 0 {
		t.Fatalf("offset err=%v", err)
	}
	if r.State.P != 600_000_000_000_000_000 || r.State.TotalDeposits != 600_000_000 {
		t.Fatalf("P=%d TD=%d", r.State.P, r.State.TotalDeposits)
	}
	// S delta = 200e6*1e18/1e9 * 1e18 / 1e18 = 2e17
	if r.SDelta.Lo != 200_000_000_000_000_000 {
		t.Fatalf("SDelta %s", fp.U128String(r.SDelta))
	}
	comp := SPCompoundedDeposit(1_000_000_000, e18, 0, 0, r.State)
	if comp != 600_000_000 {
		t.Fatalf("compounded %d", comp)
	}
	gain, ok := SPGain(1_000_000_000, e18, u(0), r.SDelta, u(0))
	if !ok || gain != 200_000_000 {
		t.Fatalf("coll gain %d", gain)
	}
	// yield 30 aUSD
	y, err := SPDistributeYield(r.State, 30_000_000)
	if err != nil || y.ToReserve != 0 {
		t.Fatalf("yield err")
	}
	yg, ok := SPGain(1_000_000_000, e18, u(0), y.BDelta, u(0))
	if !ok || yg != 30_000_000 {
		t.Fatalf("yield gain %d", yg)
	}
	// debt == 0 offset: P unchanged, collateral still distributed
	r2, err := SPOffset(r.State, 0, 10)
	if err != nil || r2.State.P != r.State.P || r2.State.TotalDeposits != r.State.TotalDeposits {
		t.Fatalf("zero-debt offset")
	}
}

func TestSPErrorsAndReserveRouting(t *testing.T) {
	st := NewSPState()
	if _, err := SPOffset(st, 1, 1); err != types.ErrEmptyPool {
		t.Fatalf("empty pool")
	}
	st, _ = SPAddDeposit(st, 10)
	if _, err := SPOffset(st, 11, 1); err != types.ErrOffsetExceedsPool {
		t.Fatalf("offset > TD")
	}
	bad := st
	bad.P = 0
	if _, err := SPOffset(bad, 1, 1); err != types.ErrInvariantViolation {
		t.Fatalf("P=0 must be rejected")
	}
	bad.P = e18 + 1
	if _, err := SPDistributeYield(bad, 1); err != types.ErrInvariantViolation {
		t.Fatalf("P>1e18 must be rejected")
	}
	empty := NewSPState()
	y, err := SPDistributeYield(empty, 777)
	if err != nil || y.ToReserve != 777 || !y.BDelta.IsZero() {
		t.Fatalf("empty pool yield must go to reserve")
	}
	if _, err := SPAddDeposit(st, maxU); err != types.ErrOverflow {
		t.Fatalf("deposit overflow")
	}
	if SPRemoveDeposit(st, 100).TotalDeposits != 0 {
		t.Fatalf("remove saturates")
	}
	if EpochScaleKey(1, 2) != "00000000000000000001:00000000000000000002" {
		t.Fatalf("key format %s", EpochScaleKey(1, 2))
	}
	if !(EpochScaleKey(1, 9) < EpochScaleKey(1, 10) && EpochScaleKey(1, 99) < EpochScaleKey(2, 0)) {
		t.Fatalf("key ordering")
	}
	if EpochScaleKey(maxU, maxU) != "18446744073709551615:18446744073709551615" {
		t.Fatalf("max key")
	}
}

func TestSPFullEpochDepletion(t *testing.T) {
	st := NewSPState()
	st, _ = SPAddDeposit(st, 500_000_000)
	st.LastCollError, st.LastYieldError = 3, 4
	r, err := SPOffset(st, 500_000_000, 250_000_000)
	if err != nil || !r.Depleted {
		t.Fatalf("expected depletion")
	}
	ns := r.State
	if ns.TotalDeposits != 0 || ns.Epoch != 1 || ns.Scale != 0 || ns.P != e18 {
		t.Fatalf("post-depletion state %+v", ns)
	}
	if ns.LastCollError != 0 || ns.LastDebtError != 0 || ns.LastYieldError != 0 {
		t.Fatalf("errors must reset on epoch change")
	}
	if r.SEpoch != 0 || r.SScale != 0 {
		t.Fatalf("S delta must be keyed to the pre-depletion epoch")
	}
	// old-epoch depositor: deposit 0, full collateral gain at old (epoch, scale)
	if SPCompoundedDeposit(500_000_000, e18, 0, 0, ns) != 0 {
		t.Fatalf("old-epoch deposit must be 0")
	}
	g, ok := SPGain(500_000_000, e18, u(0), r.SDelta, u(0))
	if !ok || g != 250_000_000 {
		t.Fatalf("depletion gain %d", g)
	}
	// new epoch deposits work normally
	ns, _ = SPAddDeposit(ns, 100)
	r2, err := SPOffset(ns, 50, 0)
	if err != nil || r2.State.Epoch != 1 || r2.State.P != e18/2 {
		t.Fatalf("new epoch offset")
	}
	if SPCompoundedDeposit(100, e18, 1, 0, r2.State) != 50 {
		t.Fatalf("new epoch compounded")
	}
	// future-epoch / future-scale snapshots are rejected (0)
	if SPCompoundedDeposit(100, e18, 2, 0, r2.State) != 0 || SPCompoundedDeposit(100, e18, 1, 3, r2.State) != 0 {
		t.Fatalf("future snapshot must be 0")
	}
	// corrupt snapshot (snapP << P) overflowing uint64 fails closed to 0
	fresh := NewSPState()
	if SPCompoundedDeposit(maxU, 1, 0, 0, fresh) != 0 {
		t.Fatalf("dScale=0 overflow must fail closed")
	}
	bumped := fresh
	bumped.Scale = 1
	if SPCompoundedDeposit(maxU, 1, 0, 0, bumped) != 0 {
		t.Fatalf("dScale=1 overflow must fail closed")
	}
}

func TestSPProductFactorZeroDust(t *testing.T) {
	// TD > 1e18 units and debt = TD-1 makes ceil(loss) == 1e18 -> treated as depletion with dust
	st := NewSPState()
	st, _ = SPAddDeposit(st, 2_000_000_000_000_000_000)
	r, err := SPOffset(st, 1_999_999_999_999_999_999, 0)
	if err != nil || !r.Depleted || r.DustAusd != 1 || r.State.Epoch != 1 || r.State.TotalDeposits != 0 {
		t.Fatalf("npf==0 must deplete with dust: err=%v depl=%v dust=%d", err, r.Depleted, r.DustAusd)
	}
}

func TestSPSingleScaleBump(t *testing.T) {
	st := NewSPState()
	st, _ = SPAddDeposit(st, 1_000_000_000_000) // 1e12 units (A)
	// offset TD-1 -> loss = 1e18 - 1e6, npf = 1e6 -> prod 1e24 -> /1e18 = 1e6 < 1e9 -> P = 1e15, Scale 1
	r, err := SPOffset(st, 999_999_999_999, 0)
	if err != nil || r.Depleted || r.State.Scale != 1 || r.State.P != 1_000_000_000_000_000 {
		t.Fatalf("scale bump: scale=%d P=%d err=%v", r.State.Scale, r.State.P, err)
	}
	if r.State.TotalDeposits != 1 {
		t.Fatalf("TD %d", r.State.TotalDeposits)
	}
	// depositor A at scale 0: floor(1e12 * 1e15 / (1e18 * 1e9)) = 1
	if c := SPCompoundedDeposit(1_000_000_000_000, e18, 0, 0, r.State); c != 1 {
		t.Fatalf("dScale=1 compounded %d", c)
	}
	if r.State.Validate() != nil {
		t.Fatalf("P bounds")
	}
}

func TestSPDoubleScaleBumpInOneOffset(t *testing.T) {
	st := NewSPState()
	st, _ = SPAddDeposit(st, 1_000_000_000_000) // A: 1e12
	// leave 2000 units: loss = 1e18 - 2e9 -> P = 2e9 (no bump)
	r, err := SPOffset(st, 1_000_000_000_000-2_000, 0)
	if err != nil || r.State.P != 2_000_000_000 || r.State.Scale != 0 {
		t.Fatalf("P=%d scale=%d", r.State.P, r.State.Scale)
	}
	st = r.State
	// B deposits so TD = 1e10, snapshot at P = 2e9, scale 0
	st, _ = SPAddDeposit(st, 10_000_000_000-2_000)
	// offset TD-1: loss = 1e18 - 1e8 -> npf = 1e8 -> prod = 2e17 -> scale +2, P = 2e17
	r, err = SPOffset(st, 10_000_000_000-1, 0)
	if err != nil || r.Depleted {
		t.Fatalf("unexpected depletion err=%v", err)
	}
	if r.State.Scale != 2 || r.State.P != 200_000_000_000_000_000 {
		t.Fatalf("double bump: scale=%d P=%d", r.State.Scale, r.State.P)
	}
	if r.State.Validate() != nil || r.State.TotalDeposits != 1 {
		t.Fatalf("post double bump state")
	}
	// depositors at scale 0 are now dScale = 2 -> 0 (safe rounding)
	if SPCompoundedDeposit(10_000_000_000-2_000, 2_000_000_000, 0, 0, r.State) != 0 {
		t.Fatalf("dScale>=2 must be 0")
	}
	// a fresh deposit after the bump compounds normally
	st, _ = SPAddDeposit(r.State, 1_000)
	r, _ = SPOffset(st, 501, 0)
	if c := SPCompoundedDeposit(1_000, 200_000_000_000_000_000, 0, 2, r.State); c > 500 || c < 499 {
		t.Fatalf("post-bump compounded %d", c)
	}
}

func TestSPMultiScaleCascade(t *testing.T) {
	// Repeatedly drain 99.9999% and top up; P must stay within [1e9, 1e18] through many scales.
	st := NewSPState()
	st, _ = SPAddDeposit(st, 1_000_000_000_000)
	maxScale := uint64(0)
	for i := 0; i < 12; i++ {
		td := st.TotalDeposits
		debt := td - td/1_000_000 - 1
		if debt == 0 || debt >= td {
			debt = td / 2
		}
		r, err := SPOffset(st, debt, 1_000)
		if err != nil {
			t.Fatalf("round %d err %v", i, err)
		}
		if r.State.Validate() != nil {
			t.Fatalf("round %d P out of bounds %d", i, r.State.P)
		}
		if r.State.Scale < st.Scale && !r.Depleted {
			t.Fatalf("scale must be monotonic within an epoch")
		}
		st = r.State
		if st.Scale > maxScale {
			maxScale = st.Scale
		}
		st, _ = SPAddDeposit(st, 1_000_000_000_000)
	}
	if maxScale < 4 {
		t.Fatalf("expected several scale bumps, got %d", maxScale)
	}
}

func TestSPGainAcrossScaleBoundary(t *testing.T) {
	// Depositor snapshots at (0,0); a scale bump happens and more collateral lands at (0,1).
	st := NewSPState()
	st, _ = SPAddDeposit(st, 1_000_000_000_000)
	r1, _ := SPOffset(st, 999_999_999_900, 1_000_000) // npf = 1e8 -> bump to scale 1
	if r1.State.Scale != 1 {
		t.Fatalf("expected scale 1")
	}
	sAt0 := r1.SDelta
	r2, _ := SPOffset(r1.State, 50, 1_000) // lands at (0,1)
	if r2.SScale != 1 {
		t.Fatalf("second delta must key to scale 1")
	}
	sAt1 := r2.SDelta
	g, ok := SPGain(1_000_000_000_000, e18, u(0), sAt0, sAt1)
	if !ok {
		t.Fatalf("gain overflow")
	}
	// sole depositor must receive (almost) all collateral, never more
	if g > 1_001_000 || g < 1_000_998 {
		t.Fatalf("cross-scale gain %d", g)
	}
	if _, ok := SPGain(1, e18, u(5), u(4), u(0)); ok {
		t.Fatalf("accumulator going backwards must fail")
	}
	if _, ok := SPGain(maxU, e9, u(0), types_v2.U128{Hi: maxU, Lo: maxU}, u(0)); ok {
		t.Fatalf("gain overflow must fail")
	}
	if g, ok := SPGain(0, e18, u(0), u(100), u(0)); !ok || g != 0 {
		t.Fatalf("zero initial")
	}
}

func TestSPRoundingBoundsSingleDepositor(t *testing.T) {
	// compounded deposit after a partial offset is within [TD-debt-tolerance, TD-debt]
	seed := uint64(0x9e3779b97f4a7c15)
	for i := 0; i < 60; i++ {
		seed = seed*6364136223846793005 + 1442695040888963407
		td := 1 + (seed>>20)%1_000_000_000_000_000
		seed = seed*6364136223846793005 + 1442695040888963407
		debt := (seed >> 11) % td
		st, _ := SPAddDeposit(NewSPState(), td)
		r, err := SPOffset(st, debt, 0)
		if err != nil {
			t.Fatalf("err %v", err)
		}
		c := SPCompoundedDeposit(td, e18, 0, 0, r.State)
		exact := td - debt
		if c > exact {
			t.Fatalf("compounded %d exceeds exact %d (td=%d debt=%d)", c, exact, td, debt)
		}
		tol := uint64(2) + td/e9
		if exact-c > tol {
			t.Fatalf("compounded %d too far below exact %d (td=%d debt=%d)", c, exact, td, debt)
		}
	}
}

// =====================================================================================
// Stability Pool — multi-depositor conservation simulation
// =====================================================================================

type simDep struct {
	initial, p, epoch, scale uint64
	s, b                     types_v2.U128
}

type spSim struct {
	t          *testing.T
	st         SPState
	S, B       map[string]types_v2.U128
	deps       []*simDep
	collAdded  uint64
	collPaid   uint64
	yieldAdded uint64
	yieldPaid  uint64
	reserve    uint64
	dust       uint64
}

func newSim(t *testing.T, n int) *spSim {
	s := &spSim{t: t, st: NewSPState(), S: map[string]types_v2.U128{}, B: map[string]types_v2.U128{}}
	for i := 0; i < n; i++ {
		s.deps = append(s.deps, &simDep{})
	}
	return s
}

func (s *spSim) sum(m map[string]types_v2.U128, e, sc uint64) types_v2.U128 {
	return m[EpochScaleKey(e, sc)]
}

func (s *spSim) pending(d *simDep) (comp, coll, yield uint64) {
	if d.initial == 0 {
		return 0, 0, 0
	}
	comp = SPCompoundedDeposit(d.initial, d.p, d.epoch, d.scale, s.st)
	var ok bool
	coll, ok = SPGain(d.initial, d.p, d.s, s.sum(s.S, d.epoch, d.scale), s.sum(s.S, d.epoch, d.scale+1))
	if !ok {
		s.t.Fatalf("coll gain overflow")
	}
	yield, ok = SPGain(d.initial, d.p, d.b, s.sum(s.B, d.epoch, d.scale), s.sum(s.B, d.epoch, d.scale+1))
	if !ok {
		s.t.Fatalf("yield gain overflow")
	}
	return
}

func (s *spSim) settle(d *simDep) uint64 {
	comp, coll, yield := s.pending(d)
	s.collPaid += coll
	s.yieldPaid += yield
	return comp
}

func (s *spSim) snapshot(d *simDep, initial uint64) {
	d.initial = initial
	d.p = s.st.P
	d.epoch = s.st.Epoch
	d.scale = s.st.Scale
	d.s = s.sum(s.S, s.st.Epoch, s.st.Scale)
	d.b = s.sum(s.B, s.st.Epoch, s.st.Scale)
}

func (s *spSim) deposit(i int, amt uint64) {
	d := s.deps[i]
	comp := s.settle(d)
	var err error
	s.st, err = SPAddDeposit(s.st, amt)
	if err != nil {
		s.t.Fatalf("deposit err %v", err)
	}
	s.snapshot(d, comp+amt)
}

func (s *spSim) withdraw(i int) {
	d := s.deps[i]
	comp := s.settle(d)
	s.st = SPRemoveDeposit(s.st, comp)
	s.snapshot(d, 0)
}

func (s *spSim) offset(debt, coll uint64) {
	r, err := SPOffset(s.st, debt, coll)
	if err != nil {
		s.t.Fatalf("offset err %v (td=%d debt=%d)", err, s.st.TotalDeposits, debt)
	}
	k := EpochScaleKey(r.SEpoch, r.SScale)
	nv, ok := fp.AddU128(s.S[k], r.SDelta)
	if !ok {
		s.t.Fatalf("S overflow")
	}
	s.S[k] = nv
	s.collAdded += coll
	s.dust += r.DustAusd
	s.st = r.State
}

func (s *spSim) yield(y uint64) {
	r, err := SPDistributeYield(s.st, y)
	if err != nil {
		s.t.Fatalf("yield err %v", err)
	}
	k := EpochScaleKey(r.BEpoch, r.BScale)
	nv, ok := fp.AddU128(s.B[k], r.BDelta)
	if !ok {
		s.t.Fatalf("B overflow")
	}
	s.B[k] = nv
	s.yieldAdded += y
	s.reserve += r.ToReserve
	s.st = r.State
}

func (s *spSim) check(step int) {
	if err := s.st.Validate(); err != nil {
		s.t.Fatalf("step %d: P out of bounds %d", step, s.st.P)
	}
	var sumComp, sumColl, sumYield uint64
	for _, d := range s.deps {
		c, cg, yg := s.pending(d)
		sumComp += c
		sumColl += cg
		sumYield += yg
	}
	if sumComp > s.st.TotalDeposits {
		s.t.Fatalf("step %d: sum compounded %d > TD %d", step, sumComp, s.st.TotalDeposits)
	}
	if s.collPaid+sumColl > s.collAdded {
		s.t.Fatalf("step %d: collateral claims %d > added %d", step, s.collPaid+sumColl, s.collAdded)
	}
	if s.yieldPaid+sumYield+s.reserve > s.yieldAdded {
		s.t.Fatalf("step %d: yield claims %d > added %d", step, s.yieldPaid+sumYield+s.reserve, s.yieldAdded)
	}
}

func TestSPConservationSimulation(t *testing.T) {
	sim := newSim(t, 5)
	seed := uint64(42)
	next := func() uint64 {
		seed = seed*6364136223846793005 + 1442695040888963407
		return seed >> 17
	}
	epochs, maxScale := uint64(0), uint64(0)
	for step := 0; step < 160; step++ {
		op := next() % 10
		i := int(next() % uint64(len(sim.deps)))
		switch {
		case op < 4:
			sim.deposit(i, 10_000_000+next()%5_000_000_000)
		case op < 5:
			sim.withdraw(i)
		case op < 8:
			if sim.st.TotalDeposits == 0 {
				continue
			}
			td := sim.st.TotalDeposits
			var debt uint64
			switch next() % 4 {
			case 0:
				debt = td // full depletion
			case 1:
				debt = td - 1 - (next() % 3) // near-total -> scale bumps
				if debt >= td {
					debt = td / 2
				}
			default:
				debt = next() % td
			}
			sim.offset(debt, next()%3_000_000_000)
		default:
			sim.yield(next() % 50_000_000)
		}
		sim.check(step)
		if sim.st.Epoch > epochs {
			epochs = sim.st.Epoch
		}
		if sim.st.Scale > maxScale {
			maxScale = sim.st.Scale
		}
	}
	// drain everyone; all claims must remain within pool reserves
	for i := range sim.deps {
		sim.withdraw(i)
	}
	sim.check(9999)
	if epochs == 0 {
		t.Fatalf("simulation never exercised an epoch reset")
	}
	if maxScale == 0 {
		t.Fatalf("simulation never exercised a scale bump")
	}
}

func TestSPDeepOffsetNoRefundRegression(t *testing.T) {
	// go-mathfuzz corpus 76dd7d3b7c583311: with a debt-error refund the TD-1 offset left
	// npf above the exact ratio and the final depletion over-credited collateral.
	sim := newSim(t, 1)
	sim.deposit(0, 9_644_335_137_171_882)
	sim.offset(1_163_106_817_542_928, 610_776_716_807)
	sim.check(1)
	sim.offset(8_481_228_319_628_953, 95_472_800_892_423) // TD - 1
	sim.check(2)
	if sim.st.TotalDeposits != 1 {
		t.Fatalf("expected TD=1, got %d", sim.st.TotalDeposits)
	}
	sim.offset(1, 730_657_175_078_407) // depletion
	sim.check(3)
	_, cg, _ := sim.pending(sim.deps[0])
	if cg > sim.collAdded {
		t.Fatalf("collateral gain %d > added %d", cg, sim.collAdded)
	}
	// virtual deposit after deep offsets never exceeds TD: sum(I*P/P_u) <= TD
	st, _ := SPAddDeposit(NewSPState(), 9_644_335_137_171_882)
	r1, _ := SPOffset(st, 1_163_106_817_542_928, 0)
	r2, _ := SPOffset(r1.State, 8_481_228_319_628_953, 0)
	if c := SPCompoundedDeposit(9_644_335_137_171_882, e18, 0, 0, r2.State); c > r2.State.TotalDeposits {
		t.Fatalf("compounded %d > TD %d", c, r2.State.TotalDeposits)
	}
}

func TestSPProportionalSharesNoLoss(t *testing.T) {
	sim := newSim(t, 3)
	sim.deposit(0, 1_000_000_000)
	sim.deposit(1, 3_000_000_000)
	sim.deposit(2, 6_000_000_000)
	sim.offset(5_000_000_000, 1_000_000_000) // 50% loss, 1000 coll
	sim.yield(100_000_000)
	exp := []uint64{500_000_000, 1_500_000_000, 3_000_000_000}
	expColl := []uint64{100_000_000, 300_000_000, 600_000_000}
	expYield := []uint64{10_000_000, 30_000_000, 60_000_000}
	for i, d := range sim.deps {
		c, cg, yg := sim.pending(d)
		if absDiff(c, exp[i]) > 1 || c > exp[i] {
			t.Fatalf("dep %d compounded %d", i, c)
		}
		if absDiff(cg, expColl[i]) > 1 || cg > expColl[i] {
			t.Fatalf("dep %d coll %d", i, cg)
		}
		if absDiff(yg, expYield[i]) > 1 || yg > expYield[i] {
			t.Fatalf("dep %d yield %d", i, yg)
		}
	}
	sim.check(0)
}

func TestSPYieldErrorTracking(t *testing.T) {
	// 3 equal depositors, 1 unit of yield distributed 3 times: error carry makes it exactly 1 each
	sim := newSim(t, 3)
	for i := 0; i < 3; i++ {
		sim.deposit(i, 1_000_000)
	}
	for k := 0; k < 3_000_000; k += 1_000_000 {
		sim.yield(1_000_000)
	}
	for i, d := range sim.deps {
		_, _, yg := sim.pending(d)
		if yg != 1_000_000 && yg != 999_999 {
			t.Fatalf("dep %d yield %d", i, yg)
		}
	}
	sim.check(0)
}

// =====================================================================================
// Debt redistribution (L_Coll / L_Debt)
// =====================================================================================

func TestRedistribution(t *testing.T) {
	var st RedistState
	st, err := Redistribute(st, 10, 1_000, 3)
	if err != nil {
		t.Fatalf("err %v", err)
	}
	var sumColl, sumDebt uint64
	for i := 0; i < 3; i++ {
		c, d, err := PendingRedist(1, st, u(0), u(0))
		if err != nil {
			t.Fatalf("pending err")
		}
		sumColl += c
		sumDebt += d
	}
	if sumColl > 10 || sumColl < 9 {
		t.Fatalf("coll distributed %d", sumColl)
	}
	if sumDebt < 1_000 || sumDebt > 1_003 {
		t.Fatalf("debt owed %d (must cover redistributed debt)", sumDebt)
	}
	// error carry: 3 x (1 unit over stake 3) accumulates exactly 1e18 per... stake 3 -> 1/3 each
	var s2 RedistState
	for i := 0; i < 3; i++ {
		s2, _ = Redistribute(s2, 1, 1, 3)
	}
	if s2.LColl.Lo != e18 || s2.LDebt.Lo != e18 || s2.ErrorColl != 0 || s2.ErrorDebt != 0 {
		t.Fatalf("error carry: L=%s err=%d", fp.U128String(s2.LColl), s2.ErrorColl)
	}
	// stake-weighted: stakes 1 & 2, debt 300 -> 100 / 200
	var s3 RedistState
	s3, _ = Redistribute(s3, 0, 300, 3)
	d1, _ := PendingRedistDebt(1, s3.LDebt, u(0))
	d2, _ := PendingRedistDebt(2, s3.LDebt, u(0))
	if d1 != 100 || d2 != 200 {
		t.Fatalf("weighted %d %d", d1, d2)
	}
	// snapshot excludes earlier redistributions
	snap := s3.LDebt
	s3, _ = Redistribute(s3, 0, 30, 3)
	if d, _ := PendingRedistDebt(3, s3.LDebt, snap); d != 30 {
		t.Fatalf("snapshot delta %d", d)
	}
	if _, err := Redistribute(s3, 1, 1, 0); err != types.ErrDivisionByZero {
		t.Fatalf("zero stake")
	}
	if _, ok := PendingRedistColl(1, u(1), u(2)); ok {
		t.Fatalf("snapshot > L must fail")
	}
	if _, ok := PendingRedistDebt(maxU, types_v2.U128{Hi: maxU}, u(0)); ok {
		t.Fatalf("pending overflow must fail")
	}
	big := RedistState{LColl: types_v2.U128{Hi: maxU, Lo: maxU}}
	if _, err := Redistribute(big, 1, 0, 1); err != types.ErrOverflow {
		t.Fatalf("L overflow must fail")
	}
}

// =====================================================================================
// Redemption base rate decay & fees
// =====================================================================================

func TestExpAndHalfLifeFactor(t *testing.T) {
	if ExpNegE18(0) != e18 {
		t.Fatalf("e^0")
	}
	// e^-1 = 0.367879441171442321...
	if absDiff(ExpNegE18(e18-1), 367_879_441_171_442_321) > 1_000 {
		t.Fatalf("e^-1 = %d", ExpNegE18(e18-1))
	}
	if ExpNegE18(maxU) != ExpNegE18(e18-1) {
		t.Fatalf("clamp")
	}
	h := types.DefaultRedeemHalfLifeSec
	type c struct {
		r   int64
		exp uint64
	}
	cases := []c{
		{h / 2, 707_106_781_186_547_524},     // 2^-0.5
		{h / 4, 840_896_415_253_714_543},     // 2^-0.25
		{3 * h / 4, 594_603_557_501_360_533}, // 2^-0.75
		{0, e18},
	}
	for _, k := range cases {
		f := HalfLifeFactorE18(k.r, h)
		if absDiff(f, k.exp) > 1_000_000 { // < 1e-12 relative
			t.Fatalf("2^-(%d/%d) = %d want %d", k.r, h, f, k.exp)
		}
	}
	if HalfLifeFactorE18(5, 0) != e18 || HalfLifeFactorE18(-5, h) != e18 {
		t.Fatalf("degenerate inputs")
	}
	if HalfLifeFactorE18(h+10, h) != HalfLifeFactorE18(h-1, h) {
		t.Fatalf("r clamp")
	}
}

func TestDecayBaseRate(t *testing.T) {
	h := types.DefaultRedeemHalfLifeSec
	if DecayBaseRate(10_000, h, h) != 5_000 {
		t.Fatalf("1 half-life")
	}
	if DecayBaseRate(10_000, 2*h, h) != 2_500 {
		t.Fatalf("2 half-lives")
	}
	if DecayBaseRate(10_000, h/2, h) != 7_071 {
		t.Fatalf("half half-life = %d", DecayBaseRate(10_000, h/2, h))
	}
	// 1.5 half-lives: floor(10000 * 0.70710678 / 2) = 3535
	if DecayBaseRate(10_000, h+h/2, h) != 3_535 {
		t.Fatalf("1.5 half-lives = %d", DecayBaseRate(10_000, h+h/2, h))
	}
	if DecayBaseRate(10_000, 0, h) != 10_000 || DecayBaseRate(10_000, -1, h) != 10_000 {
		t.Fatalf("no time elapsed")
	}
	if DecayBaseRate(10_000, 100, 0) != 10_000 {
		t.Fatalf("invalid half-life keeps base")
	}
	if DecayBaseRate(maxU, 64*h, h) != 0 || DecayBaseRate(10_000, 20*h, h) != 0 {
		t.Fatalf("long decay -> 0")
	}
	if DecayBaseRate(maxU, h, h) != maxU>>1 {
		t.Fatalf("max base one half-life")
	}
	if DecayBaseRate(0, h, h) != 0 {
		t.Fatalf("zero base")
	}
	// monotone non-increasing in dt and never above base (high-precision base)
	bases := []uint64{e18, 10_000, 777}
	for _, b := range bases {
		prev := b
		for dt := int64(0); dt <= 3*h; dt += h / 97 {
			d := DecayBaseRate(b, dt, h)
			if d > prev {
				t.Fatalf("decay not monotone at dt=%d base=%d: %d > %d", dt, b, d, prev)
			}
			prev = d
		}
	}
}

func TestBaseRateIncreaseAndFees(t *testing.T) {
	// redeem 1% of branch debt -> +50 bps
	if BaseRateIncrease(1_000, 100_000) != 50 {
		t.Fatalf("increase")
	}
	if BaseRateIncrease(1, 1_000_000_000_000) != 1 {
		t.Fatalf("increase rounds up")
	}
	if BaseRateIncrease(0, 100) != 0 || BaseRateIncrease(5, 0) != fp.BpsScale {
		t.Fatalf("edge increases")
	}
	if BaseRateIncrease(maxU, 1) != fp.BpsScale {
		t.Fatalf("increase cap")
	}
	h := types.DefaultRedeemHalfLifeSec
	if UpdateBaseRateOnRedeem(200, h, h, 1_000, 100_000) != 150 {
		t.Fatalf("decay then bump")
	}
	if UpdateBaseRateOnRedeem(9_990, 0, h, 1_000, 100_000) != fp.BpsScale {
		t.Fatalf("base capped at 100%%")
	}
	if RedeemFeeBps(0, 50, 500) != 50 || RedeemFeeBps(100, 50, 500) != 150 || RedeemFeeBps(1_000, 50, 500) != 500 {
		t.Fatalf("fee clamp")
	}
	if RedeemFeeBps(maxU, 50, 500) != 500 {
		t.Fatalf("fee overflow clamp")
	}
	if f, ok := RedeemFeeAusd(1_000_000_001, 50); !ok || f != 5_000_001 {
		t.Fatalf("fee amount ceil %d", f)
	}
	if f, ok := RedeemFeeAusd(1_000_000_000, 50); !ok || f != 5_000_000 {
		t.Fatalf("fee amount exact %d", f)
	}

	// E18 base rate precision: 450 dust calls of 1 micro-aUSD against 100k aUSD MUST stay < 1 bps (H-03)
	var dustBase uint64
	for i := 0; i < 450; i++ {
		dustBase = UpdateBaseRateE18OnRedeem(dustBase, 0, h, 1, 100_000_000_000, 450*BpsToE18)
	}
	if BaseRateE18ToBpsCeil(dustBase) > 1 {
		t.Fatalf("450 dust redeems inflated bps to %d", BaseRateE18ToBpsCeil(dustBase))
	}
	// Capped at 450 bps (4.50e16): no multi-day overhang -> after 1 half-life (6h), fee strictly drops below 500 bps (ECON-07)
	maxBaseE18 := 450 * BpsToE18
	satBase := UpdateBaseRateE18OnRedeem(0, 0, h, 100_000_000_000, 100_000_000_000, maxBaseE18)
	if satBase != maxBaseE18 || RedeemFeeBpsFromE18(satBase, 50, 500) != 500 {
		t.Fatalf("saturated base %d", satBase)
	}
	decayed := DecayBaseRate(satBase, h, h)
	if feeAfter := RedeemFeeBpsFromE18(decayed, 50, 500); feeAfter != 275 {
		t.Fatalf("expected immediate decay from 500 to 275 bps after 1 half-life, got %d", feeAfter)
	}
}
