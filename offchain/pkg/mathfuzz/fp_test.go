package mathfuzz

import (
	"math/big"
	"testing"
)

var (
	bigOne     = big.NewInt(1)
	maxU64Big  = new(big.Int).SetUint64(MaxUint64)
	maxU128Big = new(big.Int).Sub(new(big.Int).Lsh(bigOne, 128), bigOne)
)

func bu(v uint64) *big.Int { return new(big.Int).SetUint64(v) }

func u128Big(x U128) *big.Int {
	v := bu(x.Hi)
	v.Lsh(v, 64)
	return v.Or(v, bu(x.Lo))
}

func pow10Big(e uint8) *big.Int { return new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(e)), nil) }

// floorCeilBig returns floor(num/den) and ceil(num/den) for num >= 0, den > 0.
func floorCeilBig(num, den *big.Int) (*big.Int, *big.Int) {
	q, r := new(big.Int).QuoRem(num, den, new(big.Int))
	c := new(big.Int).Set(q)
	if r.Sign() != 0 {
		c.Add(c, bigOne)
	}
	return q, c
}

func mulBig(xs ...uint64) *big.Int {
	r := big.NewInt(1)
	for _, x := range xs {
		r.Mul(r, bu(x))
	}
	return r
}

func TestU128Basics(t *testing.T) {
	x := U128{Hi: 1, Lo: 0}
	if x.String() != "18446744073709551616" {
		t.Fatalf("String(2^64) = %s", x.String())
	}
	max := U128{Hi: MaxUint64, Lo: MaxUint64}
	if max.String() != "340282366920938463463374607431768211455" {
		t.Fatalf("String(max) = %s", max.String())
	}
	for _, s := range []string{"0", "1", "18446744073709551615", "18446744073709551616", "1000000000000000000000000000000", max.String()} {
		v, err := ParseU128(s)
		if err != nil || v.String() != s {
			t.Fatalf("round trip %q -> %v %v", s, v, err)
		}
	}
	for _, s := range []string{"", "-1", "1a", "340282366920938463463374607431768211456", "0000000000000000000000000000000000000001"} {
		if _, err := ParseU128(s); err == nil {
			t.Fatalf("expected parse error for %q", s)
		}
	}
	if _, ov := max.Add(U128From64(1)); !ov {
		t.Fatal("expected add overflow")
	}
	if _, b := (U128{}).Sub(U128From64(1)); !b {
		t.Fatal("expected sub underflow")
	}
	if q, ok := MulDivU128x64Floor(max, 2, 2); !ok || q != max {
		t.Fatalf("max*2/2 = %v %v", q, ok)
	}
	if _, ok := MulDivU128x64Floor(max, 3, 2); ok {
		t.Fatal("expected 192-bit quotient overflow")
	}
	if q, ok := MulDivU128x64Ceil(U128From64(10), 1, 3); !ok || q.Lo != 4 {
		t.Fatalf("ceil(10/3) = %v", q)
	}
}

func TestFixedPointHelpers(t *testing.T) {
	if _, ok := AddU64(MaxUint64, 1); ok {
		t.Fatal("AddU64 overflow undetected")
	}
	if _, ok := SubU64(1, 2); ok {
		t.Fatal("SubU64 underflow undetected")
	}
	cases := []struct {
		amt      uint64
		from, to uint8
		up       bool
		want     uint64
		ok       bool
	}{
		{1_500_000, 6, 8, false, 150_000_000, true},
		{1_234_567_890_123_456_789, 18, 8, false, 123_456_789, true},
		{1_234_567_890_123_456_789, 18, 8, true, 123_456_790, true},
		{1, 18, 0, true, 1, true},
		{1, 18, 0, false, 0, true},
		{MaxUint64, 0, 1, false, 0, false},
		{5, 0, 25, false, 0, false},
		{MaxUint64, 30, 0, true, 1, true},
		{0, 0, 30, false, 0, true},
	}
	for _, c := range cases {
		got, ok := NormalizeToScale(c.amt, c.from, c.to, c.up)
		if ok != c.ok || (ok && got != c.want) {
			t.Fatalf("NormalizeToScale(%d,%d,%d,%v) = %d,%v want %d,%v", c.amt, c.from, c.to, c.up, got, ok, c.want, c.ok)
		}
	}
	if Usd8ToAusd6Floor(199) != 1 || Usd8ToAusd6Ceil(199) != 2 || Usd8ToAusd6Ceil(200) != 2 || Usd8ToAusd6Ceil(MaxUint64) != MaxUint64/100+1 {
		t.Fatal("Usd8ToAusd6 rounding")
	}
}

