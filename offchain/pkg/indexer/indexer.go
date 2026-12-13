// Package indexer indexes Gno ABCI BlockEvents (with strict PkgPath anti-spoofing)
// and periodic vm/qeval state snapshots of the aUSD protocol into pkg/store,
// serving a CORS-enabled REST API and Prometheus metrics.
package indexer

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/AstroTeam/aUSD/offchain/pkg/gno"
	"github.com/AstroTeam/aUSD/offchain/pkg/oracle"
	"github.com/AstroTeam/aUSD/offchain/pkg/store"
)

const (
	defaultPollInterval    = 3 * time.Second
	defaultMaxBlocksPerRun = 50
	defaultRateBandBps     = 50
	defaultVaultPageSize   = 200
	defaultMaxVaultPages   = 50
)

var gnoAddressRe = regexp.MustCompile(`^g1[0-9a-z]{38}$`)

// RPCClient is the read-only Gno RPC subset required by the indexer.
type RPCClient interface {
	Status(ctx context.Context) (gno.StatusInfo, error)
	QEval(ctx context.Context, expr string) (string, error)
	QEvalJSON(ctx context.Context, expr string, dst any) error
	BlockEvents(ctx context.Context, height int64) ([]gno.GnoEvent, error)
}

// Config configures the aUSD indexer service.
type Config struct {
	EngineRealm        string
	StabilityPoolRealm string
	PSMRealm           string
	AUSDRealm          string
	PoRGuardRealm      string
	PoRRealm           string
	PollInterval       time.Duration // default 3s
	StartHeight        int64         // optional start height when store is empty
	MaxBlocksPerCycle  int           // default 50
	RateBandBps        uint64        // default 50 bps
	CORSOrigin         string        // default "*"
	Now                func() time.Time
}

// Service indexes on-chain events + snapshots and serves the HTTP REST API.
type Service struct {
	cfg           Config
	rpc           RPCClient
	store         store.Store
	allowedRealms map[string]struct{}

	synced           atomic.Bool
	lastOK           atomic.Int64
	cycles           atomic.Uint64
	errs             atomic.Uint64
	eventsIndexed    atomic.Uint64
	spoofedDropped   atomic.Uint64
	porBreakerEvents atomic.Uint64
	psmDepegEvents   atomic.Uint64

	mu        sync.Mutex
	lastError string
}

// NewService creates an indexer service.
func NewService(cfg Config, rpc RPCClient, st store.Store) *Service {
	if cfg.PollInterval <= 0 {
		cfg.PollInterval = defaultPollInterval
	}
	if cfg.MaxBlocksPerCycle <= 0 {
		cfg.MaxBlocksPerCycle = defaultMaxBlocksPerRun
	}
	if cfg.RateBandBps == 0 {
		cfg.RateBandBps = defaultRateBandBps
	}
	if strings.TrimSpace(cfg.CORSOrigin) == "" {
		cfg.CORSOrigin = "*"
	}
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
	allowed := make(map[string]struct{})
	for _, p := range []string{
		cfg.EngineRealm,
		cfg.StabilityPoolRealm,
		cfg.PSMRealm,
		cfg.AUSDRealm,
		cfg.PoRGuardRealm,
		cfg.PoRRealm,
	} {
		p = strings.TrimSpace(p)
		if p != "" {
			allowed[p] = struct{}{}
		}
	}
	return &Service{
		cfg:           cfg,
		rpc:           rpc,
		store:         st,
		allowedRealms: allowed,
	}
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

// Run executes indexing cycles until ctx is canceled.
func (s *Service) Run(ctx context.Context) {
	if err := s.Step(ctx); err != nil {
		log.Printf("indexer: initial step error: %v", err)
	}
	ticker := time.NewTicker(s.cfg.PollInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if err := s.Step(ctx); err != nil {
				log.Printf("indexer: step error: %v", err)
			}
		}
	}
}

// Step performs one block-event catch-up batch and one vm/qeval state refresh.
func (s *Service) Step(ctx context.Context) error {
	s.cycles.Add(1)
	now := s.cfg.Now()

	status, err := s.rpc.Status(ctx)
	if err != nil {
		s.errs.Add(1)
		s.setLastError(err)
		return fmt.Errorf("indexer: status: %w", err)
	}

	// 1) Block event catch-up with strict PkgPath anti-spoofing.
	blockErr := s.syncBlocks(ctx, status)

	// 2) Snapshot refresh via vm/qeval.
	snapErr := s.refreshSnapshots(ctx, status)

	if blockErr == nil && snapErr == nil {
		s.synced.Store(true)
		s.lastOK.Store(now.Unix())
		s.setLastError(nil)
		return nil
	}
	errOut := blockErr
	if errOut == nil {
		errOut = snapErr
	}
	s.errs.Add(1)
	s.setLastError(errOut)
	return errOut
}

