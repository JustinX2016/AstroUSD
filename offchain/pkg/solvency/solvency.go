// Package solvency periodically fetches fresh M-of-N signed AstroOracle bundles
// and por_v2 status, executes cdp_engine.ExportSolvencyStatelessJSON and
// CheckInvariants() across core realms, computes per-branch TCR/SCR headroom
// and ASTRO_POR_V1 canonical digests, and serves /health, /solvency & /metrics.
package solvency

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"math"
	"math/bits"
	"net/http"
	"sort"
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
	defaultPollInterval      = 15 * time.Second
	defaultMinSCRHeadroomBps = uint64(2000) // alert when branch TCR < SCR + 20%
	porDomainV1              = "ASTRO_POR_V1"
)

// RPCClient is the read-only Gno RPC subset required by the solvency monitor.
type RPCClient interface {
	Status(ctx context.Context) (gno.StatusInfo, error)
	QEval(ctx context.Context, expr string) (string, error)
	QEvalJSON(ctx context.Context, expr string, dst any) error
}

// OracleClient is the AstroOracle Pull subset required by the solvency monitor.
type OracleClient interface {
	FetchPrice(ctx context.Context, feedID string) (oracle.PriceBundle, error)
}

// Config configures the aUSD solvency monitor.
type Config struct {
	ChainID            string
	ReserveID          string // canonical ASTRO_POR_V1 reserve ID, e.g. "AUSD-PROTOCOL"
	EngineRealm        string
	StabilityPoolRealm string
	PSMRealm           string
	PoRRealm           string
	ExtraFeeds         []string      // optional extra feeds to include (e.g. "USDC/USD")
	PollInterval       time.Duration // default 15s
	MinSCRHeadroomBps  uint64        // low-TCR alert buffer above SCR; default 2000 bps (20%)
	Now                func() time.Time
}

// Service runs periodic solvency checks and serves /health, /solvency, /metrics.
type Service struct {
	cfg    Config
	rpc    RPCClient
	oracle OracleClient
	store  store.Store // optional

	checks atomic.Uint64
	errs   atomic.Uint64
	lastOK atomic.Int64

	mu        sync.RWMutex
	latest    *store.SolvencySnapshot
	lastError string
}

// NewService creates a solvency monitoring service (st may be nil).
func NewService(cfg Config, rpc RPCClient, ora OracleClient, st store.Store) *Service {
	if cfg.PollInterval <= 0 {
		cfg.PollInterval = defaultPollInterval
	}
	if cfg.MinSCRHeadroomBps == 0 {
		cfg.MinSCRHeadroomBps = defaultMinSCRHeadroomBps
	}
	if strings.TrimSpace(cfg.ReserveID) == "" {
		cfg.ReserveID = "AUSD-PROTOCOL"
	}
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
	return &Service{
		cfg:    cfg,
		rpc:    rpc,
		oracle: ora,
		store:  st,
	}
}

// EncodePoRPayload builds the canonical ASTRO_POR_V1 binary payload matching
// r/astrooracle/por_v2.EncodePoRPayload (with uint16 length & ts >= 0 bounds).
func EncodePoRPayload(chainID, porRealm, reserveID string, reserves, liabilities, nav uint64, ts int64) ([]byte, error) {
	if ts < 0 {
		return nil, fmt.Errorf("solvency: invalid negative timestamp: %d", ts)
	}
	var buf []byte
	buf = append(buf, porDomainV1...)
	var lenBuf [2]byte
	for _, s := range []string{chainID, porRealm, reserveID} {
		if len(s) > math.MaxUint16 {
			return nil, fmt.Errorf("solvency: field length %d exceeds uint16 max", len(s))
		}
		binary.BigEndian.PutUint16(lenBuf[:], uint16(len(s)))
		buf = append(buf, lenBuf[:]...)
		buf = append(buf, s...)
	}
	var u64 [8]byte
	for _, v := range []uint64{reserves, liabilities, nav, uint64(ts)} {
		binary.BigEndian.PutUint64(u64[:], v)
		buf = append(buf, u64[:]...)
	}
	return buf, nil
}

