// Package keeper implements the permissionless aUSD liquidation and Auto-Rate
// Delegate keeper bot (zero-CGO, stdlib only).
//
// Each polling cycle:
//  1. Fetches branches from cdp_engine.ExportBranchesJSON() and optional bridge
//     health from por_v2.ExportPoRJSON().
//  2. Paginates active vaults per branch (200/page, up to 50 pages = 10,000 vaults).
//  3. Fetches fresh M-of-N signed AstroOracle bundles (/api/pull) and computes
//     exact 128/192-bit live ICR via pkg/mathfuzz (zero float rounding).
//  4. Batches underwater vaults (ICR < MCR) sorted by lowest ICR into
//     cdp_engine.LiquidateBatch(branchID, vaultIDsCSV, packedObs).
//  5. For vaults delegating to KeeperAddress (SetRateDelegate), computes a safe
//     interest rate above the bottom TargetRedemptionBufferBps (default 15%) of
//     branch debt, clamps to [minRateBps, maxRateBps], respects the 7-day
//     cooldown, and submits cdp_engine.UpdateDelegatedRate(vaultID, targetBps).
package keeper

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/AstroTeam/aUSD/offchain/pkg/gno"
	"github.com/AstroTeam/aUSD/offchain/pkg/mathfuzz"
	"github.com/AstroTeam/aUSD/offchain/pkg/oracle"
	"github.com/AstroTeam/aUSD/offchain/pkg/store"
)

const (
	defaultPollInterval          = 3 * time.Second
	defaultFailBackoff           = 15 * time.Second
	defaultMaxBatchSize          = 5
	maxAllowedBatchSize          = 50
	defaultMaxRateUpdatesPerCycle = 10
	oracleRefreshAgeSec          = int64(15)
	defaultVaultPageSize         = 200
	defaultMaxVaultPages         = 50
	defaultRedemptionBufBps      = 1500 // 15% of branch debt ahead in redemption queue
	defaultRateStepBps           = 25   // +0.25% buffer above the 15% cutoff band
	defaultMinRateDeltaBps       = 10   // 0.10% hysteresis to avoid unnecessary rate churn
	defaultRateCooldownSec       = int64(604_800)
	maxBackoffEntries            = 10_000
)

// RPCClient is the read-only Gno RPC subset required by the keeper.
type RPCClient interface {
	Status(ctx context.Context) (gno.StatusInfo, error)
	QEval(ctx context.Context, expr string) (string, error)
	QEvalJSON(ctx context.Context, expr string, dst any) error
}

// OracleClient is the AstroOracle Pull subset required by the keeper.
type OracleClient interface {
	FetchPrice(ctx context.Context, feedID string) (oracle.PriceBundle, error)
}

// TxBroadcaster is the transaction broadcaster subset required by the keeper.
type TxBroadcaster interface {
	Call(ctx context.Context, pkgPath, fn string, args []string, send string) (string, error)
}

// Config configures the aUSD keeper service.
type Config struct {
	EngineRealm            string
	PoRRealm               string
	KeeperAddress          string        // optional bech32 address for Auto-Rate Delegate loop
	PollInterval           time.Duration // default 3s
	FailBackoff            time.Duration // per-item failure backoff; default 15s
	MaxBatchSize           int           // vaults per LiquidateBatch; default 5, max 50
	MinDelegatedDebtAusd   uint64        // minimum live debt for Auto-Rate Delegate rebalancing (M-04)
	MaxRateUpdatesPerCycle int           // max UpdateDelegatedRate tx/cycle per branch; default 10 (M-04)
	TargetRedemptionBufBps uint64        // debt % buffer ahead in queue; default 1500 (15%)
	RateStepBps            uint64        // safety step above buffer cutoff; default 25 bps
	MinRateDeltaBps        uint64        // hysteresis threshold; default 10 bps
	DefaultRateCooldownSec int64         // fallback if branch omits rate_cooldown_sec; default 604800
	DryRun                 bool          // default true (no live broadcast)
	Now                    func() time.Time
}

// Service runs liquidation + Auto-Rate Delegate cycles and serves /health + /metrics.
type Service struct {
	cfg    Config
	rpc    RPCClient
	oracle OracleClient
	tx     TxBroadcaster

	cycles    atomic.Uint64
	errs      atomic.Uint64
	lastOK    atomic.Int64
	lastBlock atomic.Int64

	mu           sync.Mutex
	backoffUntil map[string]time.Time
	liqBatches   map[string]uint64
	liqVaults    map[string]uint64
	rateUpdates  map[string]uint64
	porHealthy   map[string]bool
	lastError    string
}

