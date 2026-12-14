package fp

import (
	"testing"

	"gno.land/p/astrooracle/types_v2"
)

const maxU = ^uint64(0)

func TestConstants(t *testing.T) {
	if UsdToAusdFactor != 100 {
		t.Fatalf("UsdToAusdFactor=%d", UsdToAusdFactor)
	}
	if AccScale/ScaleFactor != ScaleFactor {
		t.Fatalf("AccScale must equal ScaleFactor^2")
	}
	if BpsScale*SecPerYear != 315_360_000_000 {
		t.Fatalf("BpsScale*SecPerYear mismatch")
	}
}

func TestAddSubMulU64(t *testing.T) {
	if s, ok := AddU64(1, 2); !ok || s != 3 {
		t.Fatalf("1+2=%d ok=%v", s, ok)
	}
	if s, ok := AddU64(maxU, 0); !ok || s != maxU {
		t.Fatalf("max+0 should succeed")
	}
	if _, ok := AddU64(maxU, 1); ok {
		t.Fatalf("max+1 must overflow")
	}
	if _, ok := AddU64(maxU/2+1, maxU/2+1); ok {
		t.Fatalf("2^63+2^63 must overflow")
	}
	if d, ok := SubU64(5, 5); !ok || d != 0 {
		t.Fatalf("5-5")
	}
	if _, ok := SubU64(0, 1); ok {
		t.Fatalf("0-1 must underflow")
	}
	if d, ok := SubU64(maxU, 1); !ok || d != maxU-1 {
		t.Fatalf("max-1")
	}
	if p, ok := MulU64(1<<32, 1<<31); !ok || p != 1<<63 {
		t.Fatalf("2^63")
	}
	if _, ok := MulU64(1<<32, 1<<32); ok {
		t.Fatalf("2^64 must overflow")
	}
	if SatSubU64(3, 5) != 0 || SatSubU64(5, 3) != 2 {
		t.Fatalf("SatSubU64")
	}
	if MinU64(3, 4) != 3 || MaxU64(3, 4) != 4 {
		t.Fatalf("Min/Max")
	}
}

func TestMulDiv64(t *testing.T) {
	if q, ok := MulDiv64Floor(maxU, 5, 5); !ok || q != maxU {
		t.Fatalf("max*5/5")
	}
	if q, ok := MulDiv64Floor(10, 1, 3); !ok || q != 3 {
		t.Fatalf("floor 10/3")
	}
	if q, ok := MulDiv64Ceil(10, 1, 3); !ok || q != 4 {
		t.Fatalf("ceil 10/3")
	}
	if q, ok := MulDiv64Ceil(9, 1, 3); !ok || q != 3 {
		t.Fatalf("ceil exact 9/3")
	}
	if _, ok := MulDiv64Floor(maxU, 2, 1); ok {
		t.Fatalf("overflow expected")
	}
	if _, ok := MulDiv64Ceil(maxU, 3, 2); ok {
		t.Fatalf("overflow expected")
	}
	if _, ok := MulDiv64Ceil(maxU, maxU, maxU-1); ok {
		t.Fatalf("overflow expected")
	}
	if q, ok := MulDiv64Ceil(maxU, maxU, maxU); !ok || q != maxU {
		t.Fatalf("max*max/max")
	}
	if _, ok := MulDiv64Floor(1, 1, 0); ok {
		t.Fatalf("div by zero")
	}
	if _, ok := MulDiv64Ceil(1, 1, 0); ok {
		t.Fatalf("div by zero")
	}
	if q, ok := MulDiv64Floor(0, maxU, 7); !ok || q != 0 {
		t.Fatalf("zero")
	}
	// 1e18 * 1e18 / 1e18 (128-bit intermediate)
	if q, ok := MulDiv64Floor(AccScale, AccScale, AccScale); !ok || q != AccScale {
		t.Fatalf("1e36/1e18")
	}
	if q, ok := CeilDiv64(7, 2); !ok || q != 4 {
		t.Fatalf("CeilDiv64")
	}
	if _, ok := CeilDiv64(7, 0); ok {
		t.Fatalf("CeilDiv64 zero")
	}
	if q, ok := CeilDiv64(maxU, 1); !ok || q != maxU {
		t.Fatalf("CeilDiv64 max")
	}
}

