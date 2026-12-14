package mathfuzz

import (
	"encoding/binary"
	"math/big"
	"testing"
)

func TestICRAndInterestExamples(t *testing.T) {
	// 1500 GNOT (6 dec) @ $1.00 against 1000 aUSD -> 150.00%.
	icr, ok := VaultICRBps(1_500_000_000, 100_000_000, 6, 1_000_000_000)
	if !ok || icr != 15_000 {
		t.Fatalf("ICR = %d", icr)
	}
	// 1 wETH (18 dec) @ $3000 against 2000 aUSD -> 150.00%.
	icr, ok = VaultICRBps(1_000_000_000_000_000_000, 300_000_000_000, 18, 2_000_000_000)
	if !ok || icr != 15_000 {
		t.Fatalf("wETH ICR = %d", icr)
	}
	if ICRBps(123, 0) != MaxUint64 || ICRBps(MaxUint64, 1) != MaxUint64 {
		t.Fatal("ICR saturation")
	}
	// 1000 aUSD at 5%/yr for one year -> exactly 50 aUSD.
	if got, ok := AccruedInterest(1_000_000_000, 500, int64(SecPerYear)); !ok || got != 50_000_000 {
		t.Fatalf("interest = %d", got)
	}
	// One second of interest on 1 aUSD-unit rounds up to 1.
	if got, _ := AccruedInterest(1, 1, 1); got != 1 {
		t.Fatalf("ceil interest = %d", got)
	}
	if got, _ := AccruedInterest(1_000, 500, -5); got != 0 {
		t.Fatal("negative dt must accrue nothing")
	}
	// 7-day cooldown fee: 10,000 aUSD at 4.5% -> ceil(1e10*450*604800/(1e4*31536000)).
	fee, ok := RateChangeFeeAusd(10_000_000_000, 400, 450, 1_000, 1_000+86_400, 604_800)
	_, wantC := floorCeilBig(mulBig(10_000_000_000, 450, 604_800), mulBig(BpsScale, SecPerYear))
	if !ok || bu(fee).Cmp(wantC) != 0 {
		t.Fatalf("rate fee %d want %s", fee, wantC)
	}
	// ECON-05: jumping down 2000 -> 50 inside cooldown still charges on max(2000, 50) = 2000 bps.
	downFee, okD := RateChangeFeeAusd(10_000_000_000, 2000, 50, 1_000, 1_000+86_400, 604_800)
	_, wantDown := floorCeilBig(mulBig(10_000_000_000, 2000, 604_800), mulBig(BpsScale, SecPerYear))
	if !okD || bu(downFee).Cmp(wantDown) != 0 {
		t.Fatalf("down-jump rate fee %d want %s", downFee, wantDown)
	}
	if fee, _ := RateChangeFeeAusd(10_000_000_000, 400, 450, 1_000, 1_000+604_800, 604_800); fee != 0 {
		t.Fatal("no fee after cooldown")
	}
	sp, res, eco := SplitInterest(1_000_001)
	if sp != 750_000 || eco != 100_000 || res != 150_001 {
		t.Fatalf("split %d %d %d", sp, res, eco)
	}
}

func TestRedistributionZeroSkipsCarry(t *testing.T) {
	// Parity with gno/p/ausd/math/redistribution.gno:29,42: a zero coll or zero debt
	// distribution after totalStake shrinks must not flush leftover carry.
	var r Redistribution
	if err := r.Distribute(1, 1, 7); err != nil { // 1e18 mod 7 = 6 -> ErrColl=6, ErrDebt=6
		t.Fatal(err)
	}
	lc0, ec0 := r.LColl, r.ErrColl
	ld0, ed0 := r.LDebt, r.ErrDebt
	if ec0 == 0 || ed0 == 0 {
		t.Fatal("expected non-zero carries")
	}
	if err := r.Distribute(0, 2, 3); err != nil {
		t.Fatal(err)
	}
	if r.LColl != lc0 || r.ErrColl != ec0 {
		t.Fatalf("zero-coll distribute flushed carry: LColl %v->%v ErrColl %d->%d", lc0, r.LColl, ec0, r.ErrColl)
	}
	ld1, ed1 := r.LDebt, r.ErrDebt
	if err := r.Distribute(2, 0, 2); err != nil {
		t.Fatal(err)
	}
	if r.LDebt != ld1 || r.ErrDebt != ed1 {
		t.Fatalf("zero-debt distribute flushed carry: LDebt %v->%v ErrDebt %d->%d", ld1, r.LDebt, ed1, r.ErrDebt)
	}
	if ld1 == ld0 {
		t.Fatal("non-zero debt distribute should advance LDebt")
	}
}

