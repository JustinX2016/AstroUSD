package mathfuzz

import (
	"math"
	"testing"
)

const testHalfLife int64 = 43_200 // 12h

func TestExpNegScaled(t *testing.T) {
	if f, ok := ExpNegScaled(0); !ok || f != AccScale {
		t.Fatalf("exp(0) = %d", f)
	}
	f, ok := ExpNegScaled(Ln2Scaled)
	if !ok || f > 500_000_000_000_000_100 || f < 499_999_999_999_999_900 {
		t.Fatalf("exp(-ln2) = %d", f)
	}
	if _, ok := ExpNegScaled(AccScale + 1); ok {
		t.Fatal("expected out-of-domain rejection")
	}
}

func TestDecayBaseRateExamples(t *testing.T) {
	cases := []struct {
		base uint64
		dt   int64
		want uint64
	}{
		{400, 0, 400},
		{400, -10, 400},
		{400, testHalfLife, 200},
		{400, 2 * testHalfLife, 100},
		{400, 64 * testHalfLife, 0},
		{400, testHalfLife / 2, 282}, // 400/sqrt(2) = 282.84
	}
	for _, c := range cases {
		if got := DecayBaseRateBps(c.base, c.dt, testHalfLife); got != c.want {
			t.Fatalf("Decay(%d, %d) = %d want %d", c.base, c.dt, got, c.want)
		}
	}
	if DecayBaseRateBps(400, 100, 0) != 400 {
		t.Fatal("halfLife <= 0 must disable decay")
	}
	// Redemption of 1% of branch debt bumps base by ceil(0.01*5000) = 50 bps.
	if got := BumpBaseRateBps(0, 1_000_000_000, 100_000_000_000); got != 50 {
		t.Fatalf("bump = %d", got)
	}
	if got := BumpBaseRateBps(9_990, 100, 100); got != MaxBaseRateBps {
		t.Fatalf("bump cap = %d", got)
	}
	if fee := RedemptionFeeBps(50, 500, 0); fee != 50 {
		t.Fatalf("fee floor = %d", fee)
	}
	if fee := RedemptionFeeBps(50, 500, 10_000); fee != 500 {
		t.Fatalf("fee cap = %d", fee)
	}
	if amt, _ := RedemptionFeeAusd(1_000_001, 50); amt != 5_001 {
		t.Fatalf("fee amount ceil = %d", amt)
	}
	// H-03 / ECON-07: E18 precision & capped base rate (6h half-life = 21600s, maxBase = 450 bps = 450 * 1e14)
	incDust := BaseRateIncreaseE18(10_000, 1_000_000_000_000) // $0.01 vs $1M branch
	if incDust >= BpsToE18 {
		t.Fatalf("dust incE18 inflated to >=1 bps: %d", incDust)
	}
	maxBaseE18 := 450 * BpsToE18
	capped := UpdateBaseRateE18OnRedeem(0, 0, 21_600, 500_000_000_000, 1_000_000_000_000, maxBaseE18)
	if capped != maxBaseE18 || BaseRateE18ToBpsCeil(capped) != 450 {
		t.Fatalf("expected baseE18 clamped at 450 bps, got %d (%d bps)", capped, BaseRateE18ToBpsCeil(capped))
	}
	decayed6h := UpdateBaseRateE18OnRedeem(capped, 21_600, 21_600, 0, 1_000_000_000_000, maxBaseE18)
	if BaseRateE18ToBpsCeil(decayed6h) != 225 || RedemptionFeeBpsFromE18(50, 500, decayed6h) != 275 {
		t.Fatalf("expected 6h decay to 225 bps (275 total fee), got %d bps", BaseRateE18ToBpsCeil(decayed6h))
	}
}

func FuzzBaseRateDecay(f *testing.F) {
	f.Add(uint64(400), int64(1), int64(43_200))
	f.Add(uint64(10_000), int64(43_199), int64(43_200))
	f.Add(MaxUint64, int64(1<<40), int64(1))
	f.Add(uint64(1), int64(0), int64(7))
	f.Fuzz(func(t *testing.T, base uint64, dt, halfLife int64) {
		if halfLife < 0 {
			halfLife = -(halfLife + 1)
		}
		halfLife = halfLife%1_000_000_000_000 + 1 // [1, 1e12] seconds
		if dt < 0 {
			dt = -(dt + 1)
		}
		dt %= 80 * halfLife
		d := DecayBaseRateBps(base, dt, halfLife)
		if d > base {
			t.Fatalf("decay increased base: %d -> %d", base, d)
		}
		next := DecayBaseRateBps(base, dt+1, halfLife)
		if next > d {
			t.Fatalf("decay not monotone: dt=%d -> %d, dt+1 -> %d (base %d, H %d)", dt, d, next, base, halfLife)
		}
		// One extra half-life halves exactly (same remainder factor, one more shift).
		if later := DecayBaseRateBps(base, dt+halfLife, halfLife); later != d>>1 {
			t.Fatalf("one half-life: %d -> %d, want %d", d, later, d>>1)
		}
		k := dt / halfLife
		if k < 63 {
			lower := base >> uint(k+1)
			if d < lower {
				t.Fatalf("decay below base>>(k+1): %d < %d", d, lower)
			}
			if d > base>>uint(k) {
				t.Fatalf("decay above base>>k: %d", d)
			}
		}
		// Accuracy vs the real-valued curve (float64 used as test oracle only).
		exact := float64(base) * math.Exp2(-float64(dt)/float64(halfLife))
		tol := 2 + float64(base)*1e-12
		if math.Abs(float64(d)-exact) > tol {
			t.Fatalf("decay %d vs exact %.3f (base %d dt %d H %d)", d, exact, base, dt, halfLife)
		}
	})
}

func FuzzRedemptionFee(f *testing.F) {
	f.Add(uint64(50), uint64(500), uint64(120), uint64(1_000_000), uint64(100_000_000))
	f.Add(uint64(0), uint64(0), MaxUint64, MaxUint64, uint64(1))
	f.Fuzz(func(t *testing.T, minFee, maxFee, base, redeemed, debt uint64) {
		minFee %= 20_000
		maxFee %= 20_000
		fee := RedemptionFeeBps(minFee, maxFee, base)
		if fee > maxFee {
			t.Fatalf("fee %d > max %d", fee, maxFee)
		}
		if minFee <= maxFee && fee < minFee {
			t.Fatalf("fee %d < min %d", fee, minFee)
		}
		decayed := base % (MaxBaseRateBps + 1)
		nb := BumpBaseRateBps(decayed, redeemed, debt)
		if nb > MaxBaseRateBps || nb < decayed {
			t.Fatalf("bump %d -> %d out of [decayed, cap]", decayed, nb)
		}
		if redeemed < MaxUint64 && BumpBaseRateBps(decayed, redeemed+1, debt) < nb {
			t.Fatal("bump not monotone in redeemed amount")
		}
		if debt > 0 && redeemed > 0 && nb < MaxBaseRateBps {
			// delta = ceil(redeemed*5000/debt) => delta*2*debt >= redeemed*1e4.
			if mulBig(nb-decayed, 2, debt).Cmp(mulBig(redeemed, BpsScale)) < 0 {
				t.Fatalf("bump under-charges: delta %d redeemed %d debt %d", nb-decayed, redeemed, debt)
			}
		}
		if amt, ok := RedemptionFeeAusd(redeemed, fee); ok {
			if mulBig(amt, BpsScale).Cmp(mulBig(redeemed, fee)) < 0 {
				t.Fatal("fee amount must round up")
			}
		}
	})
}
