package mathfuzz

import "math/bits"

// Protocol precision constants (docs/TECHNICAL_SPEC.md §1.3).
const (
	PriceScale      uint64 = 100_000_000               // 1e8 oracle USD price
	UsdScale        uint64 = 100_000_000               // 1e8 internal USD
	AusdScale       uint64 = 1_000_000                 // 1.000000 aUSD
	UgnotScale      uint64 = 1_000_000                 // 1.000000 GNOT
	UsdToAusdFactor uint64 = UsdScale / AusdScale      // 100
	AccScale        uint64 = 1_000_000_000_000_000_000 // 1e18
	ScaleFactor     uint64 = 1_000_000_000             // 1e9 SP scale bump
	BpsScale        uint64 = 10_000                    // 100.00%
	SecPerYear      uint64 = 31_536_000                // 365 * 86400
	MaxUint64       uint64 = ^uint64(0)
	MaxPow10Exp     uint8  = 19
)

// AddU64 returns a+b, ok=false on overflow.
func AddU64(a, b uint64) (uint64, bool) {
	s, c := bits.Add64(a, b, 0)
	if c != 0 {
		return 0, false
	}
	return s, true
}

// SubU64 returns a-b, ok=false on underflow.
func SubU64(a, b uint64) (uint64, bool) {
	if b > a {
		return 0, false
	}
	return a - b, true
}

// MulU64 returns a*b, ok=false on overflow.
func MulU64(a, b uint64) (uint64, bool) {
	hi, lo := bits.Mul64(a, b)
	if hi != 0 {
		return 0, false
	}
	return lo, true
}

// MinU64 returns min(a, b).
func MinU64(a, b uint64) uint64 {
	if a < b {
		return a
	}
	return b
}

// MaxU64 returns max(a, b).
func MaxU64(a, b uint64) uint64 {
	if a > b {
		return a
	}
	return b
}

// MulDiv64Floor computes floor(a*b/d) with a 128-bit intermediate.
func MulDiv64Floor(a, b, d uint64) (uint64, bool) {
	if d == 0 {
		return 0, false
	}
	if a == 0 || b == 0 {
		return 0, true
	}
	hi, lo := bits.Mul64(a, b)
	if hi >= d {
		return 0, false
	}
	q, _ := bits.Div64(hi, lo, d)
	return q, true
}

// MulDiv64Ceil computes ceil(a*b/d) with a 128-bit intermediate.
func MulDiv64Ceil(a, b, d uint64) (uint64, bool) {
	if d == 0 {
		return 0, false
	}
	if a == 0 || b == 0 {
		return 0, true
	}
	hi, lo := bits.Mul64(a, b)
	if hi >= d {
		return 0, false
	}
	q, r := bits.Div64(hi, lo, d)
	if r > 0 {
		if q == MaxUint64 {
			return 0, false
		}
		q++
	}
	return q, true
}

// Pow10 returns 10^exp, ok=false when exp > 19.
func Pow10(exp uint8) (uint64, bool) {
	if exp > MaxPow10Exp {
		return 0, false
	}
	r := uint64(1)
	for i := uint8(0); i < exp; i++ {
		r *= 10
	}
	return r, true
}

// DivPow10U128 computes floor(x/10^exp) (ceil when roundUp) for any exp by
// chunked nested floor division (floor(floor(x/a)/b) == floor(x/(a*b))).
func DivPow10U128(x U128, exp uint8, roundUp bool) U128 {
	inexact := false
	for rem := exp; rem > 0; {
		step := rem
		if step > MaxPow10Exp {
			step = MaxPow10Exp
		}
		p, _ := Pow10(step)
		q, r := x.Div64(p)
		if r != 0 {
			inexact = true
		}
		x = q
		rem -= step
	}
	if roundUp && inexact {
		if s, ov := x.Add(U128{Lo: 1}); !ov {
			x = s
		}
	}
	return x
}

// NormalizeToScale rescales amount from fromDec to toDec decimals. Scaling up
// is exact (ok=false on overflow); scaling down floors (or ceils if roundUp).
func NormalizeToScale(amount uint64, fromDec, toDec uint8, roundUp bool) (uint64, bool) {
	if fromDec == toDec || amount == 0 {
		return amount, true
	}
	if toDec > fromDec {
		f, ok := Pow10(toDec - fromDec)
		if !ok {
			return 0, false
		}
		return MulU64(amount, f)
	}
	q := DivPow10U128(U128From64(amount), fromDec-toDec, roundUp)
	if !q.IsUint64() {
		return 0, false
	}
	return q.Lo, true
}

// Usd8ToAusd6Floor converts 1e8 USD to 1e6 aUSD rounding down.
func Usd8ToAusd6Floor(usd8 uint64) uint64 { return usd8 / UsdToAusdFactor }

// Usd8ToAusd6Ceil converts 1e8 USD to 1e6 aUSD rounding up (overflow-free
// form of (usd8+99)/100).
func Usd8ToAusd6Ceil(usd8 uint64) uint64 {
	q := usd8 / UsdToAusdFactor
	if usd8%UsdToAusdFactor != 0 {
		q++
	}
	return q
}

// Ausd6ToUsd8 converts 1e6 aUSD to 1e8 USD exactly, ok=false on overflow.
func Ausd6ToUsd8(ausd uint64) (uint64, bool) { return MulU64(ausd, UsdToAusdFactor) }
