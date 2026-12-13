package mathfuzz

import (
	"fmt"
	"sort"
)

// PoolSim is a reference model of the r/ausd/stability_pool realm built on
// StabilityPool. It tracks physical reserves (aUSD deposits, collateral,
// yield) and depositor snapshots so conservation can be checked after every
// operation: the sum of all depositors' claims must never exceed reserves.
type PoolSim struct {
	Pool      *StabilityPool
	Deposits  map[string]Snapshot
	CollHeld  uint64 // collateral physically held for depositors
	YieldHeld uint64 // aUSD yield physically held for depositors
	Reserve   uint64 // aUSD routed to ProtocolReserve (dust + yield with empty pool)
	CollPaid  uint64
	YieldPaid uint64
}

// NewPoolSim returns an empty simulator.
func NewPoolSim() *PoolSim {
	return &PoolSim{Pool: NewStabilityPool(), Deposits: make(map[string]Snapshot)}
}

// settle pays out pending collateral/yield gains and returns the compounded deposit.
func (s *PoolSim) settle(user string) (uint64, error) {
	sn, ok := s.Deposits[user]
	if !ok {
		return 0, nil
	}
	cg, err := s.Pool.CollateralGain(sn)
	if err != nil {
		return 0, err
	}
	yg, err := s.Pool.YieldGain(sn)
	if err != nil {
		return 0, err
	}
	if cg > s.CollHeld {
		return 0, fmt.Errorf("%w: user %s coll gain %d > held %d", ErrInvariant, user, cg, s.CollHeld)
	}
	if yg > s.YieldHeld {
		return 0, fmt.Errorf("%w: user %s yield gain %d > held %d", ErrInvariant, user, yg, s.YieldHeld)
	}
	s.CollHeld -= cg
	s.YieldHeld -= yg
	s.CollPaid += cg
	s.YieldPaid += yg
	return s.Pool.CompoundedDeposit(sn), nil
}

func (s *PoolSim) store(user string, initial uint64) {
	if initial == 0 {
		delete(s.Deposits, user)
		return
	}
	s.Deposits[user] = s.Pool.TakeSnapshot(initial)
}

// Deposit settles gains and adds amount to the user's compounded deposit.
func (s *PoolSim) Deposit(user string, amount uint64) error {
	comp, err := s.settle(user)
	if err != nil {
		return err
	}
	td, ok := AddU64(s.Pool.TotalDeposits, amount)
	if !ok {
		return ErrOverflow
	}
	newInitial, ok := AddU64(comp, amount)
	if !ok {
		return ErrOverflow
	}
	s.Pool.TotalDeposits = td
	s.store(user, newInitial)
	return nil
}

// Withdraw settles gains and withdraws min(amount, compounded) aUSD.
func (s *PoolSim) Withdraw(user string, amount uint64) (uint64, error) {
	comp, err := s.settle(user)
	if err != nil {
		return 0, err
	}
	w := MinU64(amount, comp)
	if w > s.Pool.TotalDeposits {
		return 0, fmt.Errorf("%w: withdraw %d > TotalDeposits %d", ErrInvariant, w, s.Pool.TotalDeposits)
	}
	s.Pool.TotalDeposits -= w
	s.store(user, comp-w)
	return w, nil
}

// ClaimGains pays out collateral and yield gains, keeping the principal.
func (s *PoolSim) ClaimGains(user string) error {
	comp, err := s.settle(user)
	if err != nil {
		return err
	}
	if _, ok := s.Deposits[user]; ok {
		s.store(user, comp)
	}
	return nil
}

// Offset liquidates debt against the pool, receiving coll.
func (s *PoolSim) Offset(debt, coll uint64) error {
	held, ok := AddU64(s.CollHeld, coll)
	if !ok {
		return ErrOverflow
	}
	dust, err := s.Pool.Offset(debt, coll)
	if err != nil {
		return err
	}
	s.CollHeld = held
	s.Reserve += dust
	return nil
}

// DistributeInterest credits y aUSD of SP-share interest.
func (s *PoolSim) DistributeInterest(y uint64) error {
	held, ok := AddU64(s.YieldHeld, y)
	if !ok {
		return ErrOverflow
	}
	toReserve, err := s.Pool.DistributeInterest(y)
	if err != nil {
		return err
	}
	if toReserve > 0 {
		s.Reserve += toReserve
		return nil
	}
	s.YieldHeld = held
	return nil
}

// Users returns depositor names in deterministic order.
func (s *PoolSim) Users() []string {
	out := make([]string, 0, len(s.Deposits))
	for u := range s.Deposits {
		out = append(out, u)
	}
	sort.Strings(out)
	return out
}

// CheckInvariants verifies P bounds and that summed depositor claims never
// exceed TotalDeposits / collateral held / yield held.
func (s *PoolSim) CheckInvariants() error {
	p := s.Pool
	if p.P < ScaleFactor || p.P > AccScale {
		return fmt.Errorf("%w: P=%d out of [1e9, 1e18]", ErrInvariant, p.P)
	}
	// Note: ErrColl/ErrYield are < TotalDeposits at the time they were produced,
	// but TD changes afterwards; the carries telescope, so no bound vs current TD.
	var sumDep, sumColl, sumYield U128
	for _, u := range s.Users() {
		sn := s.Deposits[u]
		cg, err := p.CollateralGain(sn)
		if err != nil {
			return fmt.Errorf("coll gain %s: %w", u, err)
		}
		yg, err := p.YieldGain(sn)
		if err != nil {
			return fmt.Errorf("yield gain %s: %w", u, err)
		}
		sumDep, _ = sumDep.Add(U128From64(p.CompoundedDeposit(sn)))
		sumColl, _ = sumColl.Add(U128From64(cg))
		sumYield, _ = sumYield.Add(U128From64(yg))
	}
	if sumDep.Cmp(U128From64(p.TotalDeposits)) > 0 {
		return fmt.Errorf("%w: sum compounded %s > TotalDeposits %d", ErrInvariant, sumDep, p.TotalDeposits)
	}
	if sumColl.Cmp(U128From64(s.CollHeld)) > 0 {
		return fmt.Errorf("%w: sum coll gains %s > CollHeld %d", ErrInvariant, sumColl, s.CollHeld)
	}
	if sumYield.Cmp(U128From64(s.YieldHeld)) > 0 {
		return fmt.Errorf("%w: sum yield gains %s > YieldHeld %d", ErrInvariant, sumYield, s.YieldHeld)
	}
	return nil
}
