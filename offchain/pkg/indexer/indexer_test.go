package indexer

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/AstroTeam/aUSD/offchain/pkg/gno"
	"github.com/AstroTeam/aUSD/offchain/pkg/store"
)

const (
	engRealm = "gno.land/r/test/ausd/cdp_engine"
	spRealm  = "gno.land/r/test/ausd/stability_pool"
	psmRealm = "gno.land/r/test/ausd/psm"
	porGuard = "gno.land/r/test/ausd/por_guard"
	porRealm = "gno.land/r/test/astrooracle/por_v2"
)

type fakeRPC struct {
	status   gno.StatusInfo
	events   map[int64][]gno.GnoEvent
	branches []store.BranchOverview
	vaults   map[string][]store.VaultView
	pools    map[string]store.SPPoolView
	psm      store.PSMState
	porJSON  string
}

func (f *fakeRPC) Status(context.Context) (gno.StatusInfo, error) { return f.status, nil }

func (f *fakeRPC) BlockEvents(_ context.Context, h int64) ([]gno.GnoEvent, error) {
	return f.events[h], nil
}

func (f *fakeRPC) QEval(_ context.Context, expr string) (string, error) {
	if expr == porRealm+".ExportPoRJSON()" {
		raw, _ := json.Marshal(f.porJSON)
		return "(" + string(raw) + " string)", nil
	}
	return "", errors.New("unexpected qeval: " + expr)
}

func (f *fakeRPC) QEvalJSON(_ context.Context, expr string, dst any) error {
	switch {
	case expr == engRealm+".ExportBranchesJSON()":
		b, _ := json.Marshal(map[string]any{"branches": f.branches})
		return json.Unmarshal(b, dst)
	case expr == psmRealm+".ExportPSMJSON()":
		b, _ := json.Marshal(f.psm)
		return json.Unmarshal(b, dst)
	case strings.HasPrefix(expr, engRealm+".ExportVaultsJSON("):
		for id, vs := range f.vaults {
			if strings.Contains(expr, `"`+id+`"`) {
				if strings.Contains(expr, ", 0, ") {
					b, _ := json.Marshal(map[string]any{"vaults": vs})
					return json.Unmarshal(b, dst)
				}
				b, _ := json.Marshal(map[string]any{"vaults": []store.VaultView{}})
				return json.Unmarshal(b, dst)
			}
		}
	case strings.HasPrefix(expr, engRealm+".ExportRateCurveJSON("):
		return errors.New("not implemented; test fallback BuildRateCurve")
	case strings.HasPrefix(expr, spRealm+".ExportPoolJSON("):
		for id, p := range f.pools {
			if strings.Contains(expr, `"`+id+`"`) {
				b, _ := json.Marshal(p)
				return json.Unmarshal(b, dst)
			}
		}
	}
	return errors.New("unexpected qeval json: " + expr)
}

