package mathfuzz

import (
	"encoding/binary"
	"errors"
	"os"
	"testing"
)

func mustNoErr(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func mustInvariants(t *testing.T, s *PoolSim) {
	t.Helper()
	if err := s.CheckInvariants(); err != nil {
		t.Fatal(err)
	}
}

func TestSPSingleOffsetExact(t *testing.T) {
	s := NewPoolSim()
	mustNoErr(t, s.Deposit("alice", 1_000_000_000)) // 1000 aUSD
	mustNoErr(t, s.Offset(100_000_000, 1_000_000))  // burn 100 aUSD, receive 1 GNOT
	sn := s.Deposits["alice"]
	if got := s.Pool.CompoundedDeposit(sn); got != 900_000_000 {
		t.Fatalf("compounded = %d", got)
	}
	if g, _ := s.Pool.CollateralGain(sn); g != 1_000_000 {
		t.Fatalf("coll gain = %d", g)
	}
	if s.Pool.P != 900_000_000_000_000_000 || s.Pool.ErrDebt != 0 {
		t.Fatalf("P=%d errDebt=%d", s.Pool.P, s.Pool.ErrDebt)
	}
	mustNoErr(t, s.DistributeInterest(9_000_000))
	if g, _ := s.Pool.YieldGain(sn); g != 9_000_000 {
		t.Fatalf("yield gain = %d", g)
	}
	mustInvariants(t, s)
	w, err := s.Withdraw("alice", MaxUint64)
	mustNoErr(t, err)
	if w != 900_000_000 || s.CollPaid != 1_000_000 || s.YieldPaid != 9_000_000 || s.Pool.TotalDeposits != 0 {
		t.Fatalf("withdraw w=%d coll=%d yield=%d td=%d", w, s.CollPaid, s.YieldPaid, s.Pool.TotalDeposits)
	}
	// Empty pool: interest is routed to ProtocolReserve.
	mustNoErr(t, s.DistributeInterest(5))
	if s.Reserve != 5 {
		t.Fatalf("reserve = %d", s.Reserve)
	}
	if _, err := s.Pool.Offset(1, 1); !errors.Is(err, ErrPoolEmpty) {
		t.Fatalf("offset on empty pool: %v", err)
	}
}

func TestSPMultiScaleLiquidations(t *testing.T) {
	s := NewPoolSim()
	mustNoErr(t, s.Deposit("alice", 1_000_000_000_000)) // 1M aUSD
	// Burn all but 1 aUSD: P 1e18 -> 1e12, no scale change yet.
	mustNoErr(t, s.Offset(1_000_000_000_000-1_000_000, 500_000_000_000))
	if s.Pool.P != 1_000_000_000_000 || s.Pool.Scale != 0 {
		t.Fatalf("P=%d scale=%d", s.Pool.P, s.Pool.Scale)
	}
	if c := s.Pool.CompoundedDeposit(s.Deposits["alice"]); c != 1_000_000 {
		t.Fatalf("alice compounded = %d", c)
	}
	mustNoErr(t, s.Deposit("bob", 1_000_000))
	mustInvariants(t, s)
	// Burn all but 2 units: P 1e12 * 1e-6 = 1e6 < 1e9 -> one scale bump, P = 1e15.
	mustNoErr(t, s.Offset(2_000_000-2, 1_000_000))
	if s.Pool.Scale != 1 || s.Pool.P != 1_000_000_000_000_000 {
		t.Fatalf("after bump P=%d scale=%d", s.Pool.P, s.Pool.Scale)
	}
	a := s.Pool.CompoundedDeposit(s.Deposits["alice"])
	b := s.Pool.CompoundedDeposit(s.Deposits["bob"])
	if a != 1 || b != 1 {
		t.Fatalf("compounded across scale: alice=%d bob=%d", a, b)
	}
	mustInvariants(t, s)
	// Collateral gains straddle (scale_u, scale_u+1) and are all claimable.
	ga, _ := s.Pool.CollateralGain(s.Deposits["alice"])
	gb, _ := s.Pool.CollateralGain(s.Deposits["bob"])
	if ga+gb > s.CollHeld || ga < 500_000_000_000 {
		t.Fatalf("gains alice=%d bob=%d held=%d", ga, gb, s.CollHeld)
	}
	// A later offset in the new scale credits S[e][s+1]; old depositors still see it.
	mustNoErr(t, s.Offset(1, 1_000))
	mustInvariants(t, s)
	ga2, _ := s.Pool.CollateralGain(s.Deposits["alice"])
	if ga2 < ga {
		t.Fatal("collateral gain decreased")
	}
}

func TestSPDoubleScaleBump(t *testing.T) {
	sp := NewStabilityPool()
	sp.TotalDeposits = 1_000_000_000_000
	sp.P = 2_000_000_000
	// npf = 1e8 => prod = 2e17 < 1e18 => two bumps in one offset, P = prod.
	if _, err := sp.Offset(1_000_000_000_000-100, 0); err != nil {
		t.Fatal(err)
	}
	if sp.Scale != 2 || sp.P != 200_000_000_000_000_000 || sp.TotalDeposits != 100 {
		t.Fatalf("P=%d scale=%d td=%d", sp.P, sp.Scale, sp.TotalDeposits)
	}
	old := Snapshot{InitialAusd: 1_000_000_000_000, P: 2_000_000_000}
	if c := sp.CompoundedDeposit(old); c != 0 {
		t.Fatalf("dScale>=2 must compound to 0, got %d", c)
	}
}

func TestSPEpochResets(t *testing.T) {
	s := NewPoolSim()
	mustNoErr(t, s.Deposit("alice", 300))
	mustNoErr(t, s.Deposit("bob", 700))
	mustNoErr(t, s.Offset(1_000, 999)) // 100% depletion
	if s.Pool.Epoch != 1 || s.Pool.Scale != 0 || s.Pool.P != AccScale || s.Pool.TotalDeposits != 0 {
		t.Fatalf("epoch reset state %+v", *s.Pool)
	}
	for _, u := range []string{"alice", "bob"} {
		if c := s.Pool.CompoundedDeposit(s.Deposits[u]); c != 0 {
			t.Fatalf("%s compounded %d after depletion", u, c)
		}
	}
	ga, _ := s.Pool.CollateralGain(s.Deposits["alice"])
	gb, _ := s.Pool.CollateralGain(s.Deposits["bob"])
	if ga != 299 || gb != 699 { // floor(300*999/1000)=299, floor(700*999/1000)=699
		t.Fatalf("depletion gains alice=%d bob=%d", ga, gb)
	}
	mustInvariants(t, s)
	// New epoch deposits are unaffected by old snapshots.
	mustNoErr(t, s.Deposit("carol", 500))
	mustNoErr(t, s.Offset(250, 10))
	if c := s.Pool.CompoundedDeposit(s.Deposits["carol"]); c != 250 {
		t.Fatalf("carol compounded %d", c)
	}
	mustInvariants(t, s)
	// Old-epoch depositor re-depositing claims old-epoch gains then joins the new epoch.
	mustNoErr(t, s.Deposit("alice", 100))
	if s.Deposits["alice"].Epoch != 1 || s.Deposits["alice"].InitialAusd != 100 {
		t.Fatalf("alice snapshot %+v", s.Deposits["alice"])
	}
	mustInvariants(t, s)
}

func TestSPZeroProductFactorDepletion(t *testing.T) {
	// npf == 0 is only reachable when TD > 1e18; the remaining TD becomes dust.
	sp := NewStabilityPool()
	sp.TotalDeposits = 3_000_000_000_000_000_000
	dust, err := sp.Offset(sp.TotalDeposits-1, 0)
	if err != nil || dust != 1 || sp.Epoch != 1 || sp.TotalDeposits != 0 || sp.P != AccScale {
		t.Fatalf("npf==0: dust=%d err=%v state=%+v", dust, err, *sp)
	}
}

func TestSPDebtErrorRefundOverDistributes(t *testing.T) {
	// Fuzz-found counterexample (corpus 76dd7d3b7c583311): with the Liquity
	// LastDebtError refund, a deep offset leaving TD=1 gets npf=118 while the
	// exact ratio is 117.907, so virtual deposits exceed TD and the following
	// depletion over-distributes collateral. Without the refund it conserves.
	run := func(refund bool) error {
		s := NewPoolSim()
		s.Pool.DebtErrorRefund = refund
		steps := []func() error{
			func() error { return s.Deposit("alice", 9_644_335_137_171_882) },
			func() error { return s.Offset(1_163_106_817_542_928, 610_776_716_807) },
			func() error { return s.Offset(8_481_228_319_628_953, 95_472_800_892_423) }, // TD-1
			func() error { return s.Offset(1, 730_657_175_078_407) },                    // depletion
		}
		for _, st := range steps {
			if err := st(); err != nil {
				return err
			}
			if err := s.CheckInvariants(); err != nil {
				return err
			}
		}
		_, err := s.Withdraw("alice", MaxUint64)
		return err
	}
	if err := run(false); err != nil {
		t.Fatalf("default (no refund) must conserve: %v", err)
	}
	if err := run(true); !errors.Is(err, ErrInvariant) {
		t.Fatalf("refund variant expected to violate conservation, got %v", err)
	}
}

func TestSPOffsetGuards(t *testing.T) {
	sp := NewStabilityPool()
	sp.TotalDeposits = 10
	if _, err := sp.Offset(11, 0); !errors.Is(err, ErrOffsetTooLarge) {
		t.Fatalf("expected ErrOffsetTooLarge, got %v", err)
	}
	p, errDebt := sp.P, sp.ErrDebt
	if _, err := sp.Offset(0, 5); err != nil || sp.P != p || sp.ErrDebt != errDebt || sp.TotalDeposits != 10 {
		t.Fatalf("coll-only offset must not touch P/ErrDebt/TD: %+v", *sp)
	}
	if sp.SAt(0, 0).IsZero() {
		t.Fatal("coll-only offset must credit S")
	}

	// Zero-coll offset after TotalDeposits shrinks must NOT flush leftover ErrColl into S
	// (exact parity with gno/p/ausd/math/stability_pool.gno:111).
	sp2 := NewStabilityPool()
	sp2.TotalDeposits = 7
	if _, err := sp2.Offset(3, 1); err != nil { // 1*1e18 mod 7 = 6 -> ErrColl = 6 > new TD=4
		t.Fatal(err)
	}
	sBefore, errCollBefore := sp2.SAt(0, 0), sp2.ErrColl
	if errCollBefore == 0 {
		t.Fatal("expected non-zero ErrColl")
	}
	if _, err := sp2.Offset(1, 0); err != nil {
		t.Fatal(err)
	}
	if sp2.SAt(0, 0) != sBefore || sp2.ErrColl != errCollBefore {
		t.Fatalf("zero-coll offset flushed carry: S %v->%v ErrColl %d->%d", sBefore, sp2.SAt(0, 0), errCollBefore, sp2.ErrColl)
	}

	// Future corrupt epoch fails closed in CompoundedDeposit (parity with stability_pool.gno:247).
	if c := sp2.CompoundedDeposit(Snapshot{InitialAusd: 100, P: AccScale, Epoch: sp2.Epoch + 1}); c != 0 {
		t.Fatalf("future snapshot epoch must return 0, got %d", c)
	}
}

// --- Fuzzing -----------------------------------------------------------------

// spMaxTotalDeposits bounds TotalDeposits at 1e18 base units (1e12 aUSD), the
// regime where the Liquity error-correction carry is provably < 1 unit.
const spMaxTotalDeposits uint64 = 1_000_000_000_000_000_000

// spAmount maps a raw fuzz word onto a log-uniform amount in [1, 1e16].
func spAmount(raw uint64) uint64 {
	e := uint8(raw % 17)
	p, _ := Pow10(e)
	return (raw>>8)%p + 1
}

var spUsers = [...]string{"alice", "bob", "carol", "dave"}

func runSPOps(t *testing.T, data []byte) {
	s := NewPoolSim()
	for ops := 0; len(data) >= 10 && ops < 256; ops++ {
		op := data[0] % 6
		user := spUsers[data[1]%byte(len(spUsers))]
		raw := binary.LittleEndian.Uint64(data[2:10])
		data = data[10:]
		td := s.Pool.TotalDeposits
		var err error
		switch op {
		case 0: // deposit
			amt := spAmount(raw)
			if td+amt > spMaxTotalDeposits {
				continue
			}
			err = s.Deposit(user, amt)
		case 1: // withdraw (partial or full)
			amt := raw
			if raw&1 == 0 {
				amt = spAmount(raw >> 1)
			}
			_, err = s.Withdraw(user, amt)
		case 2:
			err = s.ClaimGains(user)
		case 3, 5: // liquidation offset
			if td == 0 {
				continue
			}
			sel := raw >> 4
			var debt uint64
			switch raw & 7 {
			case 0:
				debt = td // full depletion -> epoch reset
			case 1:
				debt = td - 1
			case 2:
				debt = td - MinU64(td, sel%1_000+1) + 0
			case 3:
				debt, _ = MulDiv64Floor(td, sel%10_000, 10_000)
			case 4:
				debt = sel % (td + 1)
			case 5: // leave ~1e-9 .. 1e-6 of TD -> forces scale bumps
				keep := td / (sel%999_000_000 + 1_000)
				debt = td - keep
			case 6:
				debt = 0
			default:
				if td > 3 {
					debt = td - 1 - sel%3
				}
			}
			coll := spAmount(raw >> 3)
			if op == 5 {
				coll = 0
			}
			err = s.Offset(debt, coll)
		case 4: // SP share of interest
			err = s.DistributeInterest(spAmount(raw))
		}
		if err != nil {
			if errors.Is(err, ErrOverflow) {
				continue
			}
			t.Fatalf("op %d (%d) user %s raw %d: %v", ops, op, user, raw, err)
		}
		if err := s.CheckInvariants(); err != nil {
			t.Fatalf("after op %d (%d) user %s raw %d: %v (state P=%d scale=%d epoch=%d td=%d)",
				ops, op, user, raw, err, s.Pool.P, s.Pool.Scale, s.Pool.Epoch, s.Pool.TotalDeposits)
		}
		if os.Getenv("MATHFUZZ_TRACE") != "" {
			t.Logf("op %d kind=%d user=%s raw=%d -> td=%d P=%d e=%d s=%d errColl=%d collHeld=%d deposits=%v",
				ops, op, user, raw, s.Pool.TotalDeposits, s.Pool.P, s.Pool.Epoch, s.Pool.Scale, s.Pool.ErrColl, s.CollHeld, s.Deposits)
		}
	}
	// Everyone exits: all claims must be payable from reserves.
	for _, u := range s.Users() {
		if _, err := s.Withdraw(u, MaxUint64); err != nil {
			t.Fatalf("final withdraw %s: %v", u, err)
		}
	}
}

func spSeed(ops ...[3]uint64) []byte {
	out := make([]byte, 0, len(ops)*10)
	for _, o := range ops {
		var w [8]byte
		binary.LittleEndian.PutUint64(w[:], o[2])
		out = append(out, byte(o[0]), byte(o[1]))
		out = append(out, w[:]...)
	}
	return out
}

func TestSPConservationSeeds(t *testing.T) {
	for _, seed := range spSeeds() {
		runSPOps(t, seed)
	}
}

func spSeeds() [][]byte {
	huge := uint64(16) | uint64(1)<<60 // exponent 16 => up to 1e16
	return [][]byte{
		spSeed([3]uint64{0, 0, huge}, [3]uint64{0, 1, 12 | 1<<20}, [3]uint64{3, 0, 5 | 7<<4}, [3]uint64{4, 0, 9 | 1<<30},
			[3]uint64{3, 0, 5 | 123456<<4}, [3]uint64{0, 2, 14 | 1<<40}, [3]uint64{3, 0, 1}, [3]uint64{1, 1, 1}),
		spSeed([3]uint64{0, 0, huge}, [3]uint64{3, 0, 0}, [3]uint64{0, 1, huge}, [3]uint64{3, 2, 2 | 999<<4},
			[3]uint64{3, 2, 7}, [3]uint64{2, 0, 0}, [3]uint64{1, 1, 0}),
		spSeed([3]uint64{0, 0, 3}, [3]uint64{0, 1, 5}, [3]uint64{3, 0, 4 | 9<<4}, [3]uint64{4, 3, 2},
			[3]uint64{5, 0, 3 | 5000<<4}, [3]uint64{3, 0, 1}, [3]uint64{0, 3, huge}, [3]uint64{3, 0, 5 | 77<<4}),
	}
}

func FuzzStabilityPoolConservation(f *testing.F) {
	for _, s := range spSeeds() {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, data []byte) { runSPOps(t, data) })
}
