package store

import (
	"os"
	"path/filepath"
	"sync"
	"testing"
)

func TestFileStorePersistenceReplayAndDedup(t *testing.T) {
	dir := t.TempDir()
	fs, err := NewFileStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	if err := fs.SetBranches([]BranchOverview{
		{BranchID: "weth", Symbol: "wETH", MCRBps: 12500},
		{BranchID: "ugnot", Symbol: "GNOT", MCRBps: 15000},
	}); err != nil {
		t.Fatal(err)
	}
	if err := fs.SetVaults([]VaultView{
		{ID: 2, BranchID: "ugnot", Owner: "g1owner2", AnnualRateBps: 450},
		{ID: 1, BranchID: "ugnot", Owner: "g1owner1", AnnualRateBps: 300},
	}); err != nil {
		t.Fatal(err)
	}
	if err := fs.SetRateCurve("ugnot", []RedemptionQueueBand{
		{RateBps: 450, DebtAusd: 200_000_000, VaultCount: 1},
		{RateBps: 300, DebtAusd: 100_000_000, VaultCount: 1},
	}); err != nil {
		t.Fatal(err)
	}
	if err := fs.SetStabilityPools([]SPPoolView{{BranchID: "ugnot", TotalDeposits: 500_000_000, P: "1000000000000000000"}}); err != nil {
		t.Fatal(err)
	}
	if err := fs.SetPSM(PSMState{TotalMintedAusd: 100_000_000, Assets: []PSMAssetView{{AssetID: "ibcUSDC", MinFeedUsd8: 98_500_000}}}); err != nil {
		t.Fatal(err)
	}
	if err := fs.SetPoRHealth([]PoRHealthView{{ReserveID: "WETH_BRIDGE", Healthy: true, Reason: "ok", BackingRatioBps: 10000}}); err != nil {
		t.Fatal(err)
	}
	if err := fs.SetSolvency(SolvencySnapshot{ChainID: "onyx-1", BlockHeight: 42, Healthy: true, Invariants: InvariantStatus{AllOK: true}}); err != nil {
		t.Fatal(err)
	}
	if err := fs.SetLastHeight(42); err != nil {
		t.Fatal(err)
	}

	ev := IndexedEvent{BlockHeight: 42, EventIndex: 0, Type: "VaultOpened", PkgPath: "gno.land/r/test/ausd/cdp_engine", Attrs: map[string]string{"vault_id": "1"}, Timestamp: 1700000000}
	added, err := fs.AppendEvents([]IndexedEvent{ev, ev})
	if err != nil || added != 1 {
		t.Fatalf("expected 1 deduped event, got %d err=%v", added, err)
	}
	// Duplicate call across batches is ignored.
	added, err = fs.AppendEvents([]IndexedEvent{ev})
	if err != nil || added != 0 {
		t.Fatalf("expected 0 duplicate events, got %d err=%v", added, err)
	}

	// Re-open from disk and verify everything survived in deterministic sorted order.
	reopened, err := NewFileStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	if reopened.LastHeight() != 42 {
		t.Fatalf("lastHeight=%d want 42", reopened.LastHeight())
	}
	branches := reopened.Branches()
	if len(branches) != 2 || branches[0].BranchID != "ugnot" || branches[1].BranchID != "weth" {
		t.Fatalf("unexpected branches: %+v", branches)
	}
	vaults := reopened.Vaults("ugnot", "g1owner1", 10)
	if len(vaults) != 1 || vaults[0].ID != 1 {
		t.Fatalf("unexpected filtered vaults: %+v", vaults)
	}
	rc := reopened.RateCurve("ugnot")["ugnot"]
	if len(rc) != 2 || rc[0].RateBps != 300 || rc[1].RateBps != 450 {
		t.Fatalf("rate curve not sorted: %+v", rc)
	}
	if len(reopened.StabilityPools("ugnot")) != 1 || reopened.PSM().TotalMintedAusd != 100_000_000 {
		t.Fatal("SP or PSM lost across reload")
	}
	if len(reopened.PoRHealth()) != 1 || reopened.Solvency() == nil || !reopened.Solvency().Healthy {
		t.Fatal("PoR or Solvency lost across reload")
	}
	if evs := reopened.Events("VaultOpened", "gno.land/r/test/ausd/cdp_engine", 10); len(evs) != 1 || evs[0].Attrs["vault_id"] != "1" {
		t.Fatalf("events lost across reload: %+v", evs)
	}

	// Corrupt snapshot.json must surface error instead of silently discarding data.
	if err := os.WriteFile(filepath.Join(dir, "snapshot.json"), []byte("{bad-json"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := NewFileStore(dir); err == nil {
		t.Fatal("expected error loading corrupted snapshot.json")
	}
}

func TestStoreConcurrencyAndEmptySlices(t *testing.T) {
	st := NewMemoryStore()
	if st.Branches() == nil || st.Vaults("", "", 0) == nil || st.StabilityPools("") == nil || st.PoRHealth() == nil || st.Events("", "", 0) == nil || st.PSM().Assets == nil {
		t.Fatal("empty getters must return non-nil slices for clean JSON [] serialization")
	}
	if _, err := NewFileStore("   "); err == nil {
		t.Fatal("empty dir must fail")
	}
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func(id int) {
			defer wg.Done()
			for j := 0; j < 25; j++ {
				_ = st.SetBranches([]BranchOverview{{BranchID: "ugnot"}})
				_, _ = st.AppendEvents([]IndexedEvent{{BlockHeight: int64(j + 1), EventIndex: id, Type: "T", PkgPath: "gno.land/r/test/ausd/cdp_engine"}})
				_ = st.Snapshot()
				_ = st.Events("", "", 10)
			}
		}(i)
	}
	wg.Wait()
	if len(st.Events("", "", 500)) != 200 {
		t.Fatalf("expected 200 distinct concurrent events, got %d", len(st.Events("", "", 500)))
	}
}