func TestMulDivU128x64(t *testing.T) {
	x := types_v2.U128{Hi: 1, Lo: 3}
	qf, ok := MulDivU128x64Floor(x, 10, 4)
	if !ok || qf.Hi != 2 || qf.Lo != (uint64(1)<<63)+7 {
		t.Fatalf("floor hi=%d lo=%d", qf.Hi, qf.Lo)
	}
	qc, ok := MulDivU128x64Ceil(x, 10, 4)
	if !ok || qc.Hi != 2 || qc.Lo != (uint64(1)<<63)+8 {
		t.Fatalf("ceil hi=%d lo=%d", qc.Hi, qc.Lo)
	}
	if _, ok := MulDivU128x64Floor(types_v2.U128{Hi: maxU}, 2, 1); ok {
		t.Fatalf("expected 128-bit overflow")
	}
	if _, ok := MulDivU128x64Ceil(types_v2.U128{Hi: maxU, Lo: maxU}, 1, 1); !ok {
		t.Fatalf("exact max/1 must succeed")
	}
	// max128 * 3 / 2 overflows
	if _, ok := MulDivU128x64Ceil(types_v2.U128{Hi: maxU, Lo: maxU}, 3, 2); ok {
		t.Fatalf("expected overflow")
	}
	// (2^128-1) / 7 is inexact (2^128 mod 7 = 4): ceil - floor == 1
	big := types_v2.U128{Hi: maxU, Lo: maxU}
	f, ok1 := MulDivU128x64Floor(big, 1, 7)
	c, ok2 := MulDivU128x64Ceil(big, 1, 7)
	if !ok1 || !ok2 {
		t.Fatalf("max/7 must fit")
	}
	diff, _ := c.Sub(f)
	if diff.Hi != 0 || diff.Lo != 1 {
		t.Fatalf("ceil-floor must be 1 for inexact")
	}
	if _, ok := MulDivU128x64Floor(x, 1, 0); ok {
		t.Fatalf("div0")
	}
	if _, ok := MulDivU128x64Ceil(x, 1, 0); ok {
		t.Fatalf("div0")
	}
	if q, ok := MulDivU128x64Floor(types_v2.U128{}, 5, 3); !ok || !q.IsZero() {
		t.Fatalf("zero")
	}
	// 1e37 * 1e18 / 1e18 = 1e37 (192-bit intermediate 1e55)
	e37, _ := ParseU128("10000000000000000000000000000000000000")
	q, ok := MulDivU128x64Floor(e37, AccScale, AccScale)
	if !ok || q.Cmp(e37) != 0 {
		t.Fatalf("192-bit roundtrip")
	}
	if v, ok := MulDivU128x64ToU64Floor(U128From64(10), 1, 3); !ok || v != 3 {
		t.Fatalf("ToU64Floor")
	}
	if v, ok := MulDivU128x64ToU64Ceil(U128From64(10), 1, 3); !ok || v != 4 {
		t.Fatalf("ToU64Ceil")
	}
	if _, ok := MulDivU128x64ToU64Floor(types_v2.U128{Hi: 1}, 1, 1); ok {
		t.Fatalf("narrow overflow")
	}
	ni, ok := MulDivI128x64TowardZero(types_v2.I128FromInt64(-10), 1, 3)
	if !ok || !ni.Neg || ni.Mag.Lo != 3 {
		t.Fatalf("toward zero")
	}

	// MulDivU128x64AddRemToU64Floor: exact carry accumulation & overflow guards
	q1, r1, ok := MulDivU128x64AddRemToU64Floor(U128From64(10), 1, 2, 3) // (10 + 2) / 3 = 4 rem 0
	if !ok || q1 != 4 || r1 != 0 {
		t.Fatalf("addRem exact q=%d r=%d ok=%v", q1, r1, ok)
	}
	q2, r2, ok := MulDivU128x64AddRemToU64Floor(types_v2.U128{}, 5, 7, 3) // 7 / 3 = 2 rem 1
	if !ok || q2 != 2 || r2 != 1 {
		t.Fatalf("addRem zero x q=%d r=%d ok=%v", q2, r2, ok)
	}
	// Carry propagation across 64-bit limb boundary: x=2^64-1, mul=1, carry=5 -> (2^64+4)/4 = 2^62 + 1 rem 0
	q3, r3, ok := MulDivU128x64AddRemToU64Floor(U128From64(maxU), 1, 5, 4)
	if !ok || q3 != (uint64(1)<<62)+1 || r3 != 0 {
		t.Fatalf("addRem carry boundary q=%d r=%d ok=%v", q3, r3, ok)
	}
	if _, _, ok := MulDivU128x64AddRemToU64Floor(U128From64(1), 1, 0, 0); ok {
		t.Fatalf("addRem div0 must fail")
	}
	if _, _, ok := MulDivU128x64AddRemToU64Floor(types_v2.U128{Hi: maxU, Lo: maxU}, maxU, 1, 1); ok {
		t.Fatalf("addRem 192-bit carry overflow must fail")
	}
}