// SumUint64Checked adds vals with overflow detection.
func SumUint64Checked(vals ...uint64) (uint64, bool) {
	var total uint64
	for _, v := range vals {
		sum, carry := bits.Add64(total, v, 0)
		if carry != 0 {
			return 0, false
		}
		total = sum
	}
	return total, true
}

// ParseGnoError interprets Gno vm/qeval output for a function returning `error`.
// Gno 0.9 (live onyx-1) formats a nil error as "(undefined)" without a trailing space.
// Returns (true, "") when the error is nil, or (false, msg) otherwise.
func ParseGnoError(raw string) (bool, string) {
	t := strings.TrimSpace(raw)
	if t == "" || t == "nil" || t == "(nil error)" || t == "(<nil> error)" ||
		t == "(undefined)" || t == "undefined" ||
		strings.HasPrefix(t, "(nil ") || strings.HasPrefix(t, "(<nil> ") ||
		strings.HasPrefix(t, "(undefined ") {
		return true, ""
	}
	return false, t
}

// Run executes periodic solvency checks until ctx is canceled.
func (s *Service) Run(ctx context.Context) {
	if _, err := s.Check(ctx); err != nil {
		log.Printf("solvency: initial check error: %v", err)
	}
	ticker := time.NewTicker(s.cfg.PollInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if _, err := s.Check(ctx); err != nil {
				log.Printf("solvency: check error: %v", err)
			}
		}
	}
}

// Latest returns a defensive copy of the most recent solvency snapshot, or nil.
func (s *Service) Latest() *store.SolvencySnapshot {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.latest == nil {
		return nil
	}
	cp := *s.latest
	cp.Branches = append([]store.BranchSolvency{}, s.latest.Branches...)
	cp.PoRHealth = append([]store.PoRHealthView{}, s.latest.PoRHealth...)
	cp.LowTCRBranches = append([]string{}, s.latest.LowTCRBranches...)
	cp.UnhealthyBridges = append([]string{}, s.latest.UnhealthyBridges...)
	cp.InvariantBreachRealms = append([]string{}, s.latest.InvariantBreachRealms...)
	return &cp
}

type rawStatelessSolvency struct {
	ChainID               string                 `json:"chain_id"`
	BlockHeight           int64                  `json:"block_height"`
	BlockTime             int64                  `json:"block_time"`
	Timestamp             int64                  `json:"timestamp"`
	AusdTotalSupply       uint64                 `json:"ausd_total_supply"`
	TotalCDPDebtAusd      uint64                 `json:"total_cdp_debt_ausd"`
	TotalPSMMintedAusd    uint64                 `json:"total_psm_minted_ausd"`
	TotalSPDepositsAusd   uint64                 `json:"total_sp_deposits_ausd"`
	TotalSPUnclaimedYield uint64                 `json:"total_sp_unclaimed_yield_ausd"`
	ProtocolReserveAusd   uint64                 `json:"protocol_reserve_ausd"`
	BadDebtAusd           uint64                 `json:"bad_debt_ausd"`
	TotalCollateralUsd8   uint64                 `json:"total_collateral_usd8"`
	GlobalCRBps           uint64                 `json:"global_cr_bps"`
	Branches              []store.BranchSolvency `json:"branches"`
}

