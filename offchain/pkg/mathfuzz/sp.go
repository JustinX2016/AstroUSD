package mathfuzz

import "errors"

// Stability Pool errors.
var (
	ErrPoolEmpty      = errors.New("mathfuzz: stability pool has no deposits")
	ErrOffsetTooLarge = errors.New("mathfuzz: debtToOffset exceeds TotalDeposits")
	ErrOverflow       = errors.New("mathfuzz: arithmetic overflow")
	ErrInvariant      = errors.New("mathfuzz: invariant violated")
)

// EpochScale keys the S/B accumulator maps.
type EpochScale struct {
	Epoch uint64
	Scale uint64
}

// StabilityPool is the O(1) Liquity V2 P/S/B/Epoch/Scale accumulator state for
// one branch. P is kept as uint64 with invariant ScaleFactor <= P <= AccScale.
type StabilityPool struct {
	TotalDeposits uint64
	P             uint64
	Epoch         uint64
	Scale         uint64
	S             map[EpochScale]U128 // collateral gain accumulator
	B             map[EpochScale]U128 // aUSD yield accumulator
	ErrColl       uint64              // carry of coll*1e18 numerator, < TotalDeposits
	ErrDebt       uint64              // over-charge carry of debt*1e18 numerator
	ErrYield      uint64              // carry of yield*1e18 numerator
	// DebtErrorRefund opts into the Liquity LastDebtError refund (num = debt*1e18
	// - ErrDebt). It is OFF by default: the refund can make the product factor
	// exceed the exact ratio by up to 1/npf, so sum(I*P/P_u) > TD after deep
	// offsets and later S credits over-distribute collateral (fuzz-found; see
	// TestSPDebtErrorRefundOverDistributes). Default: loss = ceil(debt*1e18/TD).
	DebtErrorRefund bool
}

// Snapshot is a depositor's SPDeposit (InitialAusd + P/S/B/Epoch/Scale).
type Snapshot struct {
	InitialAusd uint64
	P           uint64
	S           U128
	B           U128
	Epoch       uint64
	Scale       uint64
}

// NewStabilityPool returns an empty pool with P = 1e18.
func NewStabilityPool() *StabilityPool {
	return &StabilityPool{
		P: AccScale,
		S: make(map[EpochScale]U128),
		B: make(map[EpochScale]U128),
	}
}

func (sp *StabilityPool) key() EpochScale { return EpochScale{Epoch: sp.Epoch, Scale: sp.Scale} }

// SAt returns S[epoch][scale] (zero if unset).
func (sp *StabilityPool) SAt(epoch, scale uint64) U128 { return sp.S[EpochScale{epoch, scale}] }

// BAt returns B[epoch][scale] (zero if unset).
func (sp *StabilityPool) BAt(epoch, scale uint64) U128 { return sp.B[EpochScale{epoch, scale}] }

func (sp *StabilityPool) resetEpoch() {
	sp.TotalDeposits = 0
	sp.Epoch++
	sp.Scale = 0
	sp.P = AccScale
	sp.ErrColl, sp.ErrDebt, sp.ErrYield = 0, 0, 0
}

// addPerUnit computes perUnit = floor((x*1e18 + carry) / TD), the new carry,
// and the marginal accumulator increment floor(perUnit * P / 1e18).
func (sp *StabilityPool) addPerUnit(x, carry uint64) (U128, uint64, error) {
	num, ov := Mul64(x, AccScale).Add(U128From64(carry))
	if ov {
		return U128{}, 0, ErrOverflow
	}
	per, rem := num.Div64(sp.TotalDeposits)
	marg, ok := MulDivU128x64Floor(per, sp.P, AccScale)
	if !ok {
		return U128{}, 0, ErrOverflow
	}
	return marg, rem, nil
}