func (s *Service) syncBlocks(ctx context.Context, status gno.StatusInfo) error {
	if status.BlockHeight <= 0 {
		return nil
	}
	lastH := s.store.LastHeight()
	if lastH == 0 {
		if s.cfg.StartHeight > 0 {
			lastH = s.cfg.StartHeight - 1
		} else {
			lastH = status.BlockHeight - 1
		}
	}
	if lastH >= status.BlockHeight {
		return nil
	}
	endH := status.BlockHeight
	if endH-lastH > int64(s.cfg.MaxBlocksPerCycle) {
		endH = lastH + int64(s.cfg.MaxBlocksPerCycle)
	}
	var lastProcessed int64
	blockTS := status.BlockTime.Unix()
	if blockTS <= 0 {
		blockTS = s.cfg.Now().Unix()
	}
	for h := lastH + 1; h <= endH; h++ {
		rawEvs, err := s.rpc.BlockEvents(ctx, h)
		if err != nil {
			if lastProcessed > 0 {
				_ = s.store.SetLastHeight(lastProcessed)
			}
			return fmt.Errorf("indexer: block_results %d: %w", h, err)
		}
		accepted := make([]store.IndexedEvent, 0, len(rawEvs))
		for idx, ev := range rawEvs {
			if !s.isAllowedEvent(ev) {
				s.spoofedDropped.Add(1)
				continue
			}
			if ev.Type == "PoRCircuitBreakerTripped" && ev.PkgPath == s.cfg.PoRRealm {
				s.porBreakerEvents.Add(1)
			}
			if ev.Type == "PSMDepegGuardTripped" && (ev.PkgPath == s.cfg.PoRGuardRealm || ev.PkgPath == s.cfg.PSMRealm) {
				s.psmDepegEvents.Add(1)
			}
			accepted = append(accepted, store.IndexedEvent{
				BlockHeight: h,
				EventIndex:  idx,
				Type:        ev.Type,
				PkgPath:     ev.PkgPath,
				Attrs:       ev.Attrs,
				Timestamp:   blockTS,
			})
		}
		if len(accepted) > 0 {
			added, err := s.store.AppendEvents(accepted)
			if err != nil {
				if lastProcessed > 0 {
					_ = s.store.SetLastHeight(lastProcessed)
				}
				return fmt.Errorf("indexer: append events height %d: %w", h, err)
			}
			s.eventsIndexed.Add(uint64(added))
		}
		lastProcessed = h
	}
	if lastProcessed > 0 {
		if err := s.store.SetLastHeight(lastProcessed); err != nil {
			return fmt.Errorf("indexer: set last height %d: %w", lastProcessed, err)
		}
	}
	return nil
}

// isAllowedEvent enforces strict exact PkgPath equality (rejecting empty or
// untrusted realm paths to prevent event spoofing).
func (s *Service) isAllowedEvent(ev gno.GnoEvent) bool {
	if ev.PkgPath == "" || ev.Type == "" {
		return false
	}
	_, ok := s.allowedRealms[ev.PkgPath]
	return ok
}

