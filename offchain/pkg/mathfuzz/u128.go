// Package mathfuzz is an independent, pure-Go (zero CGO, stdlib only) reference
// implementation of the aUSD on-chain math in gno/p/ausd/{fp,math}. It mirrors
// the exact integer semantics (rounding direction, nested floors, error
// carries, scale bumps) so that Go fuzzing against math/big can validate the
// invariants the Gno packages rely on:
//
//   - 64/128/192-bit MulDiv floor/ceil exactness and overflow detection;
//   - ICR/TCR + interest + rate-change-fee rounding (Floor for user value,
//     Ceil for obligations);
//   - Liquity V2 Stability Pool P/S/B/Epoch/Scale conservation (the sum of
//     depositor claims never exceeds pool reserves across multi-scale
//     liquidations and epoch resets);
//   - Debt redistribution (L_Coll/L_Debt) conservation;
//   - pure-integer exponential BaseRate decay monotonicity and bounds.
//
// Implementations never use floating point; tests may use math/big and
// float64 purely as oracles.
package mathfuzz

import (
	"errors"
	"math/bits"
	"strconv"
	"strings"
)

// U128 is an unsigned 128-bit integer (layout-compatible with
// AstroOracle types_v2.U128).
type U128 struct {
	Hi uint64
	Lo uint64
}

// ErrInvalidU128 is returned when a decimal string cannot be parsed into U128.
var ErrInvalidU128 = errors.New("mathfuzz: invalid U128 decimal string")

// U128From64 lifts v into a U128.
func U128From64(v uint64) U128 { return U128{Lo: v} }

// IsZero reports whether x == 0.
func (x U128) IsZero() bool { return x.Hi == 0 && x.Lo == 0 }

// IsUint64 reports whether x fits in a uint64.
func (x U128) IsUint64() bool { return x.Hi == 0 }

// Cmp returns -1, 0 or +1.
func (x U128) Cmp(y U128) int {
	switch {
	case x.Hi < y.Hi:
		return -1
	case x.Hi > y.Hi:
		return 1
	case x.Lo < y.Lo:
		return -1
	case x.Lo > y.Lo:
		return 1
	}
	return 0
}

// Add returns x + y and whether the addition overflowed 128 bits.
func (x U128) Add(y U128) (U128, bool) {
	lo, c := bits.Add64(x.Lo, y.Lo, 0)
	hi, c := bits.Add64(x.Hi, y.Hi, c)
	return U128{Hi: hi, Lo: lo}, c != 0
}

// Sub returns x - y and whether the subtraction underflowed.
func (x U128) Sub(y U128) (U128, bool) {
	lo, b := bits.Sub64(x.Lo, y.Lo, 0)
	hi, b := bits.Sub64(x.Hi, y.Hi, b)
	return U128{Hi: hi, Lo: lo}, b != 0
}

// Div64 returns floor(x / d) and x mod d. d must be non-zero.
func (x U128) Div64(d uint64) (U128, uint64) {
	qHi, r := bits.Div64(0, x.Hi, d)
	qLo, r := bits.Div64(r, x.Lo, d)
	return U128{Hi: qHi, Lo: qLo}, r
}

// Mul64 returns the full 128-bit product a*b.
func Mul64(a, b uint64) U128 {
	hi, lo := bits.Mul64(a, b)
	return U128{Hi: hi, Lo: lo}
}

// MulU128x64 returns x*m, ok=false on 128-bit overflow.
func MulU128x64(x U128, m uint64) (U128, bool) {
	w2, w1, w0 := mulU128x64(x, m)
	if w2 != 0 {
		return U128{}, false
	}
	return U128{Hi: w1, Lo: w0}, true
}

// AddU128 returns x+y, ok=false on overflow.
func AddU128(x, y U128) (U128, bool) {
	s, ov := x.Add(y)
	return s, !ov
}