// NewService creates a keeper service with sane defaults.
func NewService(cfg Config, rpc RPCClient, ora OracleClient, tx TxBroadcaster) *Service {
	if cfg.PollInterval <= 0 {
		cfg.PollInterval = defaultPollInterval
	}
	if cfg.FailBackoff <= 0 {
		cfg.FailBackoff = defaultFailBackoff
	}
	if cfg.MaxBatchSize <= 0 {
		cfg.MaxBatchSize = defaultMaxBatchSize
	}
	if cfg.MaxBatchSize > maxAllowedBatchSize {
		cfg.MaxBatchSize = maxAllowedBatchSize
	}
	if cfg.MaxRateUpdatesPerCycle <= 0 {
		cfg.MaxRateUpdatesPerCycle = defaultMaxRateUpdatesPerCycle
	}
	if cfg.TargetRedemptionBufBps == 0 {
		cfg.TargetRedemptionBufBps = defaultRedemptionBufBps
	}
	if cfg.RateStepBps == 0 {
		cfg.RateStepBps = defaultRateStepBps
	}
	if cfg.MinRateDeltaBps == 0 {
		cfg.MinRateDeltaBps = defaultMinRateDeltaBps
	}
	if cfg.DefaultRateCooldownSec <= 0 {
		cfg.DefaultRateCooldownSec = defaultRateCooldownSec
	}
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
	return &Service{
		cfg:          cfg,
		rpc:          rpc,
		oracle:       ora,
		tx:           tx,
		backoffUntil: make(map[string]time.Time),
		liqBatches:   make(map[string]uint64),
		liqVaults:    make(map[string]uint64),
		rateUpdates:  make(map[string]uint64),
		porHealthy:   make(map[string]bool),
	}
}

func (s *Service) inBackoff(key string, now time.Time) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	until, ok := s.backoffUntil[key]
	if !ok {
		return false
	}
	if !now.Before(until) {
		delete(s.backoffUntil, key)
		return false
	}
	return true
}

func (s *Service) recordFailure(key string, now time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.backoffUntil) >= maxBackoffEntries {
		for k, u := range s.backoffUntil {
			if !now.Before(u) {
				delete(s.backoffUntil, k)
			}
		}
	}
	s.backoffUntil[key] = now.Add(s.cfg.FailBackoff)
}

func (s *Service) clearFailure(key string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.backoffUntil, key)
}

func (s *Service) setLastError(err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err == nil {
		s.lastError = ""
		return
	}
	s.lastError = err.Error()
}

// Run executes polling cycles until ctx is canceled.
func (s *Service) Run(ctx context.Context) {
	if err := s.Step(ctx); err != nil {
		log.Printf("keeper: initial step error: %v", err)
	}
	ticker := time.NewTicker(s.cfg.PollInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if err := s.Step(ctx); err != nil {
				log.Printf("keeper: step error: %v", err)
			}
		}
	}
}

// StepResult summarizes actions taken in one keeper cycle.
type StepResult struct {
	BranchesScanned  int
	VaultsScanned    int
	LiqBatchesSent   int
	VaultsLiquidated int
	RatesUpdated     int
}

// Step runs a single liquidation + Auto-Rate Delegate cycle.
func (s *Service) Step(ctx context.Context) error {
	_, err := s.StepWithResult(ctx)
	return err
}

