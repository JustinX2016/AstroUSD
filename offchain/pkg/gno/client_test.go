package gno

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

const testRealm = "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd/cdp_engine"

func abciResult(data string) string {
	v := base64.StdEncoding.EncodeToString([]byte(data))
	return `{"result":{"response":{"ResponseBase":{"Data":"` + v + `"}}}}`
}

func TestClientFailoverQEvalRenderAndEvents(t *testing.T) {
	var calls atomic.Int32
	var lastQuery atomic.Value
	bad := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "upstream down", http.StatusServiceUnavailable)
	}))
	defer bad.Close()
	good := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		var req struct {
			Method string         `json:"method"`
			Params map[string]any `json:"params"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		switch req.Method {
		case "status":
			_, _ = w.Write([]byte(`{"result":{"node_info":{"network":"onyx-1"},"sync_info":{"latest_block_height":"1772956","latest_block_time":"2026-12-11T03:00:00Z"}}}`))
		case "abci_query":
			raw, _ := base64.StdEncoding.DecodeString(req.Params["data"].(string))
			lastQuery.Store(req.Params["path"].(string) + "|" + string(raw))
			switch req.Params["path"] {
			case "vm/qeval":
				if strings.HasSuffix(string(raw), "TotalSupply()") {
					_, _ = w.Write([]byte(abciResult("(1000000 uint64)")))
					return
				}
				_, _ = w.Write([]byte(abciResult(`("{\"tcr_bps\":17500,\"ok\":true}" string)`)))
			case "vm/qrender":
				_, _ = w.Write([]byte(abciResult("# aUSD CDP Engine")))
			}
		case "block_results":
			_, _ = w.Write([]byte(`{"result":{"results":{"deliver_tx":[{"ResponseBase":{"Error":{"msg":"panic"},"Events":[{"type":"VaultLiquidated","pkg_path":"` + testRealm + `"}]}},{"ResponseBase":{"Events":[{"type":"VaultLiquidated","pkg_path":"` + testRealm + `","attrs":[{"key":"vault_id","value":"7"}]},{"type":"Spoof","pkg_path":"gno.land/r/evil"}]}}]}}}`))
		}
	}))
	defer good.Close()

	cli, err := NewClient([]string{bad.URL, good.URL + "/", good.URL}, 2*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	if len(cli.Endpoints()) != 2 {
		t.Fatalf("endpoints not de-duplicated: %v", cli.Endpoints())
	}
	ctx := context.Background()
	st, err := cli.Status(ctx)
	if err != nil || st.ChainID != "onyx-1" || st.BlockHeight != 1772956 {
		t.Fatalf("status %+v err=%v", st, err)
	}
	var view struct {
		TCR uint64 `json:"tcr_bps"`
		OK  bool   `json:"ok"`
	}
	if err := cli.QEvalJSON(ctx, testRealm+".ExportBranchJSON(\"ugnot\")", &view); err != nil || view.TCR != 17500 || !view.OK {
		t.Fatalf("qeval json %+v err=%v", view, err)
	}
	raw, err := cli.QEvalPkg(ctx, testRealm, "TotalSupply()")
	if err != nil {
		t.Fatal(err)
	}
	if n, err := ParseGnoUint64(raw); err != nil || n != 1_000_000 {
		t.Fatalf("ParseGnoUint64(%q) = %d %v", raw, n, err)
	}
	md, err := cli.QRender(ctx, testRealm, "branch/ugnot")
	if err != nil || md != "# aUSD CDP Engine" || lastQuery.Load().(string) != "vm/qrender|"+testRealm+":branch/ugnot" {
		t.Fatalf("qrender %q err=%v last=%v", md, err, lastQuery.Load())
	}
	evs, err := cli.BlockEvents(ctx, 1772956)
	if err != nil || len(evs) != 2 {
		t.Fatalf("events %+v err=%v", evs, err)
	}
	mine := FilterEvents(evs, testRealm)
	if len(mine) != 1 || mine[0].Attrs["vault_id"] != "7" {
		t.Fatalf("filtered events %+v", mine)
	}
	if FilterEvents([]GnoEvent{{Type: "X"}}, "") != nil {
		t.Fatal("empty pkg path must never match")
	}
	if _, err := cli.BlockEvents(ctx, 0); err == nil {
		t.Fatal("height 0 must be rejected")
	}
	if _, err := cli.QEvalPkg(ctx, "-evil", "X()"); !errors.Is(err, ErrUnsafeArgument) {
		t.Fatalf("expected pkgpath rejection, got %v", err)
	}
	if calls.Load() != 5 {
		t.Fatalf("expected 5 calls on good endpoint, got %d", calls.Load())
	}
}

func TestClientStickyCooldownAndDeterministicErrors(t *testing.T) {
	var firstHits, secondHits atomic.Int32
	var mode atomic.Int32 // 0=400, 1=rpc error, 2=429, 3=bad time, 4=bad json
	first := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		firstHits.Add(1)
		switch mode.Load() {
		case 0:
			http.Error(w, "bad request", http.StatusBadRequest)
		case 1:
			_, _ = w.Write([]byte(`{"error":{"code":-32000,"message":"vm panic","data":"boom"}}`))
		case 2:
			http.Error(w, "rate limited", http.StatusTooManyRequests)
		case 3:
			_, _ = w.Write([]byte(`{"result":{"node_info":{"network":"onyx-1"},"sync_info":{"latest_block_height":"10","latest_block_time":"not-a-time"}}}`))
		case 4:
			_, _ = w.Write([]byte(`<html>proxy error</html>`))
		}
	}))
	defer first.Close()
	second := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		secondHits.Add(1)
		_, _ = w.Write([]byte(`{"result":{"node_info":{"network":"onyx-1"},"sync_info":{"latest_block_height":"11","latest_block_time":"2026-12-11T04:00:00Z"}}}`))
	}))
	defer second.Close()

	cli, err := NewClient([]string{first.URL, second.URL}, 2*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	for _, m := range []int32{0, 1, 3} {
		mode.Store(m)
		if _, err := cli.Status(ctx); err == nil {
			t.Fatalf("mode %d: expected error", m)
		}
		if secondHits.Load() != 0 {
			t.Fatalf("mode %d must not fail over", m)
		}
	}
	mode.Store(2)
	if st, err := cli.Status(ctx); err != nil || st.BlockHeight != 11 {
		t.Fatalf("429 failover: %+v %v", st, err)
	}
	if order := cli.candidateOrder(time.Now()); len(order) != 2 || order[0] != 1 || order[1] != 0 {
		t.Fatalf("expected [1 0], got %v", order)
	}
	hits := firstHits.Load()
	for i := 0; i < 3; i++ {
		if _, err := cli.Status(ctx); err != nil {
			t.Fatal(err)
		}
	}
	if firstHits.Load() != hits {
		t.Fatal("cooled endpoint must be skipped while a healthy one exists")
	}
	// Undecodable body fails over too.
	cli2, _ := NewClient([]string{first.URL, second.URL}, 2*time.Second)
	mode.Store(4)
	if st, err := cli2.Status(ctx); err != nil || st.BlockHeight != 11 {
		t.Fatalf("decode failover: %+v %v", st, err)
	}
	if _, err := NewClient([]string{"ftp://x"}, 0); err == nil {
		t.Fatal("non-http endpoint must be rejected")
	}
	if _, err := NewClient(nil, 0); err == nil {
		t.Fatal("empty endpoints must be rejected")
	}
}

func TestUnwrapHelpers(t *testing.T) {
	if s, err := UnwrapGnoString(`("a\"b" string)`); err != nil || s != `a"b` {
		t.Fatalf("unwrap string %q %v", s, err)
	}
	if s, _ := UnwrapGnoString(`"x"`); s != "x" {
		t.Fatal("bare quoted string")
	}
	if v, typ, err := UnwrapGnoValue("(true bool)\n(\"ok\" string)"); err != nil || v != "true" || typ != "bool" {
		t.Fatalf("unwrap value %q %q %v", v, typ, err)
	}
	if _, err := ParseGnoUint64(`("1" string)`); err == nil {
		t.Fatal("string must not parse as uint64")
	}
	if _, _, err := UnwrapGnoValue("garbage"); err == nil {
		t.Fatal("garbage must error")
	}
}

