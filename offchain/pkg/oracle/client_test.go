package oracle

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

const now = int64(1_765_000_000)

func fixedNow() time.Time { return time.Unix(now, 0) }

func bundleJSON(feed string, price uint64, ts int64, decimals int, quorum bool, packed string) string {
	q := "false"
	if quorum {
		q = "true"
	}
	return `{"feed_id":"` + feed + `","decimals":` + itoa(int64(decimals)) + `,"median_price":` + itoa(int64(price)) +
		`,"median_timestamp":` + itoa(ts) + `,"signer_count":3,"threshold":3,"quorum_met":` + q +
		`,"packed_observations":"` + packed + `"}`
}

func itoa(v int64) string {
	if v == 0 {
		return "0"
	}
	neg := v < 0
	if neg {
		v = -v
	}
	var b []byte
	for v > 0 {
		b = append([]byte{byte('0' + v%10)}, b...)
		v /= 10
	}
	if neg {
		b = append([]byte{'-'}, b...)
	}
	return string(b)
}

func TestFetchPriceFailoverAndValidation(t *testing.T) {
	var downHits atomic.Int32
	down := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		downHits.Add(1)
		http.Error(w, "upstream down", http.StatusBadGateway)
	}))
	defer down.Close()
	// Returns decimals=6 for GNOT (must be rejected: GNO-L6) and stale ETH.
	badData := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.EscapedPath() {
		case "/api/pull/v1/prices/GNOT%2FUSD":
			_, _ = w.Write([]byte(bundleJSON("GNOT/USD", 410_000, now-2, 6, true, "bad-dec")))
		case "/api/pull/v1/prices/ETH%2FUSD":
			_, _ = w.Write([]byte(bundleJSON("ETH/USD", 300_000_000_000, now-600, 8, true, "stale")))
		case "/api/pull/v1/prices/USDC%2FUSD":
			_, _ = w.Write([]byte(bundleJSON("BTC/USD", 100_000_000, now, 8, true, "wrong-feed")))
		default:
			http.NotFound(w, r)
		}
	}))
	defer badData.Close()
	good := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("fresh") != "1" {
			http.Error(w, "fresh flag missing", http.StatusBadRequest)
			return
		}
		switch r.URL.EscapedPath() {
		case "/api/pull/v1/prices/GNOT%2FUSD":
			_, _ = w.Write([]byte(bundleJSON("GNOT/USD", 412_345, now-1, 8, true, "gnot-obs")))
		case "/api/pull/v1/prices/ETH%2FUSD":
			_, _ = w.Write([]byte(bundleJSON("ETH/USD", 301_000_000_000, now-3, 8, true, "eth-obs")))
		case "/api/pull/v1/prices/USDC%2FUSD":
			_, _ = w.Write([]byte(bundleJSON("USDC/USD", 99_990_000, now-3, 8, true, "usdc-obs")))
		case "/api/pull/v1/prices":
			_, _ = w.Write([]byte(`{"chain_id":"onyx-1","realm_path":"r","feeds":[` +
				bundleJSON("GNOT/USD", 412_345, now-1, 8, true, "g") + `,` +
				bundleJSON("ATOM/USD", 0, now, 8, true, "zero-price") + `,` +
				bundleJSON("BTC/USD", 1, now, 8, false, "no-quorum") + `,` +
				bundleJSON("usdc/usd", 100_000_000, now, 8, true, "u") + `]}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer good.Close()

	cli, err := NewClient(Config{
		PullURLs:    []string{down.URL + "/api/pull/", badData.URL + "/api/pull", good.URL + "/api/pull"},
		MaxPriceAge: 60 * time.Second,
		Fresh:       true,
		Now:         fixedNow,
	})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	for feed, wantPacked := range map[string]string{"GNOT/USD": "gnot-obs", "ETH/USD": "eth-obs", "USDC/USD": "usdc-obs"} {
		b, err := cli.FetchPrice(ctx, feed)
		if err != nil || b.PackedObservations != wantPacked {
			t.Fatalf("%s: %+v err=%v", feed, b, err)
		}
	}
	if downHits.Load() != 3 {
		t.Fatalf("down endpoint should be tried first each time, hits=%d", downHits.Load())
	}
	all, err := cli.FetchAllPrices(ctx)
	if err != nil || len(all) != 2 || all["GNOT/USD"].PackedObservations != "g" || all["USDC/USD"].PackedObservations != "u" {
		t.Fatalf("FetchAllPrices %+v err=%v", all, err)
	}
	batch, err := cli.FetchPackedBatch(ctx, []string{"GNOT/USD", "USDC/USD"})
	if err != nil || len(batch) != 2 || batch[0] != "gnot-obs" || batch[1] != "usdc-obs" {
		t.Fatalf("batch %v err=%v", batch, err)
	}
	if _, err := cli.FetchPrice(ctx, "DOGE/USD"); err == nil {
		t.Fatal("unknown feed must fail")
	}
	if _, err := cli.FetchPrice(ctx, " "); !errors.Is(err, ErrInvalidBundle) {
		t.Fatalf("empty feed: %v", err)
	}
}

func TestPriceBundleValidate(t *testing.T) {
	base := PriceBundle{FeedID: "GNOT/USD", Decimals: 8, MedianPrice: 1, MedianTimestamp: 1, SignerCount: 3, Threshold: 3, QuorumMet: true, PackedObservations: "x"}
	if err := base.Validate(); err != nil {
		t.Fatal(err)
	}
	mut := []func(*PriceBundle){
		func(b *PriceBundle) { b.FeedID = "" },
		func(b *PriceBundle) { b.QuorumMet = false },
		func(b *PriceBundle) { b.PackedObservations = " " },
		func(b *PriceBundle) { b.Decimals = 18 },
		func(b *PriceBundle) { b.MedianPrice = 0 },
		func(b *PriceBundle) { b.MedianTimestamp = 0 },
		func(b *PriceBundle) { b.SignerCount = 2 },
	}
	for i, m := range mut {
		b := base
		m(&b)
		if err := b.Validate(); !errors.Is(err, ErrInvalidBundle) {
			t.Fatalf("mutation %d accepted", i)
		}
	}
}

const porReservesJSON = `{"reserves":[
 {"reserve_id":"WETH_BRIDGE","asset_symbol":"wETH","custodian":"Union-ZK-IBC-Demo","asset_type":"BRIDGED","decimals":6,
  "reserves_scaled":920000000000,"liabilities_scaled":1000000000000,"nav_scaled":0,"backing_ratio_bps":10000,
  "timestamp":1765000000,"threshold":3,"signer_count":3,"quorum_met":true,"packed_attestations":"a|b|c|d|e|f"},
 {"reserve_id":"IBCUSDC_BRIDGE","asset_symbol":"ibcUSDC","custodian":"Union-ZK-IBC-Demo","asset_type":"BRIDGED","decimals":6,
  "reserves_scaled":1000000000000,"liabilities_scaled":1000000000000,"backing_ratio_bps":10000,
  "timestamp":1764999990,"threshold":3,"signer_count":3,"quorum_met":true,"packed_attestations":"p"},
 {"reserve_id":"BROKEN","quorum_met":false,"packed_attestations":"","timestamp":0}
]}`

func TestFetchReservesFailoverAndHealth(t *testing.T) {
	down := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "nope", http.StatusServiceUnavailable)
	}))
	defer down.Close()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.EscapedPath() {
		case "/api/por/v1/reserves":
			_, _ = w.Write([]byte(porReservesJSON))
		case "/api/por/v1/reserves/IBCUSDC_BRIDGE":
			_, _ = w.Write([]byte(`{"reserve_id":"IBCUSDC_BRIDGE","reserves_scaled":5,"liabilities_scaled":5,"timestamp":1764999990,"threshold":3,"signer_count":3,"quorum_met":true,"packed_attestations":"p"}`))
		case "/api/por/v1/reserves/WETH_BRIDGE":
			_, _ = w.Write([]byte(`{"reserve_id":"OTHER","quorum_met":true,"packed_attestations":"p","timestamp":1}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()
	cli, err := NewClient(Config{PoRURLs: []string{down.URL + "/api/por", srv.URL + "/api/por"}, Now: fixedNow})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	all, err := cli.FetchReserves(ctx)
	if err != nil || len(all) != 2 {
		t.Fatalf("reserves %+v err=%v", all, err)
	}
	weth := all["WETH_BRIDGE"]
	// Bridge exploit demo: self-reported 10000 bps is ignored; recomputed 9200 < 10000 trips.
	if ok, reason := weth.Health(10_000, 300, fixedNow()); ok || reason != "undercollateralized_circuit_breaker" {
		t.Fatalf("weth health %v %s", ok, reason)
	}
	if ok, reason := all["IBCUSDC_BRIDGE"].Health(10_000, 300, fixedNow()); !ok || reason != "ok" {
		t.Fatalf("usdc health %v %s", ok, reason)
	}
	if ok, reason := all["IBCUSDC_BRIDGE"].Health(10_000, 5, fixedNow()); ok || reason != "attestation_expired" {
		t.Fatalf("expiry %v %s", ok, reason)
	}
	if r, err := cli.FetchReserve(ctx, "IBCUSDC_BRIDGE"); err != nil || r.PackedAttestations != "p" {
		t.Fatalf("reserve %+v err=%v", r, err)
	}
	if _, err := cli.FetchReserve(ctx, "WETH_BRIDGE"); err == nil {
		t.Fatal("mismatched reserve id must be rejected")
	}
	if _, err := cli.FetchPrice(ctx, "GNOT/USD"); !errors.Is(err, ErrNoEndpoints) {
		t.Fatalf("no pull endpoints: %v", err)
	}
	if ComputeBackingRatioBps(1, 0) != 10_000 || ComputeBackingRatioBps(^uint64(0), 1) != ^uint64(0) || ComputeBackingRatioBps(92, 100) != 9_200 {
		t.Fatal("ComputeBackingRatioBps")
	}
}

func TestParsePoRRealmJSONAndGuard(t *testing.T) {
	doc := `{"chain_id":"onyx-1","block_height":100,"block_time":1765000000,"threshold":3,"signer_count":4,"reserves":[` +
		`{"reserve_id":"WETH_BRIDGE","asset_symbol":"wETH","custodian":"c","asset_type":"BRIDGED","decimals":6,"min_backing_bps":10000,"max_age_sec":300,"mint_cap_scaled":0,"manual_paused":false,"auto_paused":true,"mint_allowed":false,"has_attestation":true,"reserves_scaled":92,"liabilities_scaled":100,"nav_scaled":0,"backing_ratio_bps":9200,"timestamp":1764999990,"block_height":99,"round_id":2,"signer_count":3},` +
		`{"reserve_id":"IBCUSDC_BRIDGE","asset_symbol":"ibcUSDC","custodian":"c","asset_type":"BRIDGED","decimals":6,"min_backing_bps":10000,"max_age_sec":300,"mint_cap_scaled":0,"manual_paused":false,"auto_paused":false,"mint_allowed":true,"has_attestation":true,"reserves_scaled":100,"liabilities_scaled":100,"nav_scaled":0,"backing_ratio_bps":10000,"timestamp":1764999990,"block_height":99,"round_id":1,"signer_count":3},` +
		`{"reserve_id":"OLD","min_backing_bps":10000,"max_age_sec":5,"has_attestation":true,"backing_ratio_bps":10000,"timestamp":1764999000},` +
		`{"reserve_id":"PAUSED","manual_paused":true},{"reserve_id":"FRESH","has_attestation":false},` +
		`{"reserve_id":"LOW_RATIO","min_backing_bps":10000,"max_age_sec":300,"has_attestation":true,"reserves_scaled":95,"liabilities_scaled":100,"backing_ratio_bps":9500,"timestamp":1764999990},` +
		`{"reserve_id":"BREACH_RECOMPUTE","min_backing_bps":10000,"max_age_sec":300,"has_attestation":true,"reserves_scaled":95,"liabilities_scaled":100,"backing_ratio_bps":10000,"timestamp":1764999990},` +
		`{"reserve_id":"BREACH_OVERFLOW","min_backing_bps":10000,"max_age_sec":300,"has_attestation":true,"reserves_scaled":18446744073709551615,"liabilities_scaled":1,"backing_ratio_bps":10000,"timestamp":1764999990},` +
		`{"reserve_id":"OVER_CAP","min_backing_bps":10000,"max_age_sec":300,"mint_cap_scaled":50,"has_attestation":true,"reserves_scaled":100,"liabilities_scaled":100,"backing_ratio_bps":10000,"timestamp":1764999990}]}`
	st, err := ParsePoRRealmJSON(doc)
	if err != nil || st.ChainID != "onyx-1" || len(st.Reserves) != 9 {
		t.Fatalf("parse %+v err=%v", st, err)
	}
	cases := map[string]struct {
		ok     bool
		reason string
	}{
		"WETH_BRIDGE":      {false, "undercollateralized_circuit_breaker"},
		"IBCUSDC_BRIDGE":   {true, "ok"},
		"OLD":              {false, "attestation_expired"},
		"PAUSED":           {false, "manual_pause_active"},
		"FRESH":            {false, "no_reserve_attestation"},
		"MISSING":          {false, "reserve_not_configured"},
		"LOW_RATIO":        {false, "backing_below_minimum_bps"},
		"BREACH_RECOMPUTE": {false, "mint_breaches_backing_ratio"},
		"BREACH_OVERFLOW":  {false, "mint_breaches_backing_ratio"},
		"OVER_CAP":         {false, "exceeds_mint_cap"},
	}
	for id, want := range cases {
		if ok, reason := st.AssertBridgeHealthy(id); ok != want.ok || reason != want.reason {
			t.Fatalf("%s: got (%v, %q) want (%v, %q)", id, ok, reason, want.ok, want.reason)
		}
	}
	if _, err := ParsePoRRealmJSON("{"); err == nil {
		t.Fatal("bad json must error")
	}
}

func TestClientConfigAndLimits(t *testing.T) {
	if _, err := NewClient(Config{}); !errors.Is(err, ErrNoEndpoints) {
		t.Fatal("empty config must fail")
	}
	if _, err := NewClient(Config{PullURLs: []string{"/api/pull"}}); err == nil {
		t.Fatal("relative URL must be rejected")
	}
	if got := SplitURLs(" https://a/ ,https://b,, https://a"); len(got) != 2 || got[0] != "https://a" || got[1] != "https://b" {
		t.Fatalf("SplitURLs %v", got)
	}
	if NewDefaultClient() == nil {
		t.Fatal("default client")
	}
	huge := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"feed_id":"` + strings.Repeat("A", maxBodyBytes) + `"}`))
	}))
	defer huge.Close()
	cli, _ := NewClient(Config{PullURLs: []string{huge.URL}})
	if _, err := cli.FetchPrice(context.Background(), "GNOT/USD"); err == nil || !strings.Contains(err.Error(), "exceeds") {
		t.Fatalf("oversized body must be rejected: %v", err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := cli.FetchPrice(ctx, "GNOT/USD"); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled ctx: %v", err)
	}
}