// StepWithResult runs one cycle and returns structured counters for callers/tests.
func (s *Service) StepWithResult(ctx context.Context) (StepResult, error) {
	var res StepResult
	s.cycles.Add(1)
	now := s.cfg.Now()
	nowUnix := now.Unix()

	if st, err := s.rpc.Status(ctx); err == nil {
		s.lastBlock.Store(st.BlockHeight)
		if !st.BlockTime.IsZero() && st.BlockTime.Unix() > nowUnix {
			nowUnix = st.BlockTime.Unix()
		}
	}

	// Optional PoR health poll (non-fatal if PoRRealm is unset).
	if s.cfg.PoRRealm != "" {
		if raw, err := s.rpc.QEval(ctx, s.cfg.PoRRealm+".ExportPoRJSON()"); err == nil {
			if unwrapped, err := gno.UnwrapGnoString(raw); err == nil {
				if porState, err := oracle.ParsePoRRealmJSON(unwrapped); err == nil {
					s.mu.Lock()
					for _, r := range porState.Reserves {
						ok, _ := porState.AssertBridgeHealthy(r.ReserveID)
						s.porHealthy[r.ReserveID] = ok
					}
					s.mu.Unlock()
				}
			}
		}
	}

	var brResp struct {
		Branches []store.BranchOverview `json:"branches"`
	}
	if err := s.rpc.QEvalJSON(ctx, s.cfg.EngineRealm+".ExportBranchesJSON()", &brResp); err != nil {
		s.errs.Add(1)
		s.setLastError(err)
		return res, fmt.Errorf("keeper: export branches: %w", err)
	}
	res.BranchesScanned = len(brResp.Branches)

	// Per-cycle oracle bundle cache (prevents spamming failed feeds within one cycle).
	type feedFetch struct {
		bundle oracle.PriceBundle
		err    error
	}
	priceCache := make(map[string]feedFetch)
	getPrice := func(feedID string) (oracle.PriceBundle, error) {
		if f, ok := priceCache[feedID]; ok {
			return f.bundle, f.err
		}
		b, err := s.oracle.FetchPrice(ctx, feedID)
		priceCache[feedID] = feedFetch{bundle: b, err: err}
		return b, err
	}

	var firstErr error
	for _, br := range brResp.Branches {
		if br.Shutdown {
			continue
		}
		vaults, err := s.fetchBranchVaults(ctx, br.BranchID)
		if err != nil {
			s.errs.Add(1)
			if firstErr == nil {
				firstErr = err
			}
			continue
		}
		res.VaultsScanned += len(vaults)
		if len(vaults) == 0 {
			continue
		}

		// Compute live debts (accruing any elapsed interest since LastInterestTime).
		liveDebts := make(map[uint64]uint64, len(vaults))
		for _, v := range vaults {
			liveDebts[v.ID] = LiveVaultDebt(v, nowUnix)
		}

		// 1) Liquidation scan (requires a valid signed price bundle — never send empty packedObs).
		if br.OracleFeedID != "" {
			bundle, err := getPrice(br.OracleFeedID)
			if err != nil {
				s.errs.Add(1)
				if firstErr == nil {
					firstErr = fmt.Errorf("keeper: oracle %s: %w", br.OracleFeedID, err)
				}
			} else {
				batches, liqCount := s.liquidateBranch(ctx, br, vaults, liveDebts, bundle, now)
				res.LiqBatchesSent += batches
				res.VaultsLiquidated += liqCount
			}
		}

		// 2) Auto-Rate Delegate loop.
		if strings.TrimSpace(s.cfg.KeeperAddress) != "" {
			updated := s.rebalanceDelegatedRates(ctx, br, vaults, liveDebts, nowUnix, now)
			res.RatesUpdated += updated
		}
	}

	if firstErr == nil {
		s.lastOK.Store(now.Unix())
		s.setLastError(nil)
	} else {
		s.setLastError(firstErr)
	}
	return res, firstErr
}

func (s *Service) fetchBranchVaults(ctx context.Context, branchID string) ([]store.VaultView, error) {
	all := make([]store.VaultView, 0)
	for page := 0; page < defaultMaxVaultPages; page++ {
		offset := page * defaultVaultPageSize
		var resp struct {
			Vaults []store.VaultView `json:"vaults"`
		}
		expr := fmt.Sprintf(`%s.ExportVaultsJSON(%q, %d, %d)`, s.cfg.EngineRealm, branchID, offset, defaultVaultPageSize)
		if err := s.rpc.QEvalJSON(ctx, expr, &resp); err != nil {
			return nil, fmt.Errorf("keeper: export vaults %s page %d: %w", branchID, page, err)
		}
		all = append(all, resp.Vaults...)
		if len(resp.Vaults) < defaultVaultPageSize {
			break
		}
	}
	return all, nil
}

