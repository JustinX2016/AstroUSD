package solvency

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
	"github.com/AstroTeam/aUSD/offchain/pkg/oracle"
	"github.com/AstroTeam/aUSD/offchain/pkg/store"
)

const (
	engRealm = "gno.land/r/test/ausd/cdp_engine"
	spRealm  = "gno.land/r/test/ausd/stability_pool"
	psmRealm = "gno.land/r/test/ausd/psm"
	porRealm = "gno.land/r/test/astrooracle/por_v2"
)

type fakeRPC struct {
	status       gno.StatusInfo
	branches     []store.BranchOverview
	solvJSON     string
	psmJSON      string
	porJSON      string
	invByRealm   map[string]string
	lastSolvExpr string
}

func (f *fakeRPC) Status(context.Context) (gno.StatusInfo, error) { return f.status, nil }

func (f *fakeRPC) QEval(_ context.Context, expr string) (string, error) {
	if expr == porRealm+".ExportPoRJSON()" {
		raw, _ := json.Marshal(f.porJSON)
		return "(" + string(raw) + " string)", nil
	}
	for r, out := range f.invByRealm {
		if expr == r+".CheckInvariants()" {
			return out, nil
		}
	}
	return "", errors.New("unexpected qeval: " + expr)
}

func (f *fakeRPC) QEvalJSON(_ context.Context, expr string, dst any) error {
	if expr == engRealm+".ExportBranchesJSON()" {
		b, _ := json.Marshal(map[string]any{"branches": f.branches})
		return json.Unmarshal(b, dst)
	}
	if strings.HasPrefix(expr, engRealm+".ExportSolvencyStatelessJSON(") {
		f.lastSolvExpr = expr
		return json.Unmarshal([]byte(f.solvJSON), dst)
	}
	if expr == psmRealm+".ExportPSMJSON()" {
		if f.psmJSON == "" {
			return json.Unmarshal([]byte(`{"paused":false,"total_minted_ausd":0,"assets":[]}`), dst)
		}
		return json.Unmarshal([]byte(f.psmJSON), dst)
	}
	return errors.New("unexpected qeval json: " + expr)
}

type fakeOracle struct {
	bundles map[string]oracle.PriceBundle
}

func (f *fakeOracle) FetchPrice(_ context.Context, feedID string) (oracle.PriceBundle, error) {
	b, ok := f.bundles[feedID]
	if !ok {
		return oracle.PriceBundle{}, errors.New("missing feed")
	}
	return b, nil
}