// Offset absorbs debtToOffset aUSD of liquidated debt in exchange for collToAdd
// collateral. It returns the aUSD dust that becomes unclaimable (and is routed
// to ProtocolReserve) when the product factor rounds to zero.
//
// Exact semantics (gno/p/ausd/math parity, with the fuzz-found fix applied):
//
//	collNum = coll*1e18 + ErrColl; cpu = floor(collNum/TD); ErrColl = collNum - cpu*TD
//	S[e][s] += floor(cpu*P/1e18)
//	debt == TD                -> depletion: TD=0, Epoch++, Scale=0, P=1e18, all carries = 0
//	debt == 0                 -> stop (P, Scale, ErrDebt untouched)
//	num  = debt*1e18          (DebtErrorRefund: minus ErrDebt if ErrDebt < debt*1e18)
//	loss = ceil(num/TD); ErrDebt = loss*TD - num (over-charge, informational by default)
//	npf  = 1e18 - loss; TD -= debt
//	npf == 0                  -> depletion, dust = remaining TD
//	prod = P*npf; P' = floor(prod/1e18); if P' < 1e9 {P' = floor(prod/1e9); Scale++};
//	if P' < 1e9 {P' = prod; Scale++}   (at most +2 per offset; 1e9 <= P' <= 1e18)
func (sp *StabilityPool) Offset(debtToOffset, collToAdd uint64) (dust uint64, err error) {
	if sp.TotalDeposits == 0 {
		if debtToOffset == 0 && collToAdd == 0 {
			return 0, nil
		}
		return 0, ErrPoolEmpty
	}
	if debtToOffset > sp.TotalDeposits {
		return 0, ErrOffsetTooLarge
	}
	if collToAdd > 0 {
		k := sp.key()
		marg, errColl, err := sp.addPerUnit(collToAdd, sp.ErrColl)
		if err != nil {
			return 0, err
		}
		s, ov := sp.S[k].Add(marg)
		if ov {
			return 0, ErrOverflow
		}
		sp.S[k] = s
		sp.ErrColl = errColl
	}

	if debtToOffset == sp.TotalDeposits {
		sp.resetEpoch()
		return 0, nil
	}
	if debtToOffset == 0 {
		// No debt-loss step: P, Scale and ErrDebt are untouched.
		return 0, nil
	}

	// Optional Liquity error-correction refund (see DebtErrorRefund): only when
	// the carried over-charge is strictly below the new numerator.
	num := Mul64(debtToOffset, AccScale)
	if e := U128From64(sp.ErrDebt); sp.DebtErrorRefund && e.Cmp(num) < 0 {
		num, _ = num.Sub(e)
	}
	td := sp.TotalDeposits
	lossQ, rem := num.Div64(td)
	if rem != 0 {
		lossQ, _ = lossQ.Add(U128{Lo: 1})
	}
	// debt < TD => num < TD*1e18 => loss <= 1e18.
	loss := lossQ.Lo
	over, _ := Mul64(loss, td).Sub(num)
	sp.ErrDebt = over.Lo // < TD
	npf := AccScale - loss
	sp.TotalDeposits = td - debtToOffset

	if npf == 0 {
		dust = sp.TotalDeposits
		sp.resetEpoch()
		return dust, nil
	}
	prod := Mul64(sp.P, npf)
	newP, _ := prod.Div64(AccScale)
	if newP.Lo < ScaleFactor {
		newP, _ = prod.Div64(ScaleFactor)
		sp.Scale++
		if newP.Lo < ScaleFactor {
			newP = prod // P >= 1e9 and npf >= 1 => prod >= 1e9, and prod < 1e18 here
			sp.Scale++
		}
	}
	sp.P = newP.Lo
	return 0, nil
}

