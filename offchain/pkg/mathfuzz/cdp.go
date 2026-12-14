package mathfuzz

import "errors"

// ErrDivByZero is returned when a required denominator is zero.
var ErrDivByZero = errors.New("mathfuzz: division by zero")

// CollValueUsd8 = floor(collAmount * priceUsd8 / 10^collDec) (spec §2.3.1).
// ok=false if the result does not fit in uint64.
func CollValueUsd8(collAmount, priceUsd8 uint64, collDec uint8) (uint64, bool) {
	if collAmount == 0 || priceUsd8 == 0 {
		return 0, true
	}
	q := DivPow10U128(Mul64(collAmount, priceUsd8), collDec, false)
	if !q.IsUint64() {
		return 0, false
	}
	return q.Lo, true
}

// AccruedInterest = ceil(principal * annualRateBps * dt / (BpsScale * SecPerYear)).
// dt <= 0 accrues nothing. ok=false on uint64 overflow of the result.
func AccruedInterest(principal, annualRateBps uint64, dt int64) (uint64, bool) {
	if dt <= 0 || principal == 0 || annualRateBps == 0 {
		return 0, true
	}
	return MulDivU128x64ToU64Ceil(Mul64(principal, annualRateBps), uint64(dt), BpsScale*SecPerYear)
}

// TotalDebtAusd = principal + pendingRedistDebt + accruedInterest (checked).
func TotalDebtAusd(principal, pendingRedistDebt, accrued uint64) (uint64, bool) {
	s, ok := AddU64(principal, pendingRedistDebt)
	if !ok {
		return 0, false
	}
	return AddU64(s, accrued)
}

// ICRBps = floor(collValueUsd8 * BpsScale / (totalDebtAusd * UsdToAusdFactor)),
// computed exactly as floor(collValueUsd8 * 100 / totalDebtAusd). A zero debt
// (or a ratio above uint64) saturates to MaxUint64 ("infinite" ratio).
func ICRBps(collValueUsd8, totalDebtAusd uint64) uint64 {
	if totalDebtAusd == 0 {
		return MaxUint64
	}
	q, ok := MulDiv64Floor(collValueUsd8, BpsScale/UsdToAusdFactor, totalDebtAusd)
	if !ok {
		return MaxUint64
	}
	return q
}

// TCRBps is the branch-level ratio; same rounding as ICRBps.
func TCRBps(totalCollValueUsd8, totalDebtAusd uint64) uint64 {
	return ICRBps(totalCollValueUsd8, totalDebtAusd)
}

// VaultICRBps prices collateral and returns its ICR in bps.
func VaultICRBps(collAmount, priceUsd8 uint64, collDec uint8, totalDebtAusd uint64) (uint64, bool) {
	v, ok := CollValueUsd8(collAmount, priceUsd8, collDec)
	if !ok {
		return 0, false
	}
	return ICRBps(v, totalDebtAusd), true
}

// MeetsRatio reports icrBps >= minBps. Because ICRBps floors, a true result
// implies the exact rational ratio is >= minBps (protocol-safe).
func MeetsRatio(icrBps, minBps uint64) bool { return icrBps >= minBps }

// RateChangeFeeAusd charges ceil(totalDebt * max(oldRateBps, newRateBps) * cooldownSec /
// (BpsScale * SecPerYear)) when now - lastRateChange < cooldownSec, else 0 (ECON-05).
func RateChangeFeeAusd(totalDebtAusd, oldRateBps, newRateBps uint64, lastRateChange, now, cooldownSec int64) (uint64, bool) {
	if cooldownSec <= 0 || now-lastRateChange >= cooldownSec {
		return 0, true
	}
	effRate := MaxU64(oldRateBps, newRateBps)
	if totalDebtAusd == 0 || effRate == 0 {
		return 0, true
	}
	return MulDivU128x64ToU64Ceil(Mul64(totalDebtAusd, effRate), uint64(cooldownSec), BpsScale*SecPerYear)
}

// Interest revenue split (RISK_AND_TOKENOMICS §3).
const (
	SplitSPBps        uint64 = 7_500
	SplitReserveBps   uint64 = 1_500
	SplitEcosystemBps uint64 = 1_000
)

// SplitInterest splits amount 75% SP / 15% Reserve / 10% Ecosystem. SP and
// Ecosystem shares are floored; Reserve receives the rounding remainder so the
// three parts always sum exactly to amount.
func SplitInterest(amount uint64) (sp, reserve, eco uint64) {
	sp, _ = MulDiv64Floor(amount, SplitSPBps, BpsScale)
	eco, _ = MulDiv64Floor(amount, SplitEcosystemBps, BpsScale)
	reserve = amount - sp - eco
	return sp, reserve, eco
}

// Redistribution tracks Liquity-style debt redistribution accumulators
// (BranchState.RedistCollPerDebt = L_Coll, RedistDebtPerDebt = L_Debt).
type Redistribution struct {
	LColl   U128
	LDebt   U128
	ErrColl uint64 // carry, always < last totalStake
	ErrDebt uint64
}

// Distribute spreads coll and debt over totalStake:
// num = x*1e18 + err; perUnit = floor(num/totalStake); err = num - perUnit*totalStake.
// Zero coll or debt leaves the corresponding accumulator and carry untouched (parity with gno/p/ausd/math).
func (r *Redistribution) Distribute(coll, debt, totalStake uint64) error {
	if totalStake == 0 {
		return ErrDivByZero
	}
	lc, ec := r.LColl, r.ErrColl
	if coll > 0 {
		var ok bool
		lc, ec, ok = accumulatePerUnit(r.LColl, coll, r.ErrColl, totalStake)
		if !ok {
			return ErrOverflow
		}
	}
	ld, ed := r.LDebt, r.ErrDebt
	if debt > 0 {
		var ok bool
		ld, ed, ok = accumulatePerUnit(r.LDebt, debt, r.ErrDebt, totalStake)
		if !ok {
			return ErrOverflow
		}
	}
	r.LColl, r.ErrColl, r.LDebt, r.ErrDebt = lc, ec, ld, ed
	return nil
}

func accumulatePerUnit(acc U128, x, carry, total uint64) (U128, uint64, bool) {
	num, ov := Mul64(x, AccScale).Add(U128From64(carry))
	if ov {
		return U128{}, 0, false
	}
	per, rem := num.Div64(total)
	s, ov := acc.Add(per)
	if ov {
		return U128{}, 0, false
	}
	return s, rem, true
}

// PendingRedistColl = floor(stake * (L - snapshot) / 1e18).
func PendingRedistColl(stake uint64, l, snapshot U128) (uint64, bool) {
	d, ok := SubU128(l, snapshot)
	if !ok {
		return 0, false
	}
	return MulDivU128x64ToU64Floor(d, stake, AccScale)
}

// PendingRedistDebt = ceil(stake * (L - snapshot) / 1e18).
func PendingRedistDebt(stake uint64, l, snapshot U128) (uint64, bool) {
	d, ok := SubU128(l, snapshot)
	if !ok {
		return 0, false
	}
	return MulDivU128x64ToU64Ceil(d, stake, AccScale)
}
