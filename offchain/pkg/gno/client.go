// Package gno is a zero-CGO, stdlib-only Gno.land client for aUSD off-chain
// services: Tendermint2 JSON-RPC with sticky endpoint failover (status,
// abci_query vm/qeval + vm/qrender, block_results events) and a serialized,
// injection-hardened gnokey transaction broadcaster (see broadcaster.go).
package gno

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	defaultEndpointCooldown = 60 * time.Second
	defaultRPCTimeout       = 10 * time.Second
	maxRPCResponseBytes     = 4 << 20
)

// Client is a JSON-RPC client over one or more Gno RPC endpoints.
type Client struct {
	endpoints      []string
	httpClient     *http.Client
	mu             sync.Mutex
	preferred      int
	unhealthyUntil []time.Time
	cooldown       time.Duration
}

// NewClient builds a client; endpoints are trimmed, de-duplicated and must be
// absolute http(s) URLs.
func NewClient(endpoints []string, timeout time.Duration) (*Client, error) {
	clean := resolveRemotes(endpoints, "")
	if len(clean) == 0 {
		return nil, errors.New("gno: at least one RPC endpoint required")
	}
	for _, ep := range clean {
		if err := validateHTTPURL(ep); err != nil {
			return nil, err
		}
	}
	if timeout <= 0 {
		timeout = defaultRPCTimeout
	}
	return &Client{
		endpoints:      clean,
		httpClient:     &http.Client{Timeout: timeout},
		unhealthyUntil: make([]time.Time, len(clean)),
		cooldown:       defaultEndpointCooldown,
	}, nil
}

func validateHTTPURL(raw string) error {
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return fmt.Errorf("gno: invalid RPC endpoint %q (want absolute http/https URL)", raw)
	}
	return nil
}

// Endpoints returns the normalized endpoint list.
func (c *Client) Endpoints() []string { return append([]string(nil), c.endpoints...) }

// candidateOrder returns healthy endpoints (starting at the sticky preferred
// one) followed by cooled-down endpoints as last-resort fallbacks.
func (c *Client) candidateOrder(now time.Time) []int {
	c.mu.Lock()
	defer c.mu.Unlock()
	n := len(c.endpoints)
	healthy := make([]int, 0, n)
	cooled := make([]int, 0, n)
	for i := 0; i < n; i++ {
		idx := (c.preferred + i) % n
		if now.Before(c.unhealthyUntil[idx]) {
			cooled = append(cooled, idx)
		} else {
			healthy = append(healthy, idx)
		}
	}
	return append(healthy, cooled...)
}

func (c *Client) markSuccess(idx int) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.unhealthyUntil[idx] = time.Time{}
	c.preferred = idx
}

func (c *Client) markFailure(idx int, now time.Time) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.unhealthyUntil[idx] = now.Add(c.cooldown)
}

type rpcReq struct {
	JSONRPC string `json:"jsonrpc"`
	ID      string `json:"id"`
	Method  string `json:"method"`
	Params  any    `json:"params,omitempty"`
}

type rpcResp struct {
	Result json.RawMessage `json:"result"`
	Error  *struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
		Data    string `json:"data"`
	} `json:"error"`
}

// call performs one JSON-RPC request with failover. Only transport errors,
// HTTP 429/5xx and undecodable bodies fail over (and cool the endpoint down);
// HTTP 4xx and JSON-RPC application errors are deterministic and returned.
func (c *Client) call(ctx context.Context, method string, params any) (json.RawMessage, error) {
	body, err := json.Marshal(rpcReq{JSONRPC: "2.0", ID: "ausd", Method: method, Params: params})
	if err != nil {
		return nil, err
	}
	var lastErr error
	for _, idx := range c.candidateOrder(time.Now()) {
		ep := c.endpoints[idx]
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, ep, bytes.NewReader(body))
		if err != nil {
			return nil, err
		}
		req.Header.Set("Content-Type", "application/json")
		resp, err := c.httpClient.Do(req)
		if err != nil {
			if ctx.Err() != nil {
				return nil, ctx.Err()
			}
			lastErr = err
			c.markFailure(idx, time.Now())
			continue
		}
		raw, readErr := io.ReadAll(io.LimitReader(resp.Body, maxRPCResponseBytes))
		resp.Body.Close()
		if readErr != nil {
			if ctx.Err() != nil {
				return nil, ctx.Err()
			}
			lastErr = readErr
			c.markFailure(idx, time.Now())
			continue
		}
		if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= 500 {
			lastErr = fmt.Errorf("rpc %s HTTP %d: %s", ep, resp.StatusCode, truncate(string(raw), 256))
			c.markFailure(idx, time.Now())
			continue
		}
		if resp.StatusCode >= 400 {
			return nil, fmt.Errorf("rpc %s HTTP %d: %s", ep, resp.StatusCode, truncate(string(raw), 256))
		}
		var out rpcResp
		if err := json.Unmarshal(raw, &out); err != nil {
			lastErr = fmt.Errorf("rpc %s: decode: %w", ep, err)
			c.markFailure(idx, time.Now())
			continue
		}
		if out.Error != nil {
			return nil, fmt.Errorf("rpc error %d: %s %s", out.Error.Code, out.Error.Message, out.Error.Data)
		}
		c.markSuccess(idx)
		return out.Result, nil
	}
	return nil, fmt.Errorf("gno: all RPC endpoints failed: %w", lastErr)
}

