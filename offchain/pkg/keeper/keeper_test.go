package keeper

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/AstroTeam/aUSD/offchain/pkg/gno"
	"github.com/AstroTeam/aUSD/offchain/pkg/oracle"
	"github.com/AstroTeam/aUSD/offchain/pkg/store"
)

type fakeRPC struct {
	status   gno.StatusInfo
	branches []store.BranchOverview
	vaults   map[string][]store.VaultView
	porJSON  string
}

func (f *fakeRPC) Status(context.Context) (gno.StatusInfo, error) { return f.status, nil }

func (f *fakeRPC) QEval(_ context.Context, expr string) (string, error) {
	if strings.HasSuffix(expr, ".ExportPoRJSON()") && f.porJSON != "" {
		raw, _ := json.Marshal(f.porJSON)
		return "(" + string(raw) + " string)", nil
	}
	return "", errors.New("unexpected qeval: " + expr)
}

func (f *fakeRPC) QEvalJSON(_ context.Context, expr string, dst any) error {
	if strings.HasSuffix(expr, ".ExportBranchesJSON()") {
		b, _ := json.Marshal(map[string]any{"branches": f.branches})
		return json.Unmarshal(b, dst)
	}
	for brID, vs := range f.vaults {
		if strings.Contains(expr, `.ExportVaultsJSON("`+brID+`"`) {
			// Respect offset=0 returning all vaults, offset>0 returning empty page.
			if strings.Contains(expr, ", 0, ") {
				b, _ := json.Marshal(map[string]any{"vaults": vs})
				return json.Unmarshal(b, dst)
			}
			b, _ := json.Marshal(map[string]any{"vaults": []store.VaultView{}})
			return json.Unmarshal(b, dst)
		}
	}
	return errors.New("unexpected qeval json: " + expr)
}

type fakeOracle struct {
	bundles map[string]oracle.PriceBundle
	errFor  map[string]error
	calls   map[string]int
}

func (f *fakeOracle) FetchPrice(_ context.Context, feedID string) (oracle.PriceBundle, error) {
	if f.calls == nil {
		f.calls = map[string]int{}
	}
	f.calls[feedID]++
	if err := f.errFor[feedID]; err != nil {
		return oracle.PriceBundle{}, err
	}
	b, ok := f.bundles[feedID]
	if !ok {
		return oracle.PriceBundle{}, errors.New("feed not found")
	}
	return b, nil
}

type recordedCall struct {
	pkg  string
	fn   string
	args []string
	send string
}

type fakeTx struct {
	mu     sync.Mutex
	calls  []recordedCall
	failFn map[string]error
}

func (f *fakeTx) Call(_ context.Context, pkgPath, fn string, args []string, send string) (string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	cp := append([]string(nil), args...)
	f.calls = append(f.calls, recordedCall{pkg: pkgPath, fn: fn, args: cp, send: send})
	if err := f.failFn[fn]; err != nil {
		return "", err
	}
	return "OK", nil
}

const (
	testEngine = "gno.land/r/test/ausd/cdp_engine"
	testPoR    = "gno.land/r/test/astrooracle/por_v2"
	testKeeper = "g1keeper00000000000000000000000000000000"
)