func FuzzMulDiv64(f *testing.F) {
	f.Add(uint64(10), uint64(3), uint64(4))
	f.Add(MaxUint64, MaxUint64, MaxUint64)
	f.Add(MaxUint64, uint64(2), uint64(1))
	f.Add(uint64(1), uint64(1), uint64(0))
	f.Fuzz(func(t *testing.T, a, b, d uint64) {
		fl, okF := MulDiv64Floor(a, b, d)
		ce, okC := MulDiv64Ceil(a, b, d)
		if d == 0 {
			if okF || okC {
				t.Fatal("div by zero accepted")
			}
			return
		}
		wantF, wantC := floorCeilBig(mulBig(a, b), bu(d))
		if wantF.Cmp(maxU64Big) > 0 {
			if okF {
				t.Fatalf("floor overflow undetected %d*%d/%d", a, b, d)
			}
		} else if !okF || bu(fl).Cmp(wantF) != 0 {
			t.Fatalf("floor %d*%d/%d = %d,%v want %s", a, b, d, fl, okF, wantF)
		}
		if wantC.Cmp(maxU64Big) > 0 {
			if okC {
				t.Fatalf("ceil overflow undetected %d*%d/%d", a, b, d)
			}
		} else if !okC || bu(ce).Cmp(wantC) != 0 {
			t.Fatalf("ceil %d*%d/%d = %d,%v want %s", a, b, d, ce, okC, wantC)
		}
	})
}

func FuzzMulDivU128x64(f *testing.F) {
	f.Add(uint64(0), uint64(1), uint64(3), uint64(10))
	f.Add(MaxUint64, MaxUint64, MaxUint64, MaxUint64)
	f.Add(MaxUint64, MaxUint64, uint64(2), uint64(1))
	f.Add(uint64(1), uint64(0), AccScale, ScaleFactor)
	f.Fuzz(func(t *testing.T, hi, lo, mul, div uint64) {
		x := U128{Hi: hi, Lo: lo}
		fl, okF := MulDivU128x64Floor(x, mul, div)
		ce, okC := MulDivU128x64Ceil(x, mul, div)
		if div == 0 {
			if okF || okC {
				t.Fatal("div by zero accepted")
			}
			return
		}
		wantF, wantC := floorCeilBig(new(big.Int).Mul(u128Big(x), bu(mul)), bu(div))
		if wantF.Cmp(maxU128Big) > 0 {
			if okF {
				t.Fatal("192-bit floor overflow undetected")
			}
		} else if !okF || u128Big(fl).Cmp(wantF) != 0 {
			t.Fatalf("floor mismatch got %s want %s", fl, wantF)
		}
		if wantC.Cmp(maxU128Big) > 0 {
			if okC {
				t.Fatal("192-bit ceil overflow undetected")
			}
		} else if !okC || u128Big(ce).Cmp(wantC) != 0 {
			t.Fatalf("ceil mismatch got %s want %s", ce, wantC)
		}
		// Narrowing variants agree with the wide result.
		n, okN := MulDivU128x64ToU64Floor(x, mul, div)
		if okN != (okF && fl.IsUint64()) || (okN && n != fl.Lo) {
			t.Fatal("ToU64Floor mismatch")
		}
	})
}

func FuzzU128String(f *testing.F) {
	f.Add(uint64(0), uint64(0))
	f.Add(MaxUint64, MaxUint64)
	f.Add(uint64(1), uint64(0))
	f.Fuzz(func(t *testing.T, hi, lo uint64) {
		x := U128{Hi: hi, Lo: lo}
		s := x.String()
		if s != u128Big(x).String() {
			t.Fatalf("String %s != big %s", s, u128Big(x))
		}
		back, err := ParseU128(s)
		if err != nil || back != x {
			t.Fatalf("parse(%s) = %v %v", s, back, err)
		}
	})
}

func FuzzNormalizeToScale(f *testing.F) {
	f.Add(uint64(1_500_000), uint8(6), uint8(18), false)
	f.Add(uint64(123_456_789_123_456_789), uint8(18), uint8(8), true)
	f.Add(MaxUint64, uint8(40), uint8(0), true)
	f.Fuzz(func(t *testing.T, amt uint64, from, to uint8, up bool) {
		from %= 48
		to %= 48
		got, ok := NormalizeToScale(amt, from, to, up)
		var want *big.Int
		switch {
		case amt == 0 || from == to:
			want = bu(amt)
		case to > from:
			want = new(big.Int).Mul(bu(amt), pow10Big(to-from))
		default:
			fl, ce := floorCeilBig(bu(amt), pow10Big(from-to))
			want = fl
			if up {
				want = ce
			}
		}
		if want.Cmp(maxU64Big) > 0 {
			if ok {
				t.Fatalf("overflow undetected amt=%d %d->%d", amt, from, to)
			}
			return
		}
		if !ok || bu(got).Cmp(want) != 0 {
			t.Fatalf("NormalizeToScale(%d,%d,%d,%v)=%d,%v want %s", amt, from, to, up, got, ok, want)
		}
	})
}

func FuzzUsd8Ausd6(f *testing.F) {
	f.Add(uint64(0))
	f.Add(uint64(99))
	f.Add(MaxUint64)
	f.Fuzz(func(t *testing.T, usd8 uint64) {
		fl, ce := floorCeilBig(bu(usd8), bu(UsdToAusdFactor))
		if bu(Usd8ToAusd6Floor(usd8)).Cmp(fl) != 0 || bu(Usd8ToAusd6Ceil(usd8)).Cmp(ce) != 0 {
			t.Fatalf("usd8 %d floor/ceil mismatch", usd8)
		}
		back, ok := Ausd6ToUsd8(Usd8ToAusd6Floor(usd8))
		if !ok || back > usd8 {
			t.Fatalf("floor round trip must not exceed input: %d -> %d", usd8, back)
		}
	})
}