// Check executes one complete solvency + PoR + CheckInvariants audit cycle.
func (s *Service) Check(ctx context.Context) (store.SolvencySnapshot, error) {
	s.checks.Add(1)
	now := s.cfg.Now()

	chainID := s.cfg.ChainID
	var blockHeight int64
	var blockTime int64 = now.Unix()
	if st, err := s.rpc.Status(ctx); err == nil {
		if st.ChainID != "" {
			chainID = st.ChainID
		}
		blockHeight = st.BlockHeight
		if !st.BlockTime.IsZero() {
			blockTime = st.BlockTime.Unix()
		}
	}

	// 1) Discover branch feeds + collect fresh signed AstroOracle proofs.
	var brResp struct {
		Branches []store.BranchOverview `json:"branches"`
	}
	branchMeta := map[string]store.BranchOverview{}
	var feedOrder []string
	seenFeed := map[string]bool{}
	addFeed := func(id string) {
		id = strings.TrimSpace(id)
		if id == "" || seenFeed[id] {
			return
		}
		seenFeed[id] = true
		feedOrder = append(feedOrder, id)
	}

	if err := s.rpc.QEvalJSON(ctx, s.cfg.EngineRealm+".ExportBranchesJSON()", &brResp); err != nil {
		s.errs.Add(1)
		s.setLastError(err)
		return store.SolvencySnapshot{}, fmt.Errorf("solvency: export branches: %w", err)
	}
	for _, br := range brResp.Branches {
		branchMeta[br.BranchID] = br
		addFeed(br.OracleFeedID)
	}
	for _, extra := range s.cfg.ExtraFeeds {
		addFeed(extra)
	}

	lines := make([]string, 0, len(feedOrder))
	fetchedPrices := make(map[string]uint64, len(feedOrder))
	if s.oracle != nil {
		for _, feedID := range feedOrder {
			b, err := s.oracle.FetchPrice(ctx, feedID)
			if err != nil {
				log.Printf("solvency: warning: fetch oracle %s failed: %v", feedID, err)
				continue
			}
			lines = append(lines, feedID+"|"+b.PackedObservations)
			fetchedPrices[feedID] = b.MedianPrice
		}
	}

	// 2) Query ExportSolvencyStatelessJSON with fresh signed oracle batch.
	var rawSolv rawStatelessSolvency
	expr := fmt.Sprintf(`%s.ExportSolvencyStatelessJSON(%q)`, s.cfg.EngineRealm, strings.Join(lines, "\n"))
	if err := s.rpc.QEvalJSON(ctx, expr, &rawSolv); err != nil {
		s.errs.Add(1)
		s.setLastError(err)
		return store.SolvencySnapshot{}, fmt.Errorf("solvency: stateless export: %w", err)
	}

	// L-03: Query psm.ExportPSMJSON() so minted PSM aUSD & custody assets are included in NAV / ASTRO_POR_V1.
	totalPSMMinted := rawSolv.TotalPSMMintedAusd
	var psmCollUsd8 uint64
	if strings.TrimSpace(s.cfg.PSMRealm) != "" {
		var psmState store.PSMState
		if err := s.rpc.QEvalJSON(ctx, s.cfg.PSMRealm+".ExportPSMJSON()", &psmState); err == nil {
			totalPSMMinted = psmState.TotalMintedAusd
			for _, asset := range psmState.Assets {
				if asset.CustodyBalance == 0 {
					continue
				}
				priceUsd8, okP := fetchedPrices[asset.OracleFeedID]
				if !okP || priceUsd8 == 0 {
					if s.oracle != nil && asset.OracleFeedID != "" {
						if b, err := s.oracle.FetchPrice(ctx, asset.OracleFeedID); err == nil && b.MedianPrice > 0 {
							priceUsd8 = b.MedianPrice
							fetchedPrices[asset.OracleFeedID] = priceUsd8
						}
					}
					if priceUsd8 == 0 {
						priceUsd8 = mathfuzz.PriceScale // $1.00 fallback when oracle omitted
					}
				}
				if val, okV := mathfuzz.CollValueUsd8(asset.CustodyBalance, priceUsd8, asset.TokenDecimals); okV {
					if sum, okS := SumUint64Checked(psmCollUsd8, val); okS {
						psmCollUsd8 = sum
					}
				}
			}
		}
	}
	if rawSolv.ChainID != "" {
		chainID = rawSolv.ChainID
	}
	if rawSolv.BlockHeight > 0 {
		blockHeight = rawSolv.BlockHeight
	}
	if rawSolv.BlockTime > 0 {
		blockTime = rawSolv.BlockTime
	}
	ts := rawSolv.Timestamp
	if ts <= 0 {
		ts = blockTime
	}

	// 3) Reconcile per-branch TCR/SCR headroom and low-TCR alert flags.
	branches := make([]store.BranchSolvency, 0, len(rawSolv.Branches))
	lowTCR := make([]string, 0)
	for _, b := range rawSolv.Branches {
		if meta, ok := branchMeta[b.BranchID]; ok {
			if b.MCRBps == 0 {
				b.MCRBps = meta.MCRBps
			}
			if b.CCRBps == 0 {
				b.CCRBps = meta.CCRBps
			}
			if b.SCRBps == 0 {
				b.SCRBps = meta.SCRBps
			}
		}
		if b.TCRBps == 0 && b.TotalDebtAusd > 0 && b.CollateralValueUsd8 > 0 {
			b.TCRBps = mathfuzz.TCRBps(b.CollateralValueUsd8, b.TotalDebtAusd)
		}
		b.SCRHeadroomBps = computeHeadroomBps(b.TCRBps, b.SCRBps)
		if !b.Shutdown && b.TotalDebtAusd > 0 && b.SCRBps > 0 {
			warnFloor, ok := mathfuzz.AddU64(b.SCRBps, s.cfg.MinSCRHeadroomBps)
			if !ok {
				warnFloor = mathfuzz.MaxUint64
			}
			if b.TCRBps < warnFloor {
				lowTCR = append(lowTCR, b.BranchID)
			}
		}
		branches = append(branches, b)
	}
	sort.Slice(branches, func(i, j int) bool { return branches[i].BranchID < branches[j].BranchID })
	sort.Strings(lowTCR)

	// 4) Run CheckInvariants() on cdp_engine, stability_pool, and psm.
	inv, breaches := s.checkAllInvariants(ctx)

	// 5) Query por_v2.ExportPoRJSON() and evaluate AssertBridgeHealthy for every reserve.
	porHealth, unhealthyBridges, err := s.checkPoRBridges(ctx, blockTime)
	if err != nil {
		s.errs.Add(1)
		s.setLastError(err)
		return store.SolvencySnapshot{}, err
	}

	// 6) Compute canonical ASTRO_POR_V1 digest (totalCollateralUsd8 incl. PSM custody vs supply in Usd8).
	totalCollUsd8 := rawSolv.TotalCollateralUsd8
	if sum, okS := SumUint64Checked(totalCollUsd8, psmCollUsd8); okS {
		totalCollUsd8 = sum
	}
	globalCR := rawSolv.GlobalCRBps
	if totalPSMMinted > 0 || psmCollUsd8 > 0 {
		totalBackedDebt, okD := SumUint64Checked(rawSolv.TotalCDPDebtAusd, totalPSMMinted)
		if okD && totalBackedDebt > 0 {
			globalCR = mathfuzz.TCRBps(totalCollUsd8, totalBackedDebt)
		}
	} else if globalCR == 0 && rawSolv.TotalCDPDebtAusd > 0 && totalCollUsd8 > 0 {
		globalCR = mathfuzz.TCRBps(totalCollUsd8, rawSolv.TotalCDPDebtAusd)
	}
	supplyUsd8, ok := mathfuzz.Ausd6ToUsd8(rawSolv.AusdTotalSupply)
	if !ok {
		supplyUsd8 = mathfuzz.MaxUint64
	}
	var navUsd8 uint64
	if totalCollUsd8 > supplyUsd8 {
		navUsd8 = totalCollUsd8 - supplyUsd8
	}
	var digestHex string
	if payload, err := EncodePoRPayload(chainID, s.cfg.PoRRealm, s.cfg.ReserveID, totalCollUsd8, supplyUsd8, navUsd8, ts); err == nil {
		sum := sha256.Sum256(payload)
		digestHex = hex.EncodeToString(sum[:])
	}

	snap := store.SolvencySnapshot{
		ChainID:               chainID,
		BlockHeight:           blockHeight,
		BlockTime:             blockTime,
		Timestamp:             ts,
		AusdTotalSupply:       rawSolv.AusdTotalSupply,
		TotalCDPDebtAusd:      rawSolv.TotalCDPDebtAusd,
		TotalPSMMintedAusd:    totalPSMMinted,
		TotalSPDepositsAusd:   rawSolv.TotalSPDepositsAusd,
		TotalSPUnclaimedYield: rawSolv.TotalSPUnclaimedYield,
		ProtocolReserveAusd:   rawSolv.ProtocolReserveAusd,
		BadDebtAusd:           rawSolv.BadDebtAusd,
		TotalCollateralUsd8:   totalCollUsd8,
		GlobalCRBps:           globalCR,
		Branches:              branches,
		PoRHealth:             porHealth,
		Invariants:            inv,
		AstroPoRV1Digest:      digestHex,
		LowTCRBranches:        lowTCR,
		UnhealthyBridges:      unhealthyBridges,
		InvariantBreachRealms: breaches,
		Healthy:               inv.AllOK && rawSolv.BadDebtAusd == 0 && len(unhealthyBridges) == 0 && len(lowTCR) == 0,
	}

	s.mu.Lock()
	cp := snap
	s.latest = &cp
	s.lastError = ""
	s.mu.Unlock()
	s.lastOK.Store(now.Unix())

	if s.store != nil {
		_ = s.store.SetSolvency(snap)
	}
	return snap, nil
}