func truncate(s string, n int) string {
	s = strings.TrimSpace(s)
	if len(s) <= n {
		return s
	}
	return s[:n] + "..."
}

// StatusInfo is the subset of /status used by keepers and indexers.
type StatusInfo struct {
	ChainID     string
	BlockHeight int64
	BlockTime   time.Time
}

// Status returns the chain ID and latest block height/time.
func (c *Client) Status(ctx context.Context) (StatusInfo, error) {
	raw, err := c.call(ctx, "status", map[string]any{})
	if err != nil {
		return StatusInfo{}, err
	}
	var res struct {
		NodeInfo struct {
			Network string `json:"network"`
		} `json:"node_info"`
		SyncInfo struct {
			LatestBlockHeight string `json:"latest_block_height"`
			LatestBlockTime   string `json:"latest_block_time"`
		} `json:"sync_info"`
	}
	if err := json.Unmarshal(raw, &res); err != nil {
		return StatusInfo{}, err
	}
	h, err := strconv.ParseInt(res.SyncInfo.LatestBlockHeight, 10, 64)
	if err != nil {
		return StatusInfo{}, fmt.Errorf("gno: invalid latest_block_height %q: %w", res.SyncInfo.LatestBlockHeight, err)
	}
	t, err := time.Parse(time.RFC3339Nano, res.SyncInfo.LatestBlockTime)
	if err != nil {
		return StatusInfo{}, fmt.Errorf("gno: invalid latest_block_time %q: %w", res.SyncInfo.LatestBlockTime, err)
	}
	return StatusInfo{ChainID: res.NodeInfo.Network, BlockHeight: h, BlockTime: t}, nil
}

// ABCIQuery runs abci_query at path with raw data and returns the decoded
// ResponseBase.Data bytes.
func (c *Client) ABCIQuery(ctx context.Context, path string, data []byte) ([]byte, error) {
	raw, err := c.call(ctx, "abci_query", map[string]any{
		"path": path,
		"data": base64.StdEncoding.EncodeToString(data),
	})
	if err != nil {
		return nil, err
	}
	var res struct {
		Response struct {
			ResponseBase struct {
				Data  string `json:"Data"`
				Error any    `json:"Error"`
				Log   string `json:"Log"`
			} `json:"ResponseBase"`
		} `json:"response"`
	}
	if err := json.Unmarshal(raw, &res); err != nil {
		return nil, err
	}
	if res.Response.ResponseBase.Error != nil {
		return nil, fmt.Errorf("%s error: %v %s", path, res.Response.ResponseBase.Error, res.Response.ResponseBase.Log)
	}
	return base64.StdEncoding.DecodeString(res.Response.ResponseBase.Data)
}

// QEval executes a read-only vm/qeval expression ("<pkgpath>.<Expr>") and
// returns Gno's raw formatted output.
func (c *Client) QEval(ctx context.Context, expr string) (string, error) {
	out, err := c.ABCIQuery(ctx, "vm/qeval", []byte(expr))
	if err != nil {
		return "", err
	}
	return string(out), nil
}

// QEvalPkg evaluates expr inside pkgPath (e.g. QEvalPkg(ctx, ".../cdp_engine", "CheckInvariants()")).
func (c *Client) QEvalPkg(ctx context.Context, pkgPath, expr string) (string, error) {
	if err := validatePkgPath(pkgPath); err != nil {
		return "", err
	}
	return c.QEval(ctx, pkgPath+"."+expr)
}

// QEvalJSON evaluates an expression returning a JSON string and decodes it into dst.
func (c *Client) QEvalJSON(ctx context.Context, expr string, dst any) error {
	raw, err := c.QEval(ctx, expr)
	if err != nil {
		return err
	}
	s, err := UnwrapGnoString(raw)
	if err != nil {
		return err
	}
	return json.Unmarshal([]byte(s), dst)
}