func (s *Service) refreshSnapshots(ctx context.Context, status gno.StatusInfo) error {
	var firstErr error
	recordErr := func(err error) {
		if err != nil && firstErr == nil {
			firstErr = err
		}
	}

	var branches []store.BranchOverview
	if s.cfg.EngineRealm != "" {
		var resp struct {
			Branches []store.BranchOverview `json:"branches"`
		}
		if err := s.rpc.QEvalJSON(ctx, s.cfg.EngineRealm+".ExportBranchesJSON()", &resp); err != nil {
			recordErr(fmt.Errorf("indexer: export branches: %w", err))
		} else {
			branches = resp.Branches
			recordErr(s.store.SetBranches(branches))
		}
	}

	if s.cfg.EngineRealm != "" && len(branches) > 0 {
		allVaults := make([]store.VaultView, 0)
		vaultsOK := true
		for _, br := range branches {
			vs, err := s.fetchBranchVaults(ctx, br.BranchID)
			if err != nil {
				vaultsOK = false
				recordErr(err)
			} else {
				allVaults = append(allVaults, vs...)
			}
			// Rate curve via realm qeval, falling back to local band aggregation from indexed vaults.
			var rcResp struct {
				Bands []store.RedemptionQueueBand `json:"bands"`
			}
			expr := fmt.Sprintf(`%s.ExportRateCurveJSON(%q, %d)`, s.cfg.EngineRealm, br.BranchID, s.cfg.RateBandBps)
			if err := s.rpc.QEvalJSON(ctx, expr, &rcResp); err == nil {
				recordErr(s.store.SetRateCurve(br.BranchID, rcResp.Bands))
			} else if len(vs) > 0 {
				recordErr(s.store.SetRateCurve(br.BranchID, BuildRateCurve(vs, s.cfg.RateBandBps)))
			}
		}
		if vaultsOK {
			recordErr(s.store.SetVaults(allVaults))
		}
	}

	if s.cfg.StabilityPoolRealm != "" && len(branches) > 0 {
		pools := make([]store.SPPoolView, 0, len(branches))
		for _, br := range branches {
			var p store.SPPoolView
			expr := fmt.Sprintf(`%s.ExportPoolJSON(%q)`, s.cfg.StabilityPoolRealm, br.BranchID)
			if err := s.rpc.QEvalJSON(ctx, expr, &p); err != nil {
				recordErr(fmt.Errorf("indexer: sp %s: %w", br.BranchID, err))
				continue
			}
			pools = append(pools, p)
		}
		if len(pools) > 0 {
			recordErr(s.store.SetStabilityPools(pools))
		}
	}

	if s.cfg.PSMRealm != "" {
		var psm store.PSMState
		if err := s.rpc.QEvalJSON(ctx, s.cfg.PSMRealm+".ExportPSMJSON()", &psm); err != nil {
			recordErr(fmt.Errorf("indexer: psm: %w", err))
		} else {
			recordErr(s.store.SetPSM(psm))
		}
	}

	if s.cfg.PoRRealm != "" {
		raw, err := s.rpc.QEval(ctx, s.cfg.PoRRealm+".ExportPoRJSON()")
		if err != nil {
			recordErr(fmt.Errorf("indexer: por: %w", err))
		} else if unwrapped, err := gno.UnwrapGnoString(raw); err != nil {
			recordErr(fmt.Errorf("indexer: unwrap por: %w", err))
		} else if porState, err := oracle.ParsePoRRealmJSON(unwrapped); err != nil {
			recordErr(fmt.Errorf("indexer: parse por: %w", err))
		} else {
			health := make([]store.PoRHealthView, 0, len(porState.Reserves))
			clock := porState.BlockTime
			if clock <= 0 {
				clock = status.BlockTime.Unix()
			}
			for _, r := range porState.Reserves {
				ok, reason := porState.AssertBridgeHealthy(r.ReserveID)
				age := int64(0)
				if r.HasAttestation && clock > r.Timestamp {
					age = clock - r.Timestamp
				}
				health = append(health, store.PoRHealthView{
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
			}
			recordErr(s.store.SetPoRHealth(health))
		}
	}

	return firstErr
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
			return nil, fmt.Errorf("indexer: export vaults %s page %d: %w", branchID, page, err)
		}
		all = append(all, resp.Vaults...)
		if len(resp.Vaults) < defaultVaultPageSize {
			break
		}
	}
	return all, nil
}

// BuildRateCurve aggregates vaults into bandBps-wide sorted redemption queue bands.
func BuildRateCurve(vaults []store.VaultView, bandBps uint64) []store.RedemptionQueueBand {
	if bandBps == 0 {
		bandBps = defaultRateBandBps
	}
	byBand := make(map[uint64]*store.RedemptionQueueBand)
	for _, v := range vaults {
		debt := v.TotalDebtAusd
		if debt == 0 {
			debt = v.PrincipalDebt
		}
		if debt == 0 {
			continue
		}
		bucket := (v.AnnualRateBps / bandBps) * bandBps
		b, ok := byBand[bucket]
		if !ok {
			b = &store.RedemptionQueueBand{RateBps: bucket}
			byBand[bucket] = b
		}
		b.DebtAusd += debt
		b.VaultCount++
	}
	out := make([]store.RedemptionQueueBand, 0, len(byBand))
	for _, b := range byBand {
		out = append(out, *b)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].RateBps < out[j].RateBps })
	return out
}

// Handler exposes the CORS-enabled REST API and Prometheus /metrics.
func (s *Service) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/branches", s.handleBranches)
	mux.HandleFunc("/vaults", s.handleVaults)
	mux.HandleFunc("/rate-curve", s.handleRateCurve)
	mux.HandleFunc("/sp", s.handleSP)
	mux.HandleFunc("/psm", s.handlePSM)
	mux.HandleFunc("/por", s.handlePoR)
	mux.HandleFunc("/solvency", s.handleSolvency)
	mux.HandleFunc("/events", s.handleEvents)
	mux.HandleFunc("/health", s.handleHealth)
	mux.HandleFunc("/metrics", s.handleMetrics)

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", s.cfg.CORSOrigin)
		w.Header().Set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		mux.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func (s *Service) handleBranches(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"branches": s.store.Branches()})
}