// ---- Broadcaster ----------------------------------------------------------------

func newTestBroadcaster(t *testing.T, cfg BroadcasterConfig) *Broadcaster {
	t.Helper()
	if cfg.ChainID == "" {
		cfg.ChainID = "onyx-1"
	}
	if cfg.RetryDelay == 0 {
		cfg.RetryDelay = time.Millisecond
	}
	b, err := NewBroadcaster(cfg)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func TestBroadcasterDryRunAndValidation(t *testing.T) {
	b := newTestBroadcaster(t, BroadcasterConfig{DryRun: true})
	out, err := b.Call(context.Background(), testRealm, "LiquidateBatch", []string{"ugnot", "1,2", "obs"}, "")
	if err != nil || !strings.HasPrefix(out, "dry-run:") {
		t.Fatalf("dry run %q %v", out, err)
	}
	bad := []BroadcasterConfig{
		{KeyName: " --evil"},
		{KeyName: "-home=/tmp/x"},
		{KeyName: "key name"},
		{KeyName: "k", HomeDir: "-remote=evil"},
		{KeyName: "k", GasFee: "-1ugnot"},
		{KeyName: "k", MaxDeposit: "1ugnot -broadcast"},
		{KeyName: "k", Remotes: []string{"-remote=http://evil"}},
		{KeyName: "k", ChainID: "-dev"},
		{KeyName: "k", GnokeyBin: "-c"},
		{KeyName: "k", ChainID: "-", DryRun: false},
	}
	for i, c := range bad {
		if c.ChainID == "" {
			c.ChainID = "onyx-1"
		}
		if _, err := NewBroadcaster(c); !errors.Is(err, ErrUnsafeArgument) {
			t.Fatalf("case %d (%+v): expected ErrUnsafeArgument, got %v", i, c, err)
		}
	}
	if _, err := NewBroadcaster(BroadcasterConfig{KeyName: "keeper"}); err == nil {
		t.Fatal("live broadcaster without chain id must be rejected")
	}
	live := newTestBroadcaster(t, BroadcasterConfig{KeyName: "keeper"})
	live.SetRunner(func(context.Context, string, []string, string) ([]byte, error) {
		t.Fatal("runner must not be invoked for invalid calls")
		return nil, nil
	})
	ctx := context.Background()
	for _, c := range []struct{ pkg, fn, send string }{
		{"-pkgpath", "F", ""},
		{"gno.land/r/x -func=Evil", "F", ""},
		{testRealm, "-func", ""},
		{testRealm, "F(x)", ""},
		{testRealm, "F", "-1ugnot"},
		{testRealm, "F", "100ugnot -broadcast"},
	} {
		if _, err := live.Call(ctx, c.pkg, c.fn, nil, c.send); !errors.Is(err, ErrUnsafeArgument) {
			t.Fatalf("%+v: expected ErrUnsafeArgument, got %v", c, err)
		}
	}
}

func TestBroadcasterArgvHardening(t *testing.T) {
	b := newTestBroadcaster(t, BroadcasterConfig{KeyName: "keeper", Password: "s3cret", HomeDir: "/home/k", Remote: "https://rpc.onyx.testnets.gno.land:443"})
	var gotArgs []string
	var gotStdin string
	b.SetRunner(func(_ context.Context, bin string, args []string, stdin string) ([]byte, error) {
		gotArgs, gotStdin = args, stdin
		return []byte("OK!\nGAS WANTED: 1"), nil
	})
	out, err := b.Call(context.Background(), testRealm, "OpenVaultUgnot", []string{"-5", "--remote=http://evil", "450"}, "1000000ugnot")
	if err != nil || !strings.HasPrefix(out, "OK!") {
		t.Fatalf("call %q %v", out, err)
	}
	joined := strings.Join(gotArgs, " ")
	for _, want := range []string{"-pkgpath=" + testRealm, "-func=OpenVaultUgnot", "-send=1000000ugnot", "-args=-5", "-args=--remote=http://evil", "-remote=https://rpc.onyx.testnets.gno.land:443", "-insecure-password-stdin=true", "-home=/home/k", "-chainid=onyx-1"} {
		if !strings.Contains(joined, want) {
			t.Fatalf("argv missing %q: %v", want, gotArgs)
		}
	}
	if n := len(gotArgs); n < 2 || gotArgs[n-2] != "--" || gotArgs[n-1] != "keeper" {
		t.Fatalf("key name must follow a -- terminator: %v", gotArgs)
	}
	for _, a := range gotArgs[2 : len(gotArgs)-2] {
		if !strings.HasPrefix(a, "-") || !strings.Contains(a, "=") {
			t.Fatalf("every flag must use -flag=value form, got %q", a)
		}
	}
	if strings.Contains(joined, "s3cret") || gotStdin != "s3cret\n" {
		t.Fatal("password must be passed via stdin only")
	}
}

func TestBroadcasterSerializedFailoverAndTimeout(t *testing.T) {
	b := newTestBroadcaster(t, BroadcasterConfig{
		KeyName:        "keeper",
		Remotes:        []string{"https://a.example", "https://b.example"},
		AttemptTimeout: 40 * time.Millisecond,
	})
	var inFlight, maxInFlight atomic.Int32
	var mu sync.Mutex
	var remotes []string
	b.SetRunner(func(ctx context.Context, _ string, args []string, _ string) ([]byte, error) {
		n := inFlight.Add(1)
		defer inFlight.Add(-1)
		for {
			m := maxInFlight.Load()
			if n <= m || maxInFlight.CompareAndSwap(m, n) {
				break
			}
		}
		var remote string
		for _, a := range args {
			if strings.HasPrefix(a, "-remote=") {
				remote = strings.TrimPrefix(a, "-remote=")
			}
		}
		mu.Lock()
		remotes = append(remotes, remote)
		mu.Unlock()
		if remote == "https://a.example" {
			<-ctx.Done() // hang until the per-attempt timeout fires
			return []byte("signal: killed"), ctx.Err()
		}
		time.Sleep(2 * time.Millisecond)
		return []byte("OK!"), nil
	})
	var wg sync.WaitGroup
	errs := make(chan error, 4)
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := b.Call(context.Background(), testRealm, "LiquidateBatch", []string{"ugnot"}, "")
			errs <- err
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatalf("call failed: %v", err)
		}
	}
	if maxInFlight.Load() != 1 {
		t.Fatalf("broadcasts must be serialized, max in flight = %d", maxInFlight.Load())
	}
	mu.Lock()
	defer mu.Unlock()
	if remotes[0] != "https://a.example" || remotes[1] != "https://b.example" {
		t.Fatalf("expected timeout on a then failover to b, got %v", remotes)
	}
	for _, r := range remotes[2:] {
		if r != "https://b.example" {
			t.Fatalf("sticky preferred remote not honored: %v", remotes)
		}
	}

	// Non-transient contract panics are returned immediately without retry.
	var attempts atomic.Int32
	b.SetRunner(func(context.Context, string, []string, string) ([]byte, error) {
		attempts.Add(1)
		return []byte("panic: cdp_engine: ICR below MCR"), errors.New("exit status 1")
	})
	if _, err := b.Call(context.Background(), testRealm, "AdjustVault", nil, ""); err == nil || attempts.Load() != 1 {
		t.Fatalf("expected single non-transient failure, attempts=%d err=%v", attempts.Load(), err)
	}
	// Cancelled parent context aborts.
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := b.Call(ctx, testRealm, "AdjustVault", nil, ""); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled, got %v", err)
	}
}

func TestTransientClassifierAndRemotes(t *testing.T) {
	got := resolveRemotes([]string{" https://cumulo.example/ ", "https://itrocket.example", "https://cumulo.example"}, "https://itrocket.example/")
	if len(got) != 2 || got[0] != "https://cumulo.example" || got[1] != "https://itrocket.example" {
		t.Fatalf("resolveRemotes %v", got)
	}
	if !isTransientBroadcastErr("HTTP 502 Bad Gateway", errors.New("exit status 1")) ||
		!isTransientBroadcastErr("account sequence mismatch", errors.New("exit status 1")) ||
		isTransientBroadcastErr("panic: ausd: unauthorized", errors.New("exit status 1")) ||
		isTransientBroadcastErr("anything", nil) {
		t.Fatal("transient classifier")
	}
}