func FuzzICRRounding(f *testing.F) {
	f.Add(uint64(1_500_000_000), uint64(100_000_000), uint8(6), uint64(1_000_000_000), uint64(15_000))
	f.Add(MaxUint64, MaxUint64, uint8(0), uint64(1), uint64(11_000))
	f.Add(uint64(1), uint64(1), uint8(18), uint64(0), uint64(12_500))
	f.Fuzz(func(t *testing.T, coll, price uint64, dec uint8, debt, mcr uint64) {
		dec %= 30
		v, ok := CollValueUsd8(coll, price, dec)
		exactVal := new(big.Rat).SetFrac(mulBig(coll, price), pow10Big(dec))
		wantV, _ := floorCeilBig(mulBig(coll, price), pow10Big(dec))
		if wantV.Cmp(maxU64Big) > 0 {
			if ok {
				t.Fatal("coll value overflow undetected")
			}
			return
		}
		if !ok || bu(v).Cmp(wantV) != 0 {
			t.Fatalf("CollValueUsd8 = %d want %s", v, wantV)
		}
		icr := ICRBps(v, debt)
		if debt == 0 {
			if icr != MaxUint64 {
				t.Fatal("zero debt must be infinite ICR")
			}
			return
		}
		wantICR, _ := floorCeilBig(new(big.Int).Mul(bu(v), bu(BpsScale)), mulBig(debt, UsdToAusdFactor))
		if wantICR.Cmp(maxU64Big) > 0 {
			if icr != MaxUint64 {
				t.Fatal("ICR must saturate")
			}
		} else if bu(icr).Cmp(wantICR) != 0 {
			t.Fatalf("ICR %d want %s", icr, wantICR)
		}
		// Conservative MCR check against the TRUE (unfloored) collateral value.
		if MeetsRatio(icr, mcr) {
			lhs := new(big.Rat).Mul(exactVal, new(big.Rat).SetUint64(BpsScale))
			rhs := new(big.Rat).SetInt(mulBig(mcr, debt, UsdToAusdFactor))
			if lhs.Cmp(rhs) < 0 {
				t.Fatalf("ICR %d >= MCR %d but exact ratio below MCR", icr, mcr)
			}
		}
		// Monotonicity: more collateral never lowers ICR; more debt never raises it.
		if v < MaxUint64 && ICRBps(v+1, debt) < icr {
			t.Fatal("ICR not monotone in collateral")
		}
		if debt < MaxUint64 && ICRBps(v, debt+1) > icr {
			t.Fatal("ICR not monotone in debt")
		}
		if TCRBps(v, debt) != icr {
			t.Fatal("TCR rounding differs from ICR")
		}
	})
}

func FuzzAccruedInterest(f *testing.F) {
	f.Add(uint64(1_000_000_000), uint64(500), int64(31_536_000))
	f.Add(MaxUint64, uint64(5_000), int64(1<<40))
	f.Add(uint64(1), uint64(1), int64(1))
	f.Fuzz(func(t *testing.T, principal, rate uint64, dt int64) {
		got, ok := AccruedInterest(principal, rate, dt)
		if dt <= 0 {
			if !ok || got != 0 {
				t.Fatal("non-positive dt must accrue 0")
			}
			return
		}
		fl, ce := floorCeilBig(mulBig(principal, rate, uint64(dt)), mulBig(BpsScale, SecPerYear))
		if ce.Cmp(maxU64Big) > 0 {
			if ok {
				t.Fatal("interest overflow undetected")
			}
			return
		}
		if !ok || bu(got).Cmp(ce) != 0 {
			t.Fatalf("interest %d want ceil %s", got, ce)
		}
		// Ceil: never below exact, at most one unit above floor.
		if bu(got).Cmp(fl) < 0 || new(big.Int).Sub(bu(got), fl).Cmp(bigOne) > 0 {
			t.Fatal("interest rounding bound violated")
		}
		if dt < 1<<62 {
			next, ok2 := AccruedInterest(principal, rate, dt+1)
			if ok2 && next < got {
				t.Fatal("interest not monotone in dt")
			}
		}
		total, okT := TotalDebtAusd(principal, 0, got)
		if okT && total < principal {
			t.Fatal("total debt below principal")
		}
	})
}