func (s *Service) handleVaults(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	branch := strings.TrimSpace(q.Get("branch"))
	owner := strings.TrimSpace(q.Get("owner"))
	if owner != "" && !gnoAddressRe.MatchString(owner) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid gno owner address"})
		return
	}
	limit := 0
	if raw := strings.TrimSpace(q.Get("limit")); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 0 {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid limit"})
			return
		}
		limit = n
	}
	writeJSON(w, http.StatusOK, map[string]any{"vaults": s.store.Vaults(branch, owner, limit)})
}

func (s *Service) handleRateCurve(w http.ResponseWriter, r *http.Request) {
	branch := strings.TrimSpace(r.URL.Query().Get("branch"))
	curves := s.store.RateCurve(branch)
	if branch != "" {
		writeJSON(w, http.StatusOK, map[string]any{
			"branch_id":  branch,
			"bands":      curves[branch],
			"rate_curve": curves,
		})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"rate_curve": curves})
}

func (s *Service) handleSP(w http.ResponseWriter, r *http.Request) {
	branch := strings.TrimSpace(r.URL.Query().Get("branch"))
	writeJSON(w, http.StatusOK, map[string]any{"pools": s.store.StabilityPools(branch)})
}

func (s *Service) handlePSM(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, s.store.PSM())
}

func (s *Service) handlePoR(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"reserves": s.store.PoRHealth()})
}

func (s *Service) handleSolvency(w http.ResponseWriter, _ *http.Request) {
	solv := s.store.Solvency()
	if solv == nil {
		writeJSON(w, http.StatusOK, map[string]any{"available": false})
		return
	}
	writeJSON(w, http.StatusOK, solv)
}

func (s *Service) handleEvents(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	evType := strings.TrimSpace(q.Get("type"))
	pkgPath := strings.TrimSpace(q.Get("pkg_path"))
	limit := 0
	if raw := strings.TrimSpace(q.Get("limit")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 {
			limit = n
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"events": s.store.Events(evType, pkgPath, limit)})
}

func (s *Service) handleHealth(w http.ResponseWriter, _ *http.Request) {
	s.mu.Lock()
	hasErr := s.lastError != ""
	s.mu.Unlock()
	synced := s.synced.Load()
	status := "ok"
	code := http.StatusOK
	if !synced && hasErr {
		status = "degraded"
		code = http.StatusServiceUnavailable
	}
	writeJSON(w, code, map[string]any{
		"status":       status,
		"synced":       synced,
		"last_height":  s.store.LastHeight(),
		"last_ok_unix": s.lastOK.Load(),
		"branches":     len(s.store.Branches()),
		"vaults":       len(s.store.Vaults("", "", 1000)),
	})
}

func (s *Service) handleMetrics(w http.ResponseWriter, _ *http.Request) {
	var b strings.Builder
	b.WriteString("# TYPE ausd_indexer_cycles_total counter\n")
	fmt.Fprintf(&b, "ausd_indexer_cycles_total %d\n", s.cycles.Load())
	b.WriteString("# TYPE ausd_indexer_errors_total counter\n")
	fmt.Fprintf(&b, "ausd_indexer_errors_total %d\n", s.errs.Load())
	b.WriteString("# TYPE ausd_indexer_last_ok_timestamp gauge\n")
	fmt.Fprintf(&b, "ausd_indexer_last_ok_timestamp %d\n", s.lastOK.Load())
	b.WriteString("# TYPE ausd_indexer_last_height gauge\n")
	fmt.Fprintf(&b, "ausd_indexer_last_height %d\n", s.store.LastHeight())
	b.WriteString("# TYPE ausd_indexer_events_total counter\n")
	fmt.Fprintf(&b, "ausd_indexer_events_total %d\n", s.eventsIndexed.Load())
	b.WriteString("# TYPE ausd_indexer_spoofed_events_dropped_total counter\n")
	fmt.Fprintf(&b, "ausd_indexer_spoofed_events_dropped_total %d\n", s.spoofedDropped.Load())
	b.WriteString("# TYPE ausd_indexer_por_circuit_breaker_events_total counter\n")
	fmt.Fprintf(&b, "ausd_indexer_por_circuit_breaker_events_total %d\n", s.porBreakerEvents.Load())
	b.WriteString("# TYPE ausd_indexer_psm_depeg_events_total counter\n")
	fmt.Fprintf(&b, "ausd_indexer_psm_depeg_events_total %d\n", s.psmDepegEvents.Load())

	w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
	_, _ = w.Write([]byte(b.String()))
}