// QRender returns the realm's Render(path) markdown via vm/qrender.
func (c *Client) QRender(ctx context.Context, pkgPath, path string) (string, error) {
	if err := validatePkgPath(pkgPath); err != nil {
		return "", err
	}
	out, err := c.ABCIQuery(ctx, "vm/qrender", []byte(pkgPath+":"+path))
	if err != nil {
		return "", err
	}
	return string(out), nil
}

// UnwrapGnoString extracts the string literal from qeval output `("..." string)`.
func UnwrapGnoString(raw string) (string, error) {
	t := strings.TrimSpace(raw)
	if strings.HasPrefix(t, "(") && strings.HasSuffix(t, " string)") {
		return strconv.Unquote(strings.TrimSpace(t[1 : len(t)-len(" string)")]))
	}
	if strings.HasPrefix(t, `"`) && strings.HasSuffix(t, `"`) {
		return strconv.Unquote(t)
	}
	return t, nil
}

// UnwrapGnoValue splits qeval output `(<value> <type>)` into value and type.
// Multi-line outputs (multiple return values) yield only the first value.
func UnwrapGnoValue(raw string) (value, typ string, err error) {
	t := strings.TrimSpace(raw)
	if i := strings.IndexByte(t, '\n'); i >= 0 {
		t = strings.TrimSpace(t[:i])
	}
	if !strings.HasPrefix(t, "(") || !strings.HasSuffix(t, ")") {
		return "", "", fmt.Errorf("gno: unexpected qeval output %q", truncate(raw, 64))
	}
	inner := t[1 : len(t)-1]
	sp := strings.LastIndexByte(inner, ' ')
	if sp <= 0 {
		return "", "", fmt.Errorf("gno: unexpected qeval output %q", truncate(raw, 64))
	}
	return inner[:sp], inner[sp+1:], nil
}

// ParseGnoUint64 parses qeval output such as `(123 uint64)`.
func ParseGnoUint64(raw string) (uint64, error) {
	v, typ, err := UnwrapGnoValue(raw)
	if err != nil {
		return 0, err
	}
	switch typ {
	case "uint64", "uint", "uint32", "int", "int64", "int32":
	default:
		return 0, fmt.Errorf("gno: expected integer qeval output, got type %q", typ)
	}
	return strconv.ParseUint(v, 10, 64)
}

// GnoEvent is one emitted chain.Emit event from a successful transaction.
type GnoEvent struct {
	Type    string            `json:"type"`
	PkgPath string            `json:"pkg_path"`
	Attrs   map[string]string `json:"attrs"`
}

// BlockEvents fetches block_results at height and returns events of successful
// DeliverTx results only (failed transactions are skipped to prevent spoofing).
func (c *Client) BlockEvents(ctx context.Context, height int64) ([]GnoEvent, error) {
	if height <= 0 {
		return nil, fmt.Errorf("gno: invalid block height %d", height)
	}
	raw, err := c.call(ctx, "block_results", map[string]any{"height": strconv.FormatInt(height, 10)})
	if err != nil {
		return nil, err
	}
	var res struct {
		Results struct {
			DeliverTx []struct {
				ResponseBase struct {
					Error  any `json:"Error"`
					Events []struct {
						Type    string `json:"type"`
						PkgPath string `json:"pkg_path"`
						Attrs   []struct {
							Key   string `json:"key"`
							Value string `json:"value"`
						} `json:"attrs"`
					} `json:"Events"`
				} `json:"ResponseBase"`
			} `json:"deliver_tx"`
		} `json:"results"`
	}
	if err := json.Unmarshal(raw, &res); err != nil {
		return nil, err
	}
	var out []GnoEvent
	for _, tx := range res.Results.DeliverTx {
		if tx.ResponseBase.Error != nil {
			continue
		}
		for _, ev := range tx.ResponseBase.Events {
			attrs := make(map[string]string, len(ev.Attrs))
			for _, a := range ev.Attrs {
				attrs[a.Key] = a.Value
			}
			out = append(out, GnoEvent{Type: ev.Type, PkgPath: ev.PkgPath, Attrs: attrs})
		}
	}
	return out, nil
}

// FilterEvents keeps events emitted by exactly pkgPath (empty PkgPath never matches).
func FilterEvents(evs []GnoEvent, pkgPath string) []GnoEvent {
	var out []GnoEvent
	for _, ev := range evs {
		if ev.PkgPath != "" && ev.PkgPath == pkgPath {
			out = append(out, ev)
		}
	}
	return out
}