func TestSolvencyHealthyAndAlertDetection(t *testing.T) {
	now := time.Unix(1_765_000_000, 0)
	ora := &fakeOracle{
		bundles: map[string]oracle.PriceBundle{
			"GNOT/USD": {FeedID: "GNOT/USD", Decimals: 8, MedianPrice: 100_000_000, MedianTimestamp: now.Unix(), QuorumMet: true, PackedObservations: "obs-gnot"},
			"ETH/USD":  {FeedID: "ETH/USD", Decimals: 8, MedianPrice: 300_000_000_000, MedianTimestamp: now.Unix(), QuorumMet: true, PackedObservations: "obs-eth"},
			"USDC/USD": {FeedID: "USDC/USD", Decimals: 8, MedianPrice: 100_000_000, MedianTimestamp: now.Unix(), QuorumMet: true, PackedObservations: "obs-usdc"},
		},
	}

	// Case 1: Fully healthy protocol -> Healthy=true, HTTP /health=200, metrics all green.
	rpc := &fakeRPC{
		status: gno.StatusInfo{ChainID: "onyx-1", BlockHeight: 900, BlockTime: now},
		branches: []store.BranchOverview{
			{BranchID: "ugnot", OracleFeedID: "GNOT/USD", MCRBps: 15000, CCRBps: 18000, SCRBps: 11500},
			{BranchID: "weth", OracleFeedID: "ETH/USD", MCRBps: 12500, CCRBps: 15000, SCRBps: 11000},
		},
		solvJSON: `{"chain_id":"onyx-1","block_height":900,"block_time":1765000000,"ausd_total_supply":1000000000,"total_cdp_debt_ausd":1000000000,"bad_debt_ausd":0,"total_collateral_usd8":200000000000,"global_cr_bps":20000,"branches":[{"branch_id":"ugnot","total_debt_ausd":600000000,"collateral_value_usd8":120000000000,"tcr_bps":20000,"scr_bps":11500},{"branch_id":"weth","total_debt_ausd":400000000,"collateral_value_usd8":80000000000,"tcr_bps":20000,"scr_bps":11000}]}`,
		porJSON:  `{"chain_id":"onyx-1","block_height":900,"block_time":1765000000,"reserves":[{"reserve_id":"WETH_BRIDGE","min_backing_bps":10000,"max_age_sec":300,"has_attestation":true,"reserves_scaled":100,"liabilities_scaled":100,"backing_ratio_bps":10000,"timestamp":1764999990}]}`,
		invByRealm: map[string]string{
			engRealm: "(undefined)", // live onyx-1 Gno 0.9 nil error format
			spRealm:  "(nil error)",
			psmRealm: "(undefined)",
		},
	}
	st := store.NewMemoryStore()
	svc := NewService(Config{
		ChainID:            "onyx-1",
		EngineRealm:        engRealm,
		StabilityPoolRealm: spRealm,
		PSMRealm:           psmRealm,
		PoRRealm:           porRealm,
		ExtraFeeds:         []string{"USDC/USD"},
		Now:                func() time.Time { return now },
	}, rpc, ora, st)

	snap, err := svc.Check(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if !snap.Healthy || !snap.Invariants.AllOK || snap.BadDebtAusd != 0 || len(snap.AstroPoRV1Digest) != 64 {
		t.Fatalf("expected healthy solvency snapshot, got %+v", snap)
	}
	if !strings.Contains(rpc.lastSolvExpr, "GNOT/USD|obs-gnot") || !strings.Contains(rpc.lastSolvExpr, "USDC/USD|obs-usdc") {
		t.Fatalf("expected fresh oracle proofs passed to ExportSolvencyStatelessJSON, got %q", rpc.lastSolvExpr)
	}
	if st.Solvency() == nil || !st.Solvency().Healthy {
		t.Fatal("expected solvency snapshot mirrored into store")
	}

	h := svc.Handler()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/health", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 /health when healthy, got %d: %s", rec.Code, rec.Body.String())
	}

	// Case 2: Simultaneous alerts — low TCR (12000 < 11500+2000), bridge exploit (92%), invariant breach, bad debt > 0!
	rpc.solvJSON = `{"chain_id":"onyx-1","block_height":901,"block_time":1765000010,"ausd_total_supply":1000000000,"total_cdp_debt_ausd":1000000000,"bad_debt_ausd":5000000,"total_collateral_usd8":120000000000,"global_cr_bps":12000,"branches":[{"branch_id":"ugnot","total_debt_ausd":1000000000,"collateral_value_usd8":120000000000,"tcr_bps":12000,"scr_bps":11500}]}`
	rpc.porJSON = `{"chain_id":"onyx-1","block_height":901,"block_time":1765000010,"reserves":[{"reserve_id":"WETH_BRIDGE","min_backing_bps":10000,"max_age_sec":300,"has_attestation":true,"reserves_scaled":92,"liabilities_scaled":100,"backing_ratio_bps":9200,"auto_paused":true,"timestamp":1765000005}]}`
	rpc.invByRealm[spRealm] = `("ausd: sp invariant violated" error)`

	snap2, err := svc.Check(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if snap2.Healthy || snap2.Invariants.AllOK || snap2.Invariants.StabilityPoolOK {
		t.Fatalf("expected unhealthy snapshot on alerts: %+v", snap2)
	}
	if len(snap2.LowTCRBranches) != 1 || snap2.LowTCRBranches[0] != "ugnot" {
		t.Fatalf("expected low TCR alert on ugnot, got %v", snap2.LowTCRBranches)
	}
	if len(snap2.UnhealthyBridges) != 1 || snap2.UnhealthyBridges[0] != "WETH_BRIDGE" {
		t.Fatalf("expected unhealthy bridge alert on WETH_BRIDGE, got %v", snap2.UnhealthyBridges)
	}
	if len(snap2.InvariantBreachRealms) != 1 || snap2.InvariantBreachRealms[0] != "stability_pool" {
		t.Fatalf("expected stability_pool invariant breach, got %v", snap2.InvariantBreachRealms)
	}
	if snap2.Branches[0].SCRHeadroomBps != 500 {
		t.Fatalf("expected headroom 500 bps, got %d", snap2.Branches[0].SCRHeadroomBps)
	}

	// /health must return 503 alert, and /metrics must expose every Prometheus alert signal!
	rec2 := httptest.NewRecorder()
	h.ServeHTTP(rec2, httptest.NewRequest(http.MethodGet, "/health", nil))
	if rec2.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 on unhealthy protocol, got %d", rec2.Code)
	}
	mRec := httptest.NewRecorder()
	h.ServeHTTP(mRec, httptest.NewRequest(http.MethodGet, "/metrics", nil))
	mBody := mRec.Body.String()
	for _, want := range []string{
		`ausd_solvency_invariants_ok{realm="all"} 0`,
		`ausd_solvency_invariants_ok{realm="stability_pool"} 0`,
		`ausd_solvency_bad_debt_ausd 5000000`,
		`ausd_solvency_branch_scr_headroom_bps{branch="ugnot"} 500`,
		`ausd_solvency_por_healthy{reserve="WETH_BRIDGE"} 0`,
		`ausd_solvency_por_auto_paused{reserve="WETH_BRIDGE"} 1`,
	} {
		if !strings.Contains(mBody, want) {
			t.Fatalf("metrics missing %q:\n%s", want, mBody)
		}
	}
}