// LiveVaultDebt returns max(v.TotalDebtAusd, v.PrincipalDebt + v.LiqGasReserveAusd + AccruedInterest)
// using exact 128/192-bit ceiling integer math from pkg/mathfuzz, matching
// cdp_engine's ICR debt basis (principal + pending redist + accrued interest + LiqGasReserveAusd).
func LiveVaultDebt(v store.VaultView, nowUnix int64) uint64 {
	principalWithGas, ok := mathfuzz.AddU64(v.PrincipalDebt, v.LiqGasReserveAusd)
	if !ok {
		return mathfuzz.MaxUint64
	}
	base := mathfuzz.MaxU64(v.TotalDebtAusd, principalWithGas)
	if v.LastInterestTime <= 0 || nowUnix <= v.LastInterestTime {
		return base
	}
	principal := v.PrincipalDebt
	if principal == 0 {
		return base
	}
	accrued, ok := mathfuzz.AccruedInterest(principal, v.AnnualRateBps, nowUnix-v.LastInterestTime)
	if !ok {
		return mathfuzz.MaxUint64
	}
	withAccrual, ok := mathfuzz.TotalDebtAusd(principal, v.LiqGasReserveAusd, accrued)
	if !ok {
		return mathfuzz.MaxUint64
	}
	return mathfuzz.MaxU64(withAccrual, base)
}

type liqCandidate struct {
	id     uint64
	icrBps uint64
}

func (s *Service) liquidateBranch(
	ctx context.Context,
	br store.BranchOverview,
	vaults []store.VaultView,
	liveDebts map[uint64]uint64,
	bundle oracle.PriceBundle,
	now time.Time,
) (batchesSent int, vaultsLiquidated int) {
	cands := make([]liqCandidate, 0)
	for _, v := range vaults {
		debt := liveDebts[v.ID]
		if debt == 0 {
			continue
		}
		if s.inBackoff(fmt.Sprintf("liq:%s:%d", br.BranchID, v.ID), now) {
			continue
		}
		icr, ok := mathfuzz.VaultICRBps(v.Collateral, bundle.MedianPrice, br.CollateralDecimals, debt)
		if !ok {
			continue
		}
		if icr < br.MCRBps {
			cands = append(cands, liqCandidate{id: v.ID, icrBps: icr})
		}
	}
	if len(cands) == 0 {
		return 0, 0
	}
	sort.Slice(cands, func(i, j int) bool {
		if cands[i].icrBps != cands[j].icrBps {
			return cands[i].icrBps < cands[j].icrBps
		}
		return cands[i].id < cands[j].id
	})

	for start := 0; start < len(cands); start += s.cfg.MaxBatchSize {
		if start > 0 && s.oracle != nil && br.OracleFeedID != "" {
			if s.cfg.Now().Unix()-bundle.MedianTimestamp > oracleRefreshAgeSec {
				if refreshed, rErr := s.oracle.FetchPrice(ctx, br.OracleFeedID); rErr == nil && refreshed.PackedObservations != "" {
					bundle = refreshed
				}
			}
		}
		end := start + s.cfg.MaxBatchSize
		if end > len(cands) {
			end = len(cands)
		}
		chunk := cands[start:end]
		ids := make([]string, len(chunk))
		for i, c := range chunk {
			ids[i] = strconv.FormatUint(c.id, 10)
		}
		csv := strings.Join(ids, ",")
		out, err := s.tx.Call(
			ctx,
			s.cfg.EngineRealm,
			"LiquidateBatch",
			[]string{br.BranchID, csv, bundle.PackedObservations},
			"",
		)
		if err != nil {
			s.errs.Add(1)
			for _, c := range chunk {
				s.recordFailure(fmt.Sprintf("liq:%s:%d", br.BranchID, c.id), now)
			}
			log.Printf("keeper: LiquidateBatch(%s, [%s]) failed: %v", br.BranchID, csv, err)
			continue
		}
		for _, c := range chunk {
			s.clearFailure(fmt.Sprintf("liq:%s:%d", br.BranchID, c.id))
		}
		batchesSent++
		vaultsLiquidated += len(chunk)
		s.mu.Lock()
		s.liqBatches[br.BranchID]++
		s.liqVaults[br.BranchID] += uint64(len(chunk))
		s.mu.Unlock()
		log.Printf("keeper: LiquidateBatch(%s, count=%d) ok: %s", br.BranchID, len(chunk), out)
	}
	return batchesSent, vaultsLiquidated
}