func FuzzRateChangeFee(f *testing.F) {
	f.Add(uint64(10_000_000_000), uint64(300), uint64(450), int64(0), int64(86_400), int64(604_800))
	f.Add(MaxUint64, MaxUint64, uint64(100), int64(0), int64(0), int64(1_209_600))
	f.Fuzz(func(t *testing.T, debt, oldRate, newRate uint64, last, now, cooldown int64) {
		got, ok := RateChangeFeeAusd(debt, oldRate, newRate, last, now, cooldown)
		inCooldown := cooldown > 0 && now-last < cooldown
		if !inCooldown {
			if !ok || got != 0 {
				t.Fatal("fee outside cooldown must be 0")
			}
			return
		}
		effRate := MaxU64(oldRate, newRate)
		_, ce := floorCeilBig(mulBig(debt, effRate, uint64(cooldown)), mulBig(BpsScale, SecPerYear))
		if ce.Cmp(maxU64Big) > 0 {
			if ok {
				t.Fatal("fee overflow undetected")
			}
			return
		}
		if !ok || bu(got).Cmp(ce) != 0 {
			t.Fatalf("fee %d want %s", got, ce)
		}
	})
}

func FuzzSplitInterest(f *testing.F) {
	f.Add(uint64(0))
	f.Add(uint64(1_000_001))
	f.Add(MaxUint64)
	f.Fuzz(func(t *testing.T, amt uint64) {
		sp, res, eco := SplitInterest(amt)
		sum := new(big.Int).Add(bu(sp), bu(res))
		sum.Add(sum, bu(eco))
		if sum.Cmp(bu(amt)) != 0 {
			t.Fatalf("split sum %s != %d", sum, amt)
		}
		wantSP, _ := floorCeilBig(mulBig(amt, SplitSPBps), bu(BpsScale))
		wantRes, _ := floorCeilBig(mulBig(amt, SplitReserveBps), bu(BpsScale))
		if bu(sp).Cmp(wantSP) != 0 || bu(res).Cmp(wantRes) < 0 {
			t.Fatal("split shares out of bounds")
		}
	})
}

// FuzzRedistributionConservation distributes liquidated coll/debt over a fixed
// set of vault stakes (total stake <= 1e18) and checks that summed pending
// collateral never exceeds what was distributed (Floor) while summed pending
// debt always covers it (Ceil) with at most one unit per vault of over-charge.
func FuzzRedistributionConservation(f *testing.F) {
	f.Add([]byte{3, 1, 2, 3, 10, 20, 30, 40, 50, 60, 70, 80, 90})
	f.Add([]byte{1, 255, 255, 255, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1})
	f.Fuzz(func(t *testing.T, data []byte) {
		if len(data) < 2 {
			return
		}
		n := int(data[0]%6) + 1
		data = data[1:]
		stakes := make([]uint64, 0, n)
		var total uint64
		for i := 0; i < n && len(data) >= 4; i++ {
			s := uint64(binary.LittleEndian.Uint32(data[:4]))*uint64(i*7919+1)%1_000_000_000_000_000 + 1
			data = data[4:]
			stakes = append(stakes, s)
			total += s
		}
		if len(stakes) == 0 {
			return
		}
		var r Redistribution
		var sumColl, sumDebt uint64
		for ops := 0; len(data) >= 8 && ops < 64; ops++ {
			raw := binary.LittleEndian.Uint64(data[:8])
			data = data[8:]
			coll := raw % 1_000_000_000_000_000
			debt := (raw >> 7) % 1_000_000_000_000_000
			if err := r.Distribute(coll, debt, total); err != nil {
				t.Fatalf("distribute: %v", err)
			}
			sumColl += coll
			sumDebt += debt
		}
		var pc, pd uint64
		for _, s := range stakes {
			c, ok1 := PendingRedistColl(s, r.LColl, U128{})
			d, ok2 := PendingRedistDebt(s, r.LDebt, U128{})
			if !ok1 || !ok2 {
				t.Fatal("pending overflow")
			}
			pc += c
			pd += d
		}
		if pc > sumColl {
			t.Fatalf("pending coll %d > distributed %d", pc, sumColl)
		}
		if pd < sumDebt || pd > sumDebt+uint64(len(stakes)) {
			t.Fatalf("pending debt %d outside [%d, %d+%d]", pd, sumDebt, sumDebt, len(stakes))
		}
	})
}