func computeHeadroomBps(tcrBps, scrBps uint64) int64 {
	if tcrBps >= scrBps {
		diff := tcrBps - scrBps
		if diff > math.MaxInt64 {
			return math.MaxInt64
		}
		return int64(diff)
	}
	diff := scrBps - tcrBps
	if diff > math.MaxInt64 {
		return math.MinInt64
	}
	return -int64(diff)
}

func (s *Service) checkRealmInvariant(ctx context.Context, realm string) (bool, string) {
	if strings.TrimSpace(realm) == "" {
		return true, ""
	}
	raw, err := s.rpc.QEval(ctx, realm+".CheckInvariants()")
	if err != nil {
		return false, err.Error()
	}
	return ParseGnoError(raw)
}

func (s *Service) checkAllInvariants(ctx context.Context) (store.InvariantStatus, []string) {
	cdpOK, cdpErr := s.checkRealmInvariant(ctx, s.cfg.EngineRealm)
	spOK, spErr := s.checkRealmInvariant(ctx, s.cfg.StabilityPoolRealm)
	psmOK, psmErr := s.checkRealmInvariant(ctx, s.cfg.PSMRealm)

	var breaches []string
	if !cdpOK {
		breaches = append(breaches, "cdp_engine")
	}
	if !spOK {
		breaches = append(breaches, "stability_pool")
	}
	if !psmOK {
		breaches = append(breaches, "psm")
	}
	return store.InvariantStatus{
		CDPEngineOK:        cdpOK,
		CDPEngineError:     cdpErr,
		StabilityPoolOK:    spOK,
		StabilityPoolError: spErr,
		PSMOK:              psmOK,
		PSMError:           psmErr,
		AllOK:              cdpOK && spOK && psmOK,
	}, breaches
}