func TestPoRPayloadBoundsAndCheckedSum(t *testing.T) {
	if _, err := EncodePoRPayload("onyx-1", porRealm, "ID", 1, 1, 0, -1); err == nil {
		t.Fatal("negative timestamp must fail")
	}
	if _, err := EncodePoRPayload(strings.Repeat("a", 70000), porRealm, "ID", 1, 1, 0, 1); err == nil {
		t.Fatal("oversized string > uint16 must fail")
	}
	if _, ok := SumUint64Checked(^uint64(0), 1); ok {
		t.Fatal("SumUint64Checked must detect overflow")
	}
	for _, nilOut := range []string{"(nil error)", "(<nil> error)", "(undefined)", "undefined", "(undefined error)", "nil", ""} {
		if ok, msg := ParseGnoError(nilOut); !ok || msg != "" {
			t.Fatalf("ParseGnoError(%q) = (%v, %q), want (true, \"\")", nilOut, ok, msg)
		}
	}
	if ok, _ := ParseGnoError(`("boom" error)`); ok {
		t.Fatal("non-nil error must parse as not ok")
	}
}

func TestSolvencyIncludesPSMCustodyAndMinted(t *testing.T) {
	now := time.Unix(1_765_000_000, 0)
	ora := &fakeOracle{
		bundles: map[string]oracle.PriceBundle{
			"GNOT/USD": {FeedID: "GNOT/USD", Decimals: 8, MedianPrice: 100_000_000, MedianTimestamp: now.Unix(), QuorumMet: true, PackedObservations: "obs-gnot"},
			"USDC/USD": {FeedID: "USDC/USD", Decimals: 8, MedianPrice: 100_000_000, MedianTimestamp: now.Unix(), QuorumMet: true, PackedObservations: "obs-usdc"},
		},
	}
	rpc := &fakeRPC{
		status:   gno.StatusInfo{ChainID: "onyx-1", BlockHeight: 902, BlockTime: now},
		branches: []store.BranchOverview{{BranchID: "ugnot", OracleFeedID: "GNOT/USD", MCRBps: 15000, CCRBps: 18000, SCRBps: 11500}},
		// CDP: $2000 collateral backing 1000 aUSD; Total supply: 1500 aUSD (500 aUSD from PSM!)
		solvJSON: `{"chain_id":"onyx-1","block_height":902,"block_time":1765000000,"ausd_total_supply":1500000000,"total_cdp_debt_ausd":1000000000,"bad_debt_ausd":0,"total_collateral_usd8":200000000000,"global_cr_bps":20000,"branches":[{"branch_id":"ugnot","total_debt_ausd":1000000000,"collateral_value_usd8":200000000000,"tcr_bps":20000,"scr_bps":11500}]}`,
		psmJSON:  `{"paused":false,"total_minted_ausd":500000000,"assets":[{"asset_id":"ibcUSDC","token_decimals":6,"oracle_feed_id":"USDC/USD","custody_balance":500000000,"minted_ausd":500000000}]}`,
		porJSON:  `{"chain_id":"onyx-1","block_height":902,"block_time":1765000000,"reserves":[]}`,
		invByRealm: map[string]string{
			engRealm: "(nil error)",
			spRealm:  "(nil error)",
			psmRealm: "(nil error)",
		},
	}
	svc := NewService(Config{
		ChainID:            "onyx-1",
		EngineRealm:        engRealm,
		StabilityPoolRealm: spRealm,
		PSMRealm:           psmRealm,
		PoRRealm:           porRealm,
		ExtraFeeds:         []string{"USDC/USD"},
		Now:                func() time.Time { return now },
	}, rpc, ora, nil)
	snap, err := svc.Check(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	// Combined collateral: $2000 CDP + $500 PSM custody = $2500 (250_000_000_000 usd8) vs 1500 aUSD -> GlobalCR = 16666 bps
	if snap.TotalPSMMintedAusd != 500_000_000 {
		t.Fatalf("TotalPSMMintedAusd = %d, want 500000000", snap.TotalPSMMintedAusd)
	}
	if snap.TotalCollateralUsd8 != 250_000_000_000 {
		t.Fatalf("TotalCollateralUsd8 = %d, want 250000000000 (CDP + PSM custody)", snap.TotalCollateralUsd8)
	}
	if snap.GlobalCRBps != 16_666 {
		t.Fatalf("GlobalCRBps = %d, want 16666", snap.GlobalCRBps)
	}
}