// DistributeInterest credits yieldAusd to depositors through B. When the pool is
// empty the full amount is returned to be routed to ProtocolReserve.
//
//	yNum = y*1e18 + ErrYield; ypu = floor(yNum/TD); ErrYield = yNum - ypu*TD
//	B[e][s] += floor(ypu*P/1e18)
func (sp *StabilityPool) DistributeInterest(yieldAusd uint64) (toReserve uint64, err error) {
	if yieldAusd == 0 {
		return 0, nil
	}
	if sp.TotalDeposits == 0 {
		return yieldAusd, nil
	}
	k := sp.key()
	marg, errYield, err := sp.addPerUnit(yieldAusd, sp.ErrYield)
	if err != nil {
		return 0, err
	}
	b, ov := sp.B[k].Add(marg)
	if ov {
		return 0, ErrOverflow
	}
	sp.B[k] = b
	sp.ErrYield = errYield
	return 0, nil
}

// TakeSnapshot returns the snapshot a depositor stores for initialAusd now.
func (sp *StabilityPool) TakeSnapshot(initialAusd uint64) Snapshot {
	k := sp.key()
	return Snapshot{
		InitialAusd: initialAusd,
		P:           sp.P,
		S:           sp.S[k],
		B:           sp.B[k],
		Epoch:       sp.Epoch,
		Scale:       sp.Scale,
	}
}

// CompoundedDeposit returns the depositor's remaining aUSD:
// epoch_u != Epoch -> 0; dScale 0 -> floor(I*P/P_u); 1 -> floor(floor(I*P/P_u)/1e9);
// >= 2 -> 0; clamped to <= I.
func (sp *StabilityPool) CompoundedDeposit(sn Snapshot) uint64 {
	if sn.InitialAusd == 0 || sn.P == 0 || sn.Epoch != sp.Epoch || sn.Scale > sp.Scale {
		return 0
	}
	// The intermediate floor(I*P/P_u) needs 128 bits: across one scale bump P
	// can be ~1e18 while P_u is ~1e9, i.e. up to I*1e9 before the /1e9 step.
	q, ok := MulDivU128x64Floor(U128From64(sn.InitialAusd), sp.P, sn.P)
	if !ok {
		return 0
	}
	switch sp.Scale - sn.Scale {
	case 0:
	case 1:
		q, _ = q.Div64(ScaleFactor)
	default:
		return 0
	}
	if !q.IsUint64() {
		return 0 // fail closed (only reachable with a corrupt snapshot P_u < P)
	}
	return MinU64(q.Lo, sn.InitialAusd)
}

// gain = floor(I*(acc[e_u][s_u]-snap)/P_u) + floor(floor(I*acc[e_u][s_u+1]/P_u)/1e9).
func gainFrom(acc map[EpochScale]U128, snapAcc U128, sn Snapshot) (uint64, error) {
	if sn.InitialAusd == 0 {
		return 0, nil
	}
	if sn.P == 0 {
		return 0, ErrInvariant
	}
	first, ok := SubU128(acc[EpochScale{sn.Epoch, sn.Scale}], snapAcc)
	if !ok {
		return 0, ErrInvariant
	}
	g1, ok := MulDivU128x64Floor(first, sn.InitialAusd, sn.P)
	if !ok {
		return 0, ErrOverflow
	}
	g2, ok := MulDivU128x64Floor(acc[EpochScale{sn.Epoch, sn.Scale + 1}], sn.InitialAusd, sn.P)
	if !ok {
		return 0, ErrOverflow
	}
	g2, _ = g2.Div64(ScaleFactor)
	sum, ov := g1.Add(g2)
	if ov || !sum.IsUint64() {
		return 0, ErrOverflow
	}
	return sum.Lo, nil
}

// CollateralGain returns the depositor's claimable liquidation collateral.
func (sp *StabilityPool) CollateralGain(sn Snapshot) (uint64, error) {
	return gainFrom(sp.S, sn.S, sn)
}

// YieldGain returns the depositor's claimable aUSD interest yield.
func (sp *StabilityPool) YieldGain(sn Snapshot) (uint64, error) {
	return gainFrom(sp.B, sn.B, sn)
}