func TestKeeperLiquidationBatchingOrderAndBackoff(t *testing.T) {
	now := time.Unix(1_765_000_000, 0)
	rpc := &fakeRPC{
		status: gno.StatusInfo{ChainID: "onyx-1", BlockHeight: 500, BlockTime: now},
		branches: []store.BranchOverview{
			{BranchID: "ugnot", CollateralDecimals: 6, OracleFeedID: "GNOT/USD", MCRBps: 15000, MinRateBps: 50, MaxRateBps: 5000},
			{BranchID: "weth", CollateralDecimals: 8, OracleFeedID: "ETH/USD", MCRBps: 12500, Shutdown: true},
		},
		vaults: map[string][]store.VaultView{
			// GNOT @ $1.00 (100_000_000):
			// Vault 1: 2000 GNOT, 1000 aUSD -> 200% (healthy)
			// Vault 2: 1400 GNOT, 1000 aUSD -> 140% (underwater)
			// Vault 3: 1100 GNOT, 1000 aUSD -> 110% (most underwater -> sorted first)
			// Vault 4: 1300 GNOT, 1000 aUSD -> 130% (second underwater)
			"ugnot": {
				{ID: 1, BranchID: "ugnot", Collateral: 2_000_000_000, PrincipalDebt: 1_000_000_000, TotalDebtAusd: 1_000_000_000, AnnualRateBps: 500, LastInterestTime: now.Unix()},
				{ID: 2, BranchID: "ugnot", Collateral: 1_400_000_000, PrincipalDebt: 1_000_000_000, TotalDebtAusd: 1_000_000_000, AnnualRateBps: 500, LastInterestTime: now.Unix()},
				{ID: 3, BranchID: "ugnot", Collateral: 1_100_000_000, PrincipalDebt: 1_000_000_000, TotalDebtAusd: 1_000_000_000, AnnualRateBps: 500, LastInterestTime: now.Unix()},
				{ID: 4, BranchID: "ugnot", Collateral: 1_300_000_000, PrincipalDebt: 1_000_000_000, TotalDebtAusd: 1_000_000_000, AnnualRateBps: 500, LastInterestTime: now.Unix()},
			},
			// Shutdown branch must be skipped.
			"weth": {
				{ID: 99, BranchID: "weth", Collateral: 1, PrincipalDebt: 1_000_000_000, TotalDebtAusd: 1_000_000_000},
			},
		},
		porJSON: `{"chain_id":"onyx-1","block_height":500,"block_time":1765000000,"reserves":[{"reserve_id":"WETH_BRIDGE","min_backing_bps":10000,"max_age_sec":300,"has_attestation":true,"reserves_scaled":92,"liabilities_scaled":100,"backing_ratio_bps":9200,"auto_paused":true,"timestamp":1764999990}]}`,
	}
	ora := &fakeOracle{
		bundles: map[string]oracle.PriceBundle{
			"GNOT/USD": {FeedID: "GNOT/USD", Decimals: 8, MedianPrice: 100_000_000, MedianTimestamp: now.Unix(), QuorumMet: true, PackedObservations: "obs-gnot"},
		},
	}
	tx := &fakeTx{}
	svc := NewService(Config{
		EngineRealm:  testEngine,
		PoRRealm:     testPoR,
		MaxBatchSize: 2, // 3 liquidatable vaults -> 2 batches: [3,4] and [2]
		DryRun:       true,
		Now:          func() time.Time { return now },
	}, rpc, ora, tx)

	res, err := svc.StepWithResult(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if res.LiqBatchesSent != 2 || res.VaultsLiquidated != 3 {
		t.Fatalf("unexpected result: %+v", res)
	}
	if len(tx.calls) != 2 {
		t.Fatalf("expected 2 LiquidateBatch calls, got %d", len(tx.calls))
	}
	if tx.calls[0].fn != "LiquidateBatch" || tx.calls[0].args[0] != "ugnot" || tx.calls[0].args[1] != "3,4" || tx.calls[0].args[2] != "obs-gnot" {
		t.Fatalf("batch 0 mismatch: %+v", tx.calls[0])
	}
	if tx.calls[1].args[1] != "2" {
		t.Fatalf("batch 1 mismatch: %+v", tx.calls[1])
	}

	// Verify /metrics exposes liquidation + PoR unhealthy gauges and rejects POST.
	h := svc.Handler()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/metrics", nil))
	body := rec.Body.String()
	if rec.Code != http.StatusOK || !strings.Contains(body, `ausd_keeper_liquidations_vaults_total{branch="ugnot"} 3`) || !strings.Contains(body, `ausd_keeper_por_healthy{reserve="WETH_BRIDGE"} 0`) {
		t.Fatalf("unexpected metrics:\n%s", body)
	}
	recPost := httptest.NewRecorder()
	h.ServeHTTP(recPost, httptest.NewRequest(http.MethodPost, "/health", nil))
	if recPost.Code != http.StatusMethodNotAllowed {
		t.Fatalf("expected 405 on POST, got %d", recPost.Code)
	}

	// Verify per-vault backoff suppresses retries immediately after a broadcast failure.
	txFail := &fakeTx{failFn: map[string]error{"LiquidateBatch": errors.New("rpc timeout")}}
	svc2 := NewService(Config{EngineRealm: testEngine, FailBackoff: 30 * time.Second, Now: func() time.Time { return now }}, rpc, ora, txFail)
	_, _ = svc2.StepWithResult(context.Background())
	firstCount := len(txFail.calls)
	_, _ = svc2.StepWithResult(context.Background())
	if len(txFail.calls) != firstCount {
		t.Fatalf("expected backoff to suppress immediate retry, calls grew %d -> %d", firstCount, len(txFail.calls))
	}
}

func TestKeeperAutoRateDelegateBoundsAndCooldown(t *testing.T) {
	now := time.Unix(1_765_000_000, 0)
	cooldown := int64(604_800)
	// Market debt distribution:
	// 1000 aUSD @ 200 bps, 1000 aUSD @ 300 bps, 8000 aUSD @ 600 bps (10,000 aUSD total).
	// Each delegated vault has tiny 10 aUSD debt, so 15% of other debt (~1,505 aUSD) lands
	// inside the 300 bps band -> target = 300 + 25 = 325 bps.
	vaults := []store.VaultView{
		{ID: 1, BranchID: "ugnot", Collateral: 100_000_000_000, PrincipalDebt: 1_000_000_000, TotalDebtAusd: 1_000_000_000, AnnualRateBps: 200, LastInterestTime: now.Unix()},
		{ID: 2, BranchID: "ugnot", Collateral: 100_000_000_000, PrincipalDebt: 1_000_000_000, TotalDebtAusd: 1_000_000_000, AnnualRateBps: 300, LastInterestTime: now.Unix()},
		{ID: 3, BranchID: "ugnot", Collateral: 100_000_000_000, PrincipalDebt: 8_000_000_000, TotalDebtAusd: 8_000_000_000, AnnualRateBps: 600, LastInterestTime: now.Unix()},
		// Vault 10: delegated, cooldown elapsed, bounds [100, 500] -> exact 325 bps.
		{ID: 10, BranchID: "ugnot", Collateral: 10_000_000_000, PrincipalDebt: 10_000_000, TotalDebtAusd: 10_000_000, AnnualRateBps: 100, LastInterestTime: now.Unix(), LastRateChangeTime: now.Unix() - cooldown - 1,
			Delegate: store.RateDelegateView{Delegate: testKeeper, MinRateBps: 100, MaxRateBps: 500, Enabled: true}},
		// Vault 11: delegated, cooldown elapsed, tight max bound [100, 280] -> clamped to 280 bps.
		{ID: 11, BranchID: "ugnot", Collateral: 10_000_000_000, PrincipalDebt: 10_000_000, TotalDebtAusd: 10_000_000, AnnualRateBps: 100, LastInterestTime: now.Unix(), LastRateChangeTime: now.Unix() - cooldown - 1,
			Delegate: store.RateDelegateView{Delegate: testKeeper, MinRateBps: 100, MaxRateBps: 280, Enabled: true}},
		// Vault 12: delegated, STILL IN 7-DAY COOLDOWN -> MUST BE SKIPPED!
		{ID: 12, BranchID: "ugnot", Collateral: 10_000_000_000, PrincipalDebt: 10_000_000, TotalDebtAusd: 10_000_000, AnnualRateBps: 100, LastInterestTime: now.Unix(), LastRateChangeTime: now.Unix() - 100,
			Delegate: store.RateDelegateView{Delegate: testKeeper, MinRateBps: 100, MaxRateBps: 500, Enabled: true}},
		// Vault 13: delegated to SOMEONE ELSE -> MUST BE SKIPPED!
		{ID: 13, BranchID: "ugnot", Collateral: 10_000_000_000, PrincipalDebt: 10_000_000, TotalDebtAusd: 10_000_000, AnnualRateBps: 100, LastInterestTime: now.Unix(), LastRateChangeTime: now.Unix() - cooldown - 1,
			Delegate: store.RateDelegateView{Delegate: "g1other000000000000000000000000000000000", MinRateBps: 100, MaxRateBps: 500, Enabled: true}},
	}
	rpc := &fakeRPC{
		status: gno.StatusInfo{ChainID: "onyx-1", BlockHeight: 501, BlockTime: now},
		branches: []store.BranchOverview{
			{BranchID: "ugnot", CollateralDecimals: 6, OracleFeedID: "GNOT/USD", MCRBps: 15000, MinRateBps: 50, MaxRateBps: 5000, RateCooldownSec: cooldown},
		},
		vaults: map[string][]store.VaultView{"ugnot": vaults},
	}
	ora := &fakeOracle{
		bundles: map[string]oracle.PriceBundle{
			"GNOT/USD": {FeedID: "GNOT/USD", Decimals: 8, MedianPrice: 100_000_000, MedianTimestamp: now.Unix(), QuorumMet: true, PackedObservations: "obs"},
		},
	}
	tx := &fakeTx{}
	svc := NewService(Config{
		EngineRealm:            testEngine,
		KeeperAddress:          testKeeper,
		TargetRedemptionBufBps: 1500,
		RateStepBps:            25,
		MinRateDeltaBps:        10,
		Now:                    func() time.Time { return now },
	}, rpc, ora, tx)

	res, err := svc.StepWithResult(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if res.RatesUpdated != 2 || len(tx.calls) != 2 {
		t.Fatalf("expected 2 rate updates, got res=%+v calls=%+v", res, tx.calls)
	}
	// Vault 10: total other debt = 1300 aUSD, 15% = 195 aUSD -> 100@100 + 100@100 = 200 >= 195 -> cutoff 100 + 25 = 125 bps.
	// Let's verify both calls respected delegate bounds and skipped vault 12 (cooldown) & 13 (wrong delegate).
	gotByVault := map[string]string{}
	for _, c := range tx.calls {
		if c.fn != "UpdateDelegatedRate" || len(c.args) != 2 {
			t.Fatalf("unexpected call: %+v", c)
		}
		gotByVault[c.args[0]] = c.args[1]
	}
	if _, ok := gotByVault["12"]; ok {
		t.Fatal("vault 12 in cooldown must not be updated")
	}
	if _, ok := gotByVault["13"]; ok {
		t.Fatal("vault 13 with other delegate must not be updated")
	}
	if gotByVault["10"] != "325" || gotByVault["11"] != "280" {
		t.Fatalf("expected vault 10 -> 325 bps and vault 11 -> 280 bps (clamped), got %v", gotByVault)
	}

	// Standalone exact check of ComputeSafeDelegateRate on clean 3-vault book.
	cleanBook := vaults[:3]
	debts := map[uint64]uint64{1: 1_000_000_000, 2: 1_000_000_000, 3: 8_000_000_000}
	got := ComputeSafeDelegateRate(cleanBook, debts, 999, 1500, 25)
	if got != 325 {
		t.Fatalf("ComputeSafeDelegateRate = %d want 325", got)
	}
}

func TestKeeperSkipsLiquidationWhenOracleFails(t *testing.T) {
	now := time.Unix(1_765_000_000, 0)
	rpc := &fakeRPC{
		status:   gno.StatusInfo{BlockHeight: 1, BlockTime: now},
		branches: []store.BranchOverview{{BranchID: "ugnot", CollateralDecimals: 6, OracleFeedID: "GNOT/USD", MCRBps: 15000}},
		vaults:   map[string][]store.VaultView{"ugnot": {{ID: 1, BranchID: "ugnot", Collateral: 1, PrincipalDebt: 1_000_000_000, TotalDebtAusd: 1_000_000_000}}},
	}
	ora := &fakeOracle{errFor: map[string]error{"GNOT/USD": errors.New("oracle down")}}
	tx := &fakeTx{}
	svc := NewService(Config{EngineRealm: testEngine, Now: func() time.Time { return now }}, rpc, ora, tx)
	if _, err := svc.StepWithResult(context.Background()); err == nil {
		t.Fatal("expected error when oracle fails")
	}
	if len(tx.calls) != 0 {
		t.Fatalf("keeper must never broadcast empty packedObs when oracle fails, calls=%+v", tx.calls)
	}
}

func TestLiveVaultDebtIncludesGasReserveBetweenBlocks(t *testing.T) {
	// 1000 aUSD principal + 10 aUSD LiqGasReserveAusd @ 5%/yr for 1 full year -> 1000 + 50 + 10 = 1060 aUSD.
	v := store.VaultView{
		ID:                7,
		PrincipalDebt:     1_000_000_000,
		TotalDebtAusd:     1_010_000_000, // stale snapshot at LastInterestTime
		LiqGasReserveAusd: 10_000_000,
		AnnualRateBps:     500,
		LastInterestTime:  1_700_000_000,
	}
	got := LiveVaultDebt(v, 1_700_000_000+31_536_000)
	if got != 1_060_000_000 {
		t.Fatalf("LiveVaultDebt = %d, want 1060000000 (principal + 50 aUSD interest + 10 aUSD gas reserve)", got)
	}
	// Even without elapsed time, LiqGasReserveAusd is included when TotalDebtAusd omits it.
	v.TotalDebtAusd = 1_000_000_000
	if got0 := LiveVaultDebt(v, 1_700_000_000); got0 != 1_010_000_000 {
		t.Fatalf("LiveVaultDebt(dt=0) = %d, want 1010000000", got0)
	}
}

func TestKeeperMinDebtCapNonHerdingAndOracleRefresh(t *testing.T) {
	now := time.Unix(1_765_000_000, 0)
	cooldown := int64(604_800)

	// 1. M-04 MinDelegatedDebtAusd + ECON-10 non-herding + MaxRateUpdatesPerCycle=2:
	// Vault 1: 2000 aUSD @ 400 bps (non-delegated)
	// Vault 20: 4000 aUSD @ 100 bps (delegated) -> updates first to 125 bps (above 4000 @ 100 -> 100+25=125)
	// Vault 21: 4000 aUSD @ 100 bps (delegated) -> sees Vault 20 mutated in-memory to 125 -> picks 150 bps (no herding!)
	// Vault 22: 20 aUSD @ 100 bps (below MinDelegatedDebtAusd=50 aUSD -> skipped!)
	vaults := []store.VaultView{
		{ID: 1, BranchID: "ugnot", Collateral: 100_000_000_000, PrincipalDebt: 2_000_000_000, TotalDebtAusd: 2_000_000_000, AnnualRateBps: 400, LastInterestTime: now.Unix()},
		{ID: 20, BranchID: "ugnot", Collateral: 100_000_000_000, PrincipalDebt: 4_000_000_000, TotalDebtAusd: 4_000_000_000, AnnualRateBps: 100, LastInterestTime: now.Unix(), LastRateChangeTime: now.Unix() - cooldown - 1,
			Delegate: store.RateDelegateView{Delegate: testKeeper, MinRateBps: 100, MaxRateBps: 1000, Enabled: true}},
		{ID: 21, BranchID: "ugnot", Collateral: 100_000_000_000, PrincipalDebt: 4_000_000_000, TotalDebtAusd: 4_000_000_000, AnnualRateBps: 100, LastInterestTime: now.Unix(), LastRateChangeTime: now.Unix() - cooldown - 1,
			Delegate: store.RateDelegateView{Delegate: testKeeper, MinRateBps: 100, MaxRateBps: 1000, Enabled: true}},
		{ID: 22, BranchID: "ugnot", Collateral: 100_000_000_000, PrincipalDebt: 20_000_000, TotalDebtAusd: 20_000_000, AnnualRateBps: 100, LastInterestTime: now.Unix(), LastRateChangeTime: now.Unix() - cooldown - 1,
			Delegate: store.RateDelegateView{Delegate: testKeeper, MinRateBps: 100, MaxRateBps: 1000, Enabled: true}},
		{ID: 23, BranchID: "ugnot", Collateral: 100_000_000_000, PrincipalDebt: 100_000_000, TotalDebtAusd: 100_000_000, AnnualRateBps: 100, LastInterestTime: now.Unix(), LastRateChangeTime: now.Unix() - cooldown - 1,
			Delegate: store.RateDelegateView{Delegate: testKeeper, MinRateBps: 100, MaxRateBps: 1000, Enabled: true}},
	}
	rpc := &fakeRPC{
		status: gno.StatusInfo{ChainID: "onyx-1", BlockHeight: 600, BlockTime: now},
		branches: []store.BranchOverview{
			{BranchID: "ugnot", CollateralDecimals: 6, OracleFeedID: "GNOT/USD", MCRBps: 15000, MinRateBps: 50, MaxRateBps: 5000, RateCooldownSec: cooldown},
		},
		vaults: map[string][]store.VaultView{"ugnot": vaults},
	}
	ora := &fakeOracle{
		bundles: map[string]oracle.PriceBundle{
			"GNOT/USD": {FeedID: "GNOT/USD", Decimals: 8, MedianPrice: 100_000_000, MedianTimestamp: now.Unix(), QuorumMet: true, PackedObservations: "obs-1"},
		},
	}
	tx := &fakeTx{}
	svc := NewService(Config{
		EngineRealm:            testEngine,
		KeeperAddress:          testKeeper,
		MinDelegatedDebtAusd:   50_000_000,
		MaxRateUpdatesPerCycle: 2,
		TargetRedemptionBufBps: 1500,
		RateStepBps:            25,
		MinRateDeltaBps:        10,
		Now:                    func() time.Time { return now },
	}, rpc, ora, tx)
	res, err := svc.StepWithResult(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if res.RatesUpdated != 2 || len(tx.calls) != 2 {
		t.Fatalf("expected MaxRateUpdatesPerCycle=2, got res=%+v calls=%+v", res, tx.calls)
	}
	if tx.calls[0].args[0] != "20" || tx.calls[0].args[1] != "125" || tx.calls[1].args[0] != "21" || tx.calls[1].args[1] != "150" {
		t.Fatalf("expected non-herding stagger 20->125, 21->150, got %+v", tx.calls)
	}

	// 2. ECON-11: Multi-batch liquidation refreshes oracle bundle when bundle age exceeds 15s.
	liqRPC := &fakeRPC{
		status:   gno.StatusInfo{ChainID: "onyx-1", BlockHeight: 601, BlockTime: now},
		branches: []store.BranchOverview{{BranchID: "ugnot", CollateralDecimals: 6, OracleFeedID: "GNOT/USD", MCRBps: 15000}},
		vaults: map[string][]store.VaultView{
			"ugnot": {
				{ID: 1, BranchID: "ugnot", Collateral: 1_100_000_000, PrincipalDebt: 1_000_000_000, TotalDebtAusd: 1_000_000_000},
				{ID: 2, BranchID: "ugnot", Collateral: 1_200_000_000, PrincipalDebt: 1_000_000_000, TotalDebtAusd: 1_000_000_000},
				{ID: 3, BranchID: "ugnot", Collateral: 1_300_000_000, PrincipalDebt: 1_000_000_000, TotalDebtAusd: 1_000_000_000},
			},
		},
	}
	// MedianTimestamp is 20s older than now (> 15s), triggering oracle re-fetch on second chunk!
	ora2 := &fakeOracle{
		bundles: map[string]oracle.PriceBundle{
			"GNOT/USD": {FeedID: "GNOT/USD", Decimals: 8, MedianPrice: 100_000_000, MedianTimestamp: now.Unix() - 20, QuorumMet: true, PackedObservations: "obs-aged"},
		},
	}
	tx2 := &fakeTx{}
	svcLiq := NewService(Config{EngineRealm: testEngine, MaxBatchSize: 2, Now: func() time.Time { return now }}, liqRPC, ora2, tx2)
	if _, err := svcLiq.StepWithResult(context.Background()); err != nil {
		t.Fatal(err)
	}
	if ora2.calls["GNOT/USD"] < 2 {
		t.Fatalf("expected oracle refresh on multi-batch liquidation when age > 15s, calls=%d", ora2.calls["GNOT/USD"])
	}
	if DefaultMaxBatch := NewService(Config{EngineRealm: testEngine}, liqRPC, ora2, tx2).cfg.MaxBatchSize; DefaultMaxBatch != 5 {
		t.Fatalf("expected default MaxBatchSize == 5, got %d", DefaultMaxBatch)
	}
}