// ComputeSafeDelegateRate computes a target annual rate (bps) that places a
// delegated vault safely above the lowest targetBufferBps fraction of other
// vaults' debt in the sorted redemption queue, plus stepBps safety cushion.
// Pure integer math (zero floats).
func ComputeSafeDelegateRate(
	vaults []store.VaultView,
	liveDebts map[uint64]uint64,
	excludeVaultID uint64,
	targetBufferBps uint64,
	stepBps uint64,
) uint64 {
	type item struct {
		rate uint64
		debt uint64
		id   uint64
	}
	others := make([]item, 0, len(vaults))
	var totalOther uint64
	for _, v := range vaults {
		if v.ID == excludeVaultID {
			continue
		}
		d := liveDebts[v.ID]
		if d == 0 {
			d = v.TotalDebtAusd
		}
		if d == 0 {
			continue
		}
		others = append(others, item{rate: v.AnnualRateBps, debt: d, id: v.ID})
		sum, ok := mathfuzz.AddU64(totalOther, d)
		if !ok {
			totalOther = mathfuzz.MaxUint64
		} else {
			totalOther = sum
		}
	}
	if totalOther == 0 {
		return 0
	}
	sort.Slice(others, func(i, j int) bool {
		if others[i].rate != others[j].rate {
			return others[i].rate < others[j].rate
		}
		return others[i].id < others[j].id
	})
	threshold, ok := mathfuzz.MulDiv64Ceil(totalOther, targetBufferBps, mathfuzz.BpsScale)
	if !ok {
		threshold = totalOther
	}
	var cum uint64
	var cutoffRate uint64
	for _, it := range others {
		sum, ok := mathfuzz.AddU64(cum, it.debt)
		if !ok {
			cum = mathfuzz.MaxUint64
		} else {
			cum = sum
		}
		cutoffRate = it.rate
		if cum >= threshold {
			break
		}
	}
	target, ok := mathfuzz.AddU64(cutoffRate, stepBps)
	if !ok {
		return mathfuzz.MaxUint64
	}
	return target
}

func absDiffU64(a, b uint64) uint64 {
	if a >= b {
		return a - b
	}
	return b - a
}

func (s *Service) rebalanceDelegatedRates(
	ctx context.Context,
	br store.BranchOverview,
	vaults []store.VaultView,
	liveDebts map[uint64]uint64,
	nowUnix int64,
	now time.Time,
) int {
	cooldown := br.RateCooldownSec
	if cooldown <= 0 {
		cooldown = s.cfg.DefaultRateCooldownSec
	}
	updated := 0
	for i := range vaults {
		if updated >= s.cfg.MaxRateUpdatesPerCycle {
			break
		}
		v := vaults[i]
		if !v.Delegate.Enabled || !strings.EqualFold(strings.TrimSpace(v.Delegate.Delegate), strings.TrimSpace(s.cfg.KeeperAddress)) {
			continue
		}
		if s.cfg.MinDelegatedDebtAusd > 0 && liveDebts[v.ID] < s.cfg.MinDelegatedDebtAusd {
			continue
		}
		// Respect 7-day upfront rate-change cooldown so we never impose extra fees.
		if v.LastRateChangeTime > 0 && nowUnix-v.LastRateChangeTime < cooldown {
			continue
		}
		effMin := mathfuzz.MaxU64(br.MinRateBps, v.Delegate.MinRateBps)
		effMax := v.Delegate.MaxRateBps
		if br.MaxRateBps > 0 && (effMax == 0 || br.MaxRateBps < effMax) {
			effMax = br.MaxRateBps
		}
		if effMax == 0 || effMin > effMax {
			continue
		}
		rawTarget := ComputeSafeDelegateRate(vaults, liveDebts, v.ID, s.cfg.TargetRedemptionBufBps, s.cfg.RateStepBps)
		target := rawTarget
		if target < effMin {
			target = effMin
		}
		if target > effMax {
			target = effMax
		}
		if absDiffU64(target, v.AnnualRateBps) < s.cfg.MinRateDeltaBps {
			continue
		}
		key := fmt.Sprintf("rate:%d", v.ID)
		if s.inBackoff(key, now) {
			continue
		}
		out, err := s.tx.Call(
			ctx,
			s.cfg.EngineRealm,
			"UpdateDelegatedRate",
			[]string{strconv.FormatUint(v.ID, 10), strconv.FormatUint(target, 10)},
			"",
		)
		if err != nil {
			s.errs.Add(1)
			s.recordFailure(key, now)
			log.Printf("keeper: UpdateDelegatedRate(vault=%d, bps=%d) failed: %v", v.ID, target, err)
			continue
		}
		s.clearFailure(key)
		// ECON-10: Reflect submitted rate in-memory so later delegated vaults see the updated queue without herding.
		vaults[i].AnnualRateBps = target
		updated++
		s.mu.Lock()
		s.rateUpdates[br.BranchID]++
		s.mu.Unlock()
		log.Printf("keeper: UpdateDelegatedRate(vault=%d, %d->%d bps) ok: %s", v.ID, v.AnnualRateBps, target, out)
	}
	return updated
}

