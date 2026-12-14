package mathfuzz

// Ln2Scaled is ln(2) * 1e18 (0.693147180559945309...).
const Ln2Scaled uint64 = 693_147_180_559_945_309

// Redemption base-rate parameters.
const (
	// RedeemBumpNumeratorBps: delta = ceil(redeemed * 5000 / branchDebt),
	// i.e. redeemed / (2 * branchDebt) * BpsScale rounded up.
	RedeemBumpNumeratorBps uint64 = BpsScale / 2
	// MaxBaseRateBps caps the base rate at 100%.
	MaxBaseRateBps uint64 = BpsScale
)

// ExpNegScaled returns floor-truncated exp(-y/1e18) * 1e18 for 0 <= y <= 1e18
// using the alternating Taylor series term_0 = 1e18,
// term_n = floor(term_{n-1} * y / (1e18 * n)) (computed as nested floors),
// F = sum(even terms) - sum(odd terms). ok=false when y > 1e18.
func ExpNegScaled(y uint64) (uint64, bool) {
	if y > AccScale {
		return 0, false
	}
	term := AccScale
	sumEven := AccScale
	var sumOdd uint64
	for n := uint64(1); ; n++ {
		t, _ := MulDiv64Floor(term, y, AccScale) // term <= 1e18, y <= 1e18: never overflows
		term = t / n
		if term == 0 {
			break
		}
		if n%2 == 1 {
			sumOdd += term
		} else {
			sumEven += term
		}
	}
	if sumOdd >= sumEven {
		return 0, true
	}
	return sumEven - sumOdd, true
}

// DecayBaseRateBps computes base * (1/2)^(dt/halfLife) in pure integers:
// k = dt / halfLife, r = dt % halfLife, y = floor(r * ln2e18 / halfLife),
// decayed = floor(base * exp(-y) / 1e18) >> k (remainder factor first, then the
// shift; exactly floor(base*F / (1e18 * 2^k))); k >= 64 -> 0.
// dt <= 0 returns base unchanged; a non-positive halfLife disables decay.
func DecayBaseRateBps(base uint64, dt, halfLife int64) uint64 {
	if dt <= 0 || base == 0 || halfLife <= 0 {
		return base
	}
	k := dt / halfLife
	r := dt % halfLife
	if k >= 64 {
		return 0
	}
	d := base
	if r != 0 {
		y, _ := MulDiv64Floor(uint64(r), Ln2Scaled, uint64(halfLife)) // r < halfLife => y < ln2e18
		f, _ := ExpNegScaled(y)
		d, _ = MulDiv64Floor(base, f, AccScale) // f <= 1e18 => d <= base
	}
	return d >> uint(k)
}

// BumpBaseRateBps returns min(decayed + ceil(redeemed*5000/branchDebt), 10000).
// branchDebt == 0 (nothing redeemable) saturates to the cap.
func BumpBaseRateBps(decayedBps, redeemedAusd, branchDebtAusd uint64) uint64 {
	if redeemedAusd == 0 {
		return MinU64(decayedBps, MaxBaseRateBps)
	}
	if branchDebtAusd == 0 {
		return MaxBaseRateBps
	}
	delta, ok := MulDiv64Ceil(redeemedAusd, RedeemBumpNumeratorBps, branchDebtAusd)
	if !ok {
		return MaxBaseRateBps
	}
	s, ok := AddU64(decayedBps, delta)
	if !ok {
		return MaxBaseRateBps
	}
	return MinU64(s, MaxBaseRateBps)
}

// RedemptionFeeBps = min(maxFee, max(minFee, minFee + baseBps)).
func RedemptionFeeBps(minFeeBps, maxFeeBps, baseBps uint64) uint64 {
	s, ok := AddU64(minFeeBps, baseBps)
	if !ok {
		s = MaxUint64
	}
	return MinU64(maxFeeBps, MaxU64(minFeeBps, s))
}

// RedemptionFeeAusd = ceil(amount * feeBps / BpsScale) (fees round up).
func RedemptionFeeAusd(amountAusd, feeBps uint64) (uint64, bool) {
	return MulDiv64Ceil(amountAusd, feeBps, BpsScale)
}

// BpsToE18 converts 1 bps (1e-4) to 1e18 base-rate scale (1e14).
const BpsToE18 uint64 = AccScale / BpsScale

// BaseRateIncreaseE18 returns ceil(redeemed * 0.5e18 / branchDebt) at 1e18 scale,
// clamped to AccScale, preventing dust redemptions from adding >= 1 bps (H-03).
func BaseRateIncreaseE18(redeemedAusd, branchDebtAusd uint64) uint64 {
	if redeemedAusd == 0 {
		return 0
	}
	if branchDebtAusd == 0 {
		return AccScale
	}
	inc, ok := MulDiv64Ceil(redeemedAusd, AccScale/2, branchDebtAusd)
	if !ok || inc > AccScale {
		return AccScale
	}
	return inc
}

// UpdateBaseRateE18OnRedeem decays baseE18 over dt and adds BaseRateIncreaseE18,
// clamping the stored value to maxBaseE18 (defaults to AccScale if 0) (H-03 / ECON-07).
func UpdateBaseRateE18OnRedeem(baseE18 uint64, dt, halfLife int64, redeemedAusd, branchDebtAusd, maxBaseE18 uint64) uint64 {
	if maxBaseE18 == 0 || maxBaseE18 > AccScale {
		maxBaseE18 = AccScale
	}
	decayed := DecayBaseRateBps(baseE18, dt, halfLife)
	inc := BaseRateIncreaseE18(redeemedAusd, branchDebtAusd)
	s, ok := AddU64(decayed, inc)
	if !ok || s > maxBaseE18 {
		return maxBaseE18
	}
	return s
}

// BaseRateE18ToBpsCeil converts a 1e18 base rate to bps rounded up.
func BaseRateE18ToBpsCeil(baseE18 uint64) uint64 {
	bps, _ := MulDiv64Ceil(baseE18, 1, BpsToE18)
	return bps
}

// RedemptionFeeBpsFromE18 returns min(maxFeeBps, max(minFeeBps, minFeeBps + ceil(baseE18 / 1e14))).
func RedemptionFeeBpsFromE18(minFeeBps, maxFeeBps, baseE18 uint64) uint64 {
	return RedemptionFeeBps(minFeeBps, maxFeeBps, BaseRateE18ToBpsCeil(baseE18))
}