func (s *Service) checkPoRBridges(ctx context.Context, fallbackClock int64) ([]store.PoRHealthView, []string, error) {
	if strings.TrimSpace(s.cfg.PoRRealm) == "" {
		return []store.PoRHealthView{}, nil, nil
	}
	raw, err := s.rpc.QEval(ctx, s.cfg.PoRRealm+".ExportPoRJSON()")
	if err != nil {
		return nil, nil, fmt.Errorf("solvency: query por_v2: %w", err)
	}
	unwrapped, err := gno.UnwrapGnoString(raw)
	if err != nil {
		return nil, nil, fmt.Errorf("solvency: unwrap por_v2: %w", err)
	}
	porState, err := oracle.ParsePoRRealmJSON(unwrapped)
	if err != nil {
		return nil, nil, fmt.Errorf("solvency: parse por_v2: %w", err)
	}
	clock := porState.BlockTime
	if clock <= 0 {
		clock = fallbackClock
	}
	views := make([]store.PoRHealthView, 0, len(porState.Reserves))
	var unhealthy []string
	for _, r := range porState.Reserves {
		ok, reason := porState.AssertBridgeHealthy(r.ReserveID)
		age := int64(0)
		if r.HasAttestation && clock > r.Timestamp {
			age = clock - r.Timestamp
		}
		views = append(views, store.PoRHealthView{
			ReserveID:         r.ReserveID,
			AssetSymbol:       r.AssetSymbol,
			AssetType:         r.AssetType,
			Healthy:           ok,
			Reason:            reason,
			BackingRatioBps:   r.BackingRatioBps,
			MinBackingBps:     r.MinBackingBps,
			ReservesScaled:    r.ReservesScaled,
			LiabilitiesScaled: r.LiabilitiesScaled,
			ManualPaused:      r.ManualPaused,
			AutoPaused:        r.AutoPaused,
			HasAttestation:    r.HasAttestation,
			Timestamp:         r.Timestamp,
			AgeSec:            age,
			RoundID:           r.RoundID,
			SignerCount:       r.SignerCount,
		})
		if !ok {
			unhealthy = append(unhealthy, r.ReserveID)
		}
	}
	sort.Slice(views, func(i, j int) bool { return views[i].ReserveID < views[j].ReserveID })
	sort.Strings(unhealthy)
	return views, unhealthy, nil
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

// Handler serves /health, /solvency, and Prometheus /metrics (GET/HEAD only).
func (s *Service) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", s.handleHealth)
	mux.HandleFunc("/solvency", s.handleSolvency)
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
	snap := s.Latest()
	s.mu.RLock()
	lastErr := s.lastError
	s.mu.RUnlock()

	code := http.StatusOK
	status := "ok"
	if snap == nil || !snap.Healthy {
		code = http.StatusServiceUnavailable
		status = "alert"
	}
	resp := map[string]any{
		"status":       status,
		"last_ok_unix": s.lastOK.Load(),
		"checks":       s.checks.Load(),
		"errors":       s.errs.Load(),
		"last_error":   lastErr,
	}
	if snap != nil {
		resp["healthy"] = snap.Healthy
		resp["bad_debt_ausd"] = snap.BadDebtAusd
		resp["invariants_all_ok"] = snap.Invariants.AllOK
		resp["low_tcr_branches"] = snap.LowTCRBranches
		resp["unhealthy_bridges"] = snap.UnhealthyBridges
		resp["invariant_breach_realms"] = snap.InvariantBreachRealms
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(resp)
}

func (s *Service) handleSolvency(w http.ResponseWriter, _ *http.Request) {
	snap := s.Latest()
	w.Header().Set("Content-Type", "application/json")
	if snap == nil {
		w.WriteHeader(http.StatusServiceUnavailable)
		_ = json.NewEncoder(w).Encode(map[string]any{"available": false})
		return
	}
	_ = json.NewEncoder(w).Encode(snap)
}

func boolGauge(v bool) int {
	if v {
		return 1
	}
	return 0
}

func (s *Service) handleMetrics(w http.ResponseWriter, _ *http.Request) {
	snap := s.Latest()
	var b strings.Builder
	b.WriteString("# TYPE ausd_solvency_checks_total counter\n")
	fmt.Fprintf(&b, "ausd_solvency_checks_total %d\n", s.checks.Load())
	b.WriteString("# TYPE ausd_solvency_errors_total counter\n")
	fmt.Fprintf(&b, "ausd_solvency_errors_total %d\n", s.errs.Load())
	b.WriteString("# TYPE ausd_solvency_last_ok_timestamp gauge\n")
	fmt.Fprintf(&b, "ausd_solvency_last_ok_timestamp %d\n", s.lastOK.Load())

	if snap != nil {
		b.WriteString("# TYPE ausd_solvency_invariants_ok gauge\n")
		fmt.Fprintf(&b, "ausd_solvency_invariants_ok{realm=\"cdp_engine\"} %d\n", boolGauge(snap.Invariants.CDPEngineOK))
		fmt.Fprintf(&b, "ausd_solvency_invariants_ok{realm=\"stability_pool\"} %d\n", boolGauge(snap.Invariants.StabilityPoolOK))
		fmt.Fprintf(&b, "ausd_solvency_invariants_ok{realm=\"psm\"} %d\n", boolGauge(snap.Invariants.PSMOK))
		fmt.Fprintf(&b, "ausd_solvency_invariants_ok{realm=\"all\"} %d\n", boolGauge(snap.Invariants.AllOK))

		b.WriteString("# TYPE ausd_solvency_bad_debt_ausd gauge\n")
		fmt.Fprintf(&b, "ausd_solvency_bad_debt_ausd %d\n", snap.BadDebtAusd)
		b.WriteString("# TYPE ausd_solvency_total_supply_ausd gauge\n")
		fmt.Fprintf(&b, "ausd_solvency_total_supply_ausd %d\n", snap.AusdTotalSupply)
		b.WriteString("# TYPE ausd_solvency_global_cr_bps gauge\n")
		fmt.Fprintf(&b, "ausd_solvency_global_cr_bps %d\n", snap.GlobalCRBps)

		b.WriteString("# TYPE ausd_solvency_branch_tcr_bps gauge\n")
		for _, br := range snap.Branches {
			fmt.Fprintf(&b, "ausd_solvency_branch_tcr_bps{branch=%q} %d\n", br.BranchID, br.TCRBps)
		}
		b.WriteString("# TYPE ausd_solvency_branch_scr_bps gauge\n")
		for _, br := range snap.Branches {
			fmt.Fprintf(&b, "ausd_solvency_branch_scr_bps{branch=%q} %d\n", br.BranchID, br.SCRBps)
		}
		b.WriteString("# TYPE ausd_solvency_branch_scr_headroom_bps gauge\n")
		for _, br := range snap.Branches {
			fmt.Fprintf(&b, "ausd_solvency_branch_scr_headroom_bps{branch=%q} %d\n", br.BranchID, br.SCRHeadroomBps)
		}

		b.WriteString("# TYPE ausd_solvency_por_healthy gauge\n")
		for _, r := range snap.PoRHealth {
			fmt.Fprintf(&b, "ausd_solvency_por_healthy{reserve=%q} %d\n", r.ReserveID, boolGauge(r.Healthy))
		}
		b.WriteString("# TYPE ausd_solvency_por_backing_ratio_bps gauge\n")
		for _, r := range snap.PoRHealth {
			fmt.Fprintf(&b, "ausd_solvency_por_backing_ratio_bps{reserve=%q} %d\n", r.ReserveID, r.BackingRatioBps)
		}
		b.WriteString("# TYPE ausd_solvency_por_auto_paused gauge\n")
		for _, r := range snap.PoRHealth {
			fmt.Fprintf(&b, "ausd_solvency_por_auto_paused{reserve=%q} %d\n", r.ReserveID, boolGauge(r.AutoPaused))
		}
	}

	w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
	_, _ = w.Write([]byte(b.String()))
}