// SubU128 returns x-y, ok=false on underflow.
func SubU128(x, y U128) (U128, bool) {
	d, b := x.Sub(y)
	return d, !b
}

// String formats x in base 10.
func (x U128) String() string {
	if x.IsUint64() {
		return strconv.FormatUint(x.Lo, 10)
	}
	const chunk uint64 = 1_000_000_000_000_000_000 // 1e18
	q, r := x.Div64(chunk)
	head := q.String()
	tail := strconv.FormatUint(r, 10)
	return head + strings.Repeat("0", 18-len(tail)) + tail
}

// ParseU128 parses an unsigned base-10 string (digits only, 1..39 chars).
// It mirrors fp.ParseU128: the empty string is rejected.
func ParseU128(s string) (U128, error) {
	if len(s) == 0 || len(s) > 39 {
		return U128{}, ErrInvalidU128
	}
	var x U128
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c < '0' || c > '9' {
			return U128{}, ErrInvalidU128
		}
		m, ok := MulU128x64(x, 10)
		if !ok {
			return U128{}, ErrInvalidU128
		}
		x, ok = AddU128(m, U128From64(uint64(c-'0')))
		if !ok {
			return U128{}, ErrInvalidU128
		}
	}
	return x, nil
}

func mulU128x64(x U128, m uint64) (w2, w1, w0 uint64) {
	p0Hi, lo := bits.Mul64(x.Lo, m)
	p1Hi, p1Lo := bits.Mul64(x.Hi, m)
	mid, c := bits.Add64(p1Lo, p0Hi, 0)
	top, _ := bits.Add64(p1Hi, 0, c)
	return top, mid, lo
}

func div192x64(w2, w1, w0, d uint64) (U128, uint64, bool) {
	if d == 0 || w2 >= d {
		return U128{}, 0, false
	}
	qHi, r1 := bits.Div64(w2, w1, d)
	qLo, r0 := bits.Div64(r1, w0, d)
	return U128{Hi: qHi, Lo: qLo}, r0, true
}

// MulDivU128x64Floor computes floor(x*mul/div) using an exact 192-bit
// intermediate. ok=false on div==0 or when the quotient exceeds 128 bits.
func MulDivU128x64Floor(x U128, mul, div uint64) (U128, bool) {
	if div == 0 {
		return U128{}, false
	}
	if x.IsZero() || mul == 0 {
		return U128{}, true
	}
	w2, w1, w0 := mulU128x64(x, mul)
	q, _, ok := div192x64(w2, w1, w0, div)
	return q, ok
}

// MulDivU128x64Ceil computes ceil(x*mul/div) using an exact 192-bit
// intermediate. ok=false on div==0 or when the quotient exceeds 128 bits.
func MulDivU128x64Ceil(x U128, mul, div uint64) (U128, bool) {
	if div == 0 {
		return U128{}, false
	}
	if x.IsZero() || mul == 0 {
		return U128{}, true
	}
	w2, w1, w0 := mulU128x64(x, mul)
	q, rem, ok := div192x64(w2, w1, w0, div)
	if !ok {
		return U128{}, false
	}
	if rem > 0 {
		s, ov := q.Add(U128{Lo: 1})
		if ov {
			return U128{}, false
		}
		q = s
	}
	return q, true
}

// MulDivU128x64ToU64Floor is MulDivU128x64Floor narrowed to uint64.
func MulDivU128x64ToU64Floor(x U128, mul, div uint64) (uint64, bool) {
	q, ok := MulDivU128x64Floor(x, mul, div)
	if !ok || !q.IsUint64() {
		return 0, false
	}
	return q.Lo, true
}

// MulDivU128x64ToU64Ceil is MulDivU128x64Ceil narrowed to uint64.
func MulDivU128x64ToU64Ceil(x U128, mul, div uint64) (uint64, bool) {
	q, ok := MulDivU128x64Ceil(x, mul, div)
	if !ok || !q.IsUint64() {
		return 0, false
	}
	return q.Lo, true
}