// Handler serves /health and Prometheus /metrics (GET/HEAD only).
func (s *Service) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", s.handleHealth)
	mux.HandleFunc("/metrics", s.handleMetrics)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		mux.ServeHTTP(w, r)
	})
}

func (s *Service) handleHealth(w http.ResponseWriter, _ *http.Request) {
	s.mu.Lock()
	lastErr := s.lastError
	s.mu.Unlock()
	lastOK := s.lastOK.Load()
	status := "ok"
	code := http.StatusOK
	if lastOK == 0 && lastErr != "" {
		status = "degraded"
		code = http.StatusServiceUnavailable
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(map[string]any{
		"status":       status,
		"dry_run":      s.cfg.DryRun,
		"cycles":       s.cycles.Load(),
		"errors":       s.errs.Load(),
		"last_ok_unix": lastOK,
		"last_block":   s.lastBlock.Load(),
		"last_error":   lastErr,
	})
}

func (s *Service) handleMetrics(w http.ResponseWriter, _ *http.Request) {
	s.mu.Lock()
	liqBatches := copyU64Map(s.liqBatches)
	liqVaults := copyU64Map(s.liqVaults)
	rateUpdates := copyU64Map(s.rateUpdates)
	porHealthy := make(map[string]bool, len(s.porHealthy))
	for k, v := range s.porHealthy {
		porHealthy[k] = v
	}
	s.mu.Unlock()

	var b strings.Builder
	b.WriteString("# TYPE ausd_keeper_cycles_total counter\n")
	fmt.Fprintf(&b, "ausd_keeper_cycles_total %d\n", s.cycles.Load())
	b.WriteString("# TYPE ausd_keeper_errors_total counter\n")
	fmt.Fprintf(&b, "ausd_keeper_errors_total %d\n", s.errs.Load())
	b.WriteString("# TYPE ausd_keeper_last_ok_timestamp gauge\n")
	fmt.Fprintf(&b, "ausd_keeper_last_ok_timestamp %d\n", s.lastOK.Load())
	b.WriteString("# TYPE ausd_keeper_last_block gauge\n")
	fmt.Fprintf(&b, "ausd_keeper_last_block %d\n", s.lastBlock.Load())
	dry := 0
	if s.cfg.DryRun {
		dry = 1
	}
	b.WriteString("# TYPE ausd_keeper_dry_run gauge\n")
	fmt.Fprintf(&b, "ausd_keeper_dry_run %d\n", dry)

	b.WriteString("# TYPE ausd_keeper_liquidations_submitted_total counter\n")
	for _, k := range sortedKeys(liqBatches) {
		fmt.Fprintf(&b, "ausd_keeper_liquidations_submitted_total{branch=%q} %d\n", k, liqBatches[k])
	}
	b.WriteString("# TYPE ausd_keeper_liquidations_vaults_total counter\n")
	for _, k := range sortedKeys(liqVaults) {
		fmt.Fprintf(&b, "ausd_keeper_liquidations_vaults_total{branch=%q} %d\n", k, liqVaults[k])
	}
	b.WriteString("# TYPE ausd_keeper_rate_updates_total counter\n")
	for _, k := range sortedKeys(rateUpdates) {
		fmt.Fprintf(&b, "ausd_keeper_rate_updates_total{branch=%q} %d\n", k, rateUpdates[k])
	}
	b.WriteString("# TYPE ausd_keeper_por_healthy gauge\n")
	porKeys := make([]string, 0, len(porHealthy))
	for k := range porHealthy {
		porKeys = append(porKeys, k)
	}
	sort.Strings(porKeys)
	for _, k := range porKeys {
		v := 0
		if porHealthy[k] {
			v = 1
		}
		fmt.Fprintf(&b, "ausd_keeper_por_healthy{reserve=%q} %d\n", k, v)
	}

	w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
	_, _ = w.Write([]byte(b.String()))
}

func copyU64Map(m map[string]uint64) map[string]uint64 {
	cp := make(map[string]uint64, len(m))
	for k, v := range m {
		cp[k] = v
	}
	return cp
}

func sortedKeys(m map[string]uint64) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

// ValidateConfig checks required realm configuration before starting the keeper.
func ValidateConfig(cfg Config) error {
	if strings.TrimSpace(cfg.EngineRealm) == "" {
		return errors.New("keeper: EngineRealm required")
	}
	return nil
}