func TestU128Helpers(t *testing.T) {
	a := types_v2.U128{Lo: maxU}
	s, ok := AddU128(a, U128From64(1))
	if !ok || s.Hi != 1 || s.Lo != 0 {
		t.Fatalf("carry")
	}
	if _, ok := AddU128(types_v2.U128{Hi: maxU, Lo: maxU}, U128From64(1)); ok {
		t.Fatalf("overflow")
	}
	if _, ok := SubU128(U128From64(1), U128From64(2)); ok {
		t.Fatalf("underflow")
	}
	d, ok := SubU128(s, U128From64(1))
	if !ok || d.Cmp(a) != 0 {
		t.Fatalf("borrow")
	}
	if _, ok := U128ToU64(s); ok {
		t.Fatalf("narrow")
	}
	if _, ok := MulU128x64(types_v2.U128{Hi: 1 << 63}, 2); ok {
		t.Fatalf("mul overflow")
	}
	m, ok := MulU128x64(U128From64(maxU), maxU)
	if !ok || m.Hi != maxU-1 || m.Lo != 1 {
		t.Fatalf("max*max")
	}
	q, r, ok := DivU128x64(U128From64(17), 5)
	if !ok || q.Lo != 3 || r != 2 {
		t.Fatalf("div")
	}
	if _, _, ok := DivU128x64(U128From64(1), 0); ok {
		t.Fatalf("div0")
	}
	if !U128Zero().IsZero() {
		t.Fatalf("zero")
	}
}