func TestIndexerEventAntiSpoofingAndRESTAPI(t *testing.T) {
	now := time.Unix(1_765_000_000, 0)
	owner := "g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5"
	rpc := &fakeRPC{
		status: gno.StatusInfo{ChainID: "onyx-1", BlockHeight: 100, BlockTime: now},
		events: map[int64][]gno.GnoEvent{
			100: {
				// Legitimate CDP event -> accepted
				{Type: "VaultOpened", PkgPath: engRealm, Attrs: map[string]string{"vault_id": "1"}},
				// Legitimate PoR circuit breaker from por_v2 -> accepted & counted
				{Type: "PoRCircuitBreakerTripped", PkgPath: porRealm, Attrs: map[string]string{"reserve_id": "WETH_BRIDGE"}},
				// Legitimate PSM depeg event from por_guard -> accepted & counted
				{Type: "PSMDepegGuardTripped", PkgPath: porGuard, Attrs: map[string]string{"feed_id": "USDC/USD"}},
				// Spoofed event from attacker realm -> DROPPED!
				{Type: "PoRCircuitBreakerTripped", PkgPath: "gno.land/r/attacker/fake_por", Attrs: map[string]string{"reserve_id": "WETH_BRIDGE"}},
				// Spoofed event with empty PkgPath -> DROPPED!
				{Type: "VaultLiquidated", PkgPath: "", Attrs: map[string]string{"vault_id": "1"}},
				// Spoofed PoR event emitted by cdp_engine (wrong realm for PoRCircuitBreakerTripped) -> accepted as engine event but NOT counted as PoR circuit breaker!
				{Type: "PoRCircuitBreakerTripped", PkgPath: engRealm, Attrs: map[string]string{"reserve_id": "FAKE"}},
			},
		},
		branches: []store.BranchOverview{
			{BranchID: "ugnot", Symbol: "GNOT", MCRBps: 15000, TotalDebtAusd: 300_000_000},
		},
		vaults: map[string][]store.VaultView{
			"ugnot": {
				{ID: 1, BranchID: "ugnot", Owner: owner, TotalDebtAusd: 100_000_000, AnnualRateBps: 275},
				{ID: 2, BranchID: "ugnot", Owner: owner, TotalDebtAusd: 200_000_000, AnnualRateBps: 425},
			},
		},
		pools: map[string]store.SPPoolView{
			"ugnot": {BranchID: "ugnot", TotalDeposits: 500_000_000, P: "1000000000000000000"},
		},
		psm: store.PSMState{
			TotalMintedAusd: 50_000_000,
			Assets:          []store.PSMAssetView{{AssetID: "ibcUSDC", MinFeedUsd8: 98_500_000}},
		},
		porJSON: `{"chain_id":"onyx-1","block_height":100,"block_time":1765000000,"reserves":[{"reserve_id":"WETH_BRIDGE","asset_symbol":"wETH","asset_type":"BRIDGED","min_backing_bps":10000,"max_age_sec":300,"has_attestation":true,"reserves_scaled":92,"liabilities_scaled":100,"backing_ratio_bps":9200,"auto_paused":true,"timestamp":1764999990}]}`,
	}

	st := store.NewMemoryStore()
	svc := NewService(Config{
		EngineRealm:        engRealm,
		StabilityPoolRealm: spRealm,
		PSMRealm:           psmRealm,
		PoRGuardRealm:      porGuard,
		PoRRealm:           porRealm,
		StartHeight:        100,
		CORSOrigin:         "https://ausd.astroteam.site",
		Now:                func() time.Time { return now },
	}, rpc, st)

	if err := svc.Step(context.Background()); err != nil {
		t.Fatal(err)
	}
	if st.LastHeight() != 100 {
		t.Fatalf("lastHeight=%d want 100", st.LastHeight())
	}
	if got := svc.spoofedDropped.Load(); got != 2 {
		t.Fatalf("expected 2 spoofed events dropped, got %d", got)
	}
	if got := svc.porBreakerEvents.Load(); got != 1 {
		t.Fatalf("expected exactly 1 authoritative PoR breaker event, got %d", got)
	}
	if got := svc.psmDepegEvents.Load(); got != 1 {
		t.Fatalf("expected 1 PSM depeg event, got %d", got)
	}

	h := svc.Handler()
	// Check CORS preflight OPTIONS and method allow-listing.
	optRec := httptest.NewRecorder()
	h.ServeHTTP(optRec, httptest.NewRequest(http.MethodOptions, "/branches", nil))
	if optRec.Code != http.StatusNoContent || optRec.Header().Get("Access-Control-Allow-Origin") != "https://ausd.astroteam.site" {
		t.Fatalf("OPTIONS failed: code=%d origin=%q", optRec.Code, optRec.Header().Get("Access-Control-Allow-Origin"))
	}
	postRec := httptest.NewRecorder()
	h.ServeHTTP(postRec, httptest.NewRequest(http.MethodPost, "/branches", nil))
	if postRec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("POST must be 405, got %d", postRec.Code)
	}

	// Verify all required REST routes return 200 and accurate data.
	for _, path := range []string{"/branches", "/vaults?branch=ugnot&owner=" + owner, "/rate-curve?branch=ugnot", "/sp?branch=ugnot", "/psm", "/por", "/solvency", "/health", "/metrics"} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s -> %d: %s", path, rec.Code, rec.Body.String())
		}
	}

	// Invalid Gno address must return HTTP 400.
	badAddr := httptest.NewRecorder()
	h.ServeHTTP(badAddr, httptest.NewRequest(http.MethodGet, "/vaults?owner=not-an-addr", nil))
	if badAddr.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for bad owner address, got %d", badAddr.Code)
	}

	// Rate curve fallback aggregated 275 -> band 250 and 425 -> band 400.
	rcRec := httptest.NewRecorder()
	h.ServeHTTP(rcRec, httptest.NewRequest(http.MethodGet, "/rate-curve?branch=ugnot", nil))
	var rcBody struct {
		Bands []store.RedemptionQueueBand `json:"bands"`
	}
	if err := json.Unmarshal(rcRec.Body.Bytes(), &rcBody); err != nil || len(rcBody.Bands) != 2 || rcBody.Bands[0].RateBps != 250 || rcBody.Bands[1].RateBps != 400 {
		t.Fatalf("unexpected rate-curve response: %s", rcRec.Body.String())
	}

	// /metrics must include anti-spoofing and alert counters.
	mRec := httptest.NewRecorder()
	h.ServeHTTP(mRec, httptest.NewRequest(http.MethodGet, "/metrics", nil))
	mBody := mRec.Body.String()
	for _, want := range []string{
		"ausd_indexer_spoofed_events_dropped_total 2",
		"ausd_indexer_por_circuit_breaker_events_total 1",
		"ausd_indexer_psm_depeg_events_total 1",
	} {
		if !strings.Contains(mBody, want) {
			t.Fatalf("metrics missing %q:\n%s", want, mBody)
		}
	}
}