func TestPow10AndNormalize(t *testing.T) {
	if p, ok := Pow10(0); !ok || p != 1 {
		t.Fatalf("10^0")
	}
	if p, ok := Pow10(19); !ok || p != 10_000_000_000_000_000_000 {
		t.Fatalf("10^19")
	}
	if _, ok := Pow10(20); ok {
		t.Fatalf("10^20 must fail")
	}
	// 6 -> 8 decimals exact
	if v, ok := NormalizeToScale(1_234_567, 6, 8, false); !ok || v != 123_456_700 {
		t.Fatalf("6->8 got %d", v)
	}
	// 18 -> 8 floor / ceil
	if v, ok := NormalizeToScale(1_000_123_456_789_000_001, 18, 8, false); !ok || v != 100_012_345 {
		t.Fatalf("18->8 floor got %d", v)
	}
	if v, ok := NormalizeToScale(1_000_123_456_789_000_001, 18, 8, true); !ok || v != 100_012_346 {
		t.Fatalf("18->8 ceil got %d", v)
	}
	// exact downscale does not round up
	if v, ok := NormalizeToScale(1_000_000_000_000_000_000, 18, 8, true); !ok || v != 100_000_000 {
		t.Fatalf("exact ceil got %d", v)
	}
	// identity & zero
	if v, ok := NormalizeToScale(42, 8, 8, true); !ok || v != 42 {
		t.Fatalf("identity")
	}
	if v, ok := NormalizeToScale(0, 0, 30, false); !ok || v != 0 {
		t.Fatalf("zero upscale")
	}
	// overflow upscale
	if _, ok := NormalizeToScale(maxU, 6, 8, false); ok {
		t.Fatalf("overflow upscale")
	}
	if _, ok := NormalizeToScale(1, 0, 20, false); ok {
		t.Fatalf("10^20 upscale")
	}
	// huge downscale (>19 digits) floors to 0 / ceils to 1
	if v, ok := NormalizeToScale(maxU, 30, 0, false); !ok || v != 0 {
		t.Fatalf("30->0 floor got %d", v)
	}
	if v, ok := NormalizeToScale(maxU, 30, 0, true); !ok || v != 1 {
		t.Fatalf("30->0 ceil got %d", v)
	}
	if v, ok := NormalizeToScale(maxU, 19, 0, false); !ok || v != 1 {
		t.Fatalf("19->0 floor got %d", v)
	}
	// DivPow10U128 with 38-digit chunking
	e38, _ := ParseU128("100000000000000000000000000000000000000")
	q := DivPow10U128(e38, 38, false)
	if q.Hi != 0 || q.Lo != 1 {
		t.Fatalf("1e38/1e38")
	}
}

func TestUsdAusdConversions(t *testing.T) {
	if Usd8ToAusd6Floor(123_456_799) != 1_234_567 {
		t.Fatalf("floor")
	}
	if Usd8ToAusd6Ceil(123_456_701) != 1_234_568 {
		t.Fatalf("ceil")
	}
	if Usd8ToAusd6Ceil(123_456_700) != 1_234_567 {
		t.Fatalf("ceil exact")
	}
	if Usd8ToAusd6Ceil(0) != 0 || Usd8ToAusd6Floor(0) != 0 {
		t.Fatalf("zero")
	}
	// naive (x+99)/100 would overflow at MaxUint64
	if Usd8ToAusd6Ceil(maxU) != maxU/100+1 {
		t.Fatalf("ceil max")
	}
	if Usd8ToAusd6Floor(99) != 0 || Usd8ToAusd6Ceil(1) != 1 {
		t.Fatalf("sub-unit rounding")
	}
	if v, ok := Ausd6ToUsd8(1_000_000); !ok || v != 100_000_000 {
		t.Fatalf("Ausd6ToUsd8")
	}
	if _, ok := Ausd6ToUsd8(maxU); ok {
		t.Fatalf("Ausd6ToUsd8 overflow")
	}
}

func TestU128StringRoundTrip(t *testing.T) {
	cases := []string{
		"0", "1", "999999999", "1000000000", "1000000000000000000",
		"18446744073709551615", "18446744073709551616",
		"340282366920938463463374607431768211455",
	}
	for _, c := range cases {
		x, ok := ParseU128(c)
		if !ok {
			t.Fatalf("parse %s", c)
		}
		if U128String(x) != c {
			t.Fatalf("roundtrip %s -> %s", c, U128String(x))
		}
	}
	max128, _ := ParseU128("340282366920938463463374607431768211455")
	if max128.Hi != maxU || max128.Lo != maxU {
		t.Fatalf("max128 value")
	}
	bad := []string{"", "-1", "1.0", "abc", " 1", "340282366920938463463374607431768211456", "1000000000000000000000000000000000000000"}
	for _, b := range bad {
		if _, ok := ParseU128(b); ok {
			t.Fatalf("must reject %q", b)
		}
	}
	if !MustParseU128("").IsZero() {
		t.Fatalf("empty -> 0")
	}
	if MustParseU128("007").Lo != 7 {
		t.Fatalf("leading zeros")
	}
}

func TestMustParseU128Panics(t *testing.T) {
	defer func() {
		if r := recover(); r == nil {
			t.Fatalf("expected panic")
		}
	}()
	MustParseU128("x")
}
