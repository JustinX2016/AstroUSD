// Package oracle is a zero-CGO, stdlib-only client for the hosted AstroOracle
// HTTP APIs used by aUSD off-chain services:
//
//   - Pull API  (/api/pull): GET {base}/v1/prices[/{feed}] -> M-of-N Ed25519
//     signed price bundles whose packed_observations are passed to
//     oracle_v2.VerifyAndUpdateIfNewer via r/ausd/oracle_adapter;
//   - PoR API   (/api/por):  GET {base}/v1/reserves[/{id}] -> signed reserve
//     attestations (ASTRO_POR_V1) for por_v2 bridge feeds (WETH_BRIDGE, ...).
//
// Every base URL list is tried in order with failover; responses are size
// limited and strictly validated (quorum, packed payload, positive price and
// timestamp, Decimals == 8 per GNO-L6, optional max age).
package oracle

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/bits"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// Hosted AstroOracle defaults.
const (
	DefaultPullURL = "https://www.astroteam.site/api/pull"
	DefaultPoRURL  = "https://www.astroteam.site/api/por"
	// RequiredDecimals is enforced on every price bundle (closes GNO-L6 off-chain).
	RequiredDecimals uint8 = 8
	maxBodyBytes           = 2 << 20
)

// Validation errors.
var (
	ErrNoEndpoints   = errors.New("oracle: no endpoints configured")
	ErrInvalidBundle = errors.New("oracle: invalid price bundle")
	ErrStaleBundle   = errors.New("oracle: stale price bundle")
	ErrInvalidPoR    = errors.New("oracle: invalid PoR bundle")
)

// SignedObservation is one signer's observation inside a price bundle.
type SignedObservation struct {
	Price        uint64 `json:"price"`
	Timestamp    int64  `json:"timestamp"`
	PubKeyHex    string `json:"pub_key_hex"`
	SignatureHex string `json:"signature_hex"`
}

// PriceBundle is returned by GET /v1/prices/{feed} (and inside /v1/prices).
type PriceBundle struct {
	FeedID             string              `json:"feed_id"`
	Decimals           uint8               `json:"decimals"`
	MedianPrice        uint64              `json:"median_price"`
	MedianTimestamp    int64               `json:"median_timestamp"`
	SignerCount        int                 `json:"signer_count"`
	Threshold          int                 `json:"threshold"`
	QuorumMet          bool                `json:"quorum_met"`
	Observations       []SignedObservation `json:"observations,omitempty"`
	PackedObservations string              `json:"packed_observations"`
}

// Validate checks quorum, payload, decimals and positivity.
func (b PriceBundle) Validate() error {
	switch {
	case strings.TrimSpace(b.FeedID) == "":
		return fmt.Errorf("%w: empty feed_id", ErrInvalidBundle)
	case !b.QuorumMet:
		return fmt.Errorf("%w: %s quorum not met", ErrInvalidBundle, b.FeedID)
	case strings.TrimSpace(b.PackedObservations) == "":
		return fmt.Errorf("%w: %s empty packed_observations", ErrInvalidBundle, b.FeedID)
	case b.Decimals != RequiredDecimals:
		return fmt.Errorf("%w: %s decimals %d != %d", ErrInvalidBundle, b.FeedID, b.Decimals, RequiredDecimals)
	case b.MedianPrice == 0:
		return fmt.Errorf("%w: %s zero price", ErrInvalidBundle, b.FeedID)
	case b.MedianTimestamp <= 0:
		return fmt.Errorf("%w: %s non-positive timestamp", ErrInvalidBundle, b.FeedID)
	case b.Threshold > 0 && b.SignerCount < b.Threshold:
		return fmt.Errorf("%w: %s signer_count %d < threshold %d", ErrInvalidBundle, b.FeedID, b.SignerCount, b.Threshold)
	}
	return nil
}

// SignedPoRAttestation is one signer's reserve attestation.
type SignedPoRAttestation struct {
	ReservesScaled    uint64 `json:"reserves_scaled"`
	LiabilitiesScaled uint64 `json:"liabilities_scaled"`
	NavScaled         uint64 `json:"nav_scaled"`
	Timestamp         int64  `json:"timestamp"`
	PubKeyHex         string `json:"pub_key_hex"`
	SignatureHex      string `json:"signature_hex"`
}

// PoRBundle is returned by GET /v1/reserves/{id} (and inside /v1/reserves).
type PoRBundle struct {
	ReserveID          string                 `json:"reserve_id"`
	AssetSymbol        string                 `json:"asset_symbol"`
	Custodian          string                 `json:"custodian"`
	AssetType          string                 `json:"asset_type"`
	Decimals           uint8                  `json:"decimals"`
	Simulated          bool                   `json:"simulated,omitempty"`
	DataSource         string                 `json:"data_source,omitempty"`
	ReservesScaled     uint64                 `json:"reserves_scaled"`
	LiabilitiesScaled  uint64                 `json:"liabilities_scaled"`
	NavScaled          uint64                 `json:"nav_scaled"`
	BackingRatioBps    uint64                 `json:"backing_ratio_bps"`
	Timestamp          int64                  `json:"timestamp"`
	Threshold          int                    `json:"threshold"`
	SignerCount        int                    `json:"signer_count"`
	QuorumMet          bool                   `json:"quorum_met"`
	Attestations       []SignedPoRAttestation `json:"attestations,omitempty"`
	PackedAttestations string                 `json:"packed_attestations"`
}

// Validate checks identity, quorum and payload presence.
func (p PoRBundle) Validate() error {
	switch {
	case strings.TrimSpace(p.ReserveID) == "":
		return fmt.Errorf("%w: empty reserve_id", ErrInvalidPoR)
	case !p.QuorumMet:
		return fmt.Errorf("%w: %s quorum not met", ErrInvalidPoR, p.ReserveID)
	case strings.TrimSpace(p.PackedAttestations) == "":
		return fmt.Errorf("%w: %s empty packed_attestations", ErrInvalidPoR, p.ReserveID)
	case p.Timestamp <= 0:
		return fmt.Errorf("%w: %s non-positive timestamp", ErrInvalidPoR, p.ReserveID)
	case p.Threshold > 0 && p.SignerCount < p.Threshold:
		return fmt.Errorf("%w: %s signer_count %d < threshold %d", ErrInvalidPoR, p.ReserveID, p.SignerCount, p.Threshold)
	}
	return nil
}

// ComputeBackingRatioBps mirrors por_v2: floor(reserves*1e4/liabilities),
// 10000 when liabilities == 0, saturating at MaxUint64.
func ComputeBackingRatioBps(reserves, liabilities uint64) uint64 {
	if liabilities == 0 {
		return 10_000
	}
	hi, lo := bits.Mul64(reserves, 10_000)
	if hi >= liabilities {
		return ^uint64(0)
	}
	q, _ := bits.Div64(hi, lo, liabilities)
	return q
}

// Health evaluates the bundle like por_v2.AssertMintAllowed(id, 0) would for an
// off-chain pre-check: freshness (now - ts <= maxAgeSec) and the backing ratio
// recomputed from reserves/liabilities (not the self-reported field).
func (p PoRBundle) Health(minBackingBps uint64, maxAgeSec int64, now time.Time) (bool, string) {
	if err := p.Validate(); err != nil {
		return false, "no_reserve_attestation"
	}
	if maxAgeSec > 0 && now.Unix()-p.Timestamp > maxAgeSec {
		return false, "attestation_expired"
	}
	if ComputeBackingRatioBps(p.ReservesScaled, p.LiabilitiesScaled) < minBackingBps {
		return false, "undercollateralized_circuit_breaker"
	}
	return true, "ok"
}

// Config configures the client.
type Config struct {
	PullURLs []string      // AstroOracle Pull API bases, e.g. https://www.astroteam.site/api/pull
	PoRURLs  []string      // AstroOracle PoR API bases, e.g. https://www.astroteam.site/api/por
	Timeout  time.Duration // per HTTP request; default 5s
	// MaxPriceAge rejects bundles whose median_timestamp is older than this
	// (and fails over to the next endpoint). 0 disables the check.
	MaxPriceAge time.Duration
	// Fresh appends ?fresh=1 to price requests (bypass aggregator caches).
	Fresh bool
	// Now overrides the clock (tests).
	Now func() time.Time
}

// Client fetches AstroOracle bundles with endpoint failover.
type Client struct {
	pullURLs    []string
	porURLs     []string
	http        *http.Client
	maxPriceAge time.Duration
	fresh       bool
	now         func() time.Time
}

// SplitURLs splits a comma-separated URL list, trimming spaces and trailing slashes.
func SplitURLs(csv string) []string {
	return normalizeURLs(strings.Split(csv, ","))
}

func normalizeURLs(in []string) []string {
	seen := make(map[string]struct{}, len(in))
	out := make([]string, 0, len(in))
	for _, raw := range in {
		u := strings.TrimRight(strings.TrimSpace(raw), "/")
		if u == "" {
			continue
		}
		if _, ok := seen[u]; ok {
			continue
		}
		seen[u] = struct{}{}
		out = append(out, u)
	}
	return out
}

// NewClient validates URLs (absolute http/https) and builds a client.
func NewClient(cfg Config) (*Client, error) {
	c := &Client{
		pullURLs:    normalizeURLs(cfg.PullURLs),
		porURLs:     normalizeURLs(cfg.PoRURLs),
		maxPriceAge: cfg.MaxPriceAge,
		fresh:       cfg.Fresh,
		now:         cfg.Now,
	}
	if len(c.pullURLs) == 0 && len(c.porURLs) == 0 {
		return nil, ErrNoEndpoints
	}
	for _, u := range append(append([]string(nil), c.pullURLs...), c.porURLs...) {
		pu, err := url.Parse(u)
		if err != nil || (pu.Scheme != "http" && pu.Scheme != "https") || pu.Host == "" {
			return nil, fmt.Errorf("oracle: invalid endpoint %q (want absolute http/https URL)", u)
		}
	}
	timeout := cfg.Timeout
	if timeout <= 0 {
		timeout = 5 * time.Second
	}
	c.http = &http.Client{Timeout: timeout}
	if c.now == nil {
		c.now = time.Now
	}
	return c, nil
}

// NewDefaultClient targets the hosted AstroOracle Pull and PoR APIs.
func NewDefaultClient() *Client {
	c, _ := NewClient(Config{PullURLs: []string{DefaultPullURL}, PoRURLs: []string{DefaultPoRURL}, Fresh: true})
	return c
}

func (c *Client) getJSON(ctx context.Context, rawURL string, dst any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/json")
	resp, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxBodyBytes+1))
	if err != nil {
		return err
	}
	if len(body) > maxBodyBytes {
		return fmt.Errorf("oracle: response from %s exceeds %d bytes", rawURL, maxBodyBytes)
	}
	if resp.StatusCode >= 400 {
		msg := strings.TrimSpace(string(body))
		if len(msg) > 256 {
			msg = msg[:256]
		}
		return fmt.Errorf("oracle: %s HTTP %d: %s", rawURL, resp.StatusCode, msg)
	}
	return json.Unmarshal(body, dst)
}

func (c *Client) checkPrice(b PriceBundle) error {
	if err := b.Validate(); err != nil {
		return err
	}
	if c.maxPriceAge > 0 {
		age := c.now().Unix() - b.MedianTimestamp
		if age > int64(c.maxPriceAge/time.Second) {
			return fmt.Errorf("%w: %s age %ds > %s", ErrStaleBundle, b.FeedID, age, c.maxPriceAge)
		}
	}
	return nil
}

func (c *Client) priceQuery() string {
	if c.fresh {
		return "?fresh=1"
	}
	return ""
}

// FetchPrice returns a validated signed bundle for feedID (e.g. "GNOT/USD"),
// failing over across Pull API endpoints on transport, HTTP or validation errors.
func (c *Client) FetchPrice(ctx context.Context, feedID string) (PriceBundle, error) {
	if len(c.pullURLs) == 0 {
		return PriceBundle{}, ErrNoEndpoints
	}
	feedID = strings.TrimSpace(feedID)
	if feedID == "" {
		return PriceBundle{}, fmt.Errorf("%w: empty feed id", ErrInvalidBundle)
	}
	var lastErr error
	for _, base := range c.pullURLs {
		if ctx.Err() != nil {
			return PriceBundle{}, ctx.Err()
		}
		var b PriceBundle
		if err := c.getJSON(ctx, base+"/v1/prices/"+url.PathEscape(feedID)+c.priceQuery(), &b); err != nil {
			lastErr = err
			continue
		}
		if !strings.EqualFold(b.FeedID, feedID) {
			lastErr = fmt.Errorf("%w: %s returned feed %q for %q", ErrInvalidBundle, base, b.FeedID, feedID)
			continue
		}
		if err := c.checkPrice(b); err != nil {
			lastErr = err
			continue
		}
		return b, nil
	}
	return PriceBundle{}, fmt.Errorf("oracle: all pull endpoints failed for %s: %w", feedID, lastErr)
}

// FetchAllPrices returns every valid bundle from the first endpoint that yields
// at least one, keyed by upper-cased feed ID.
func (c *Client) FetchAllPrices(ctx context.Context) (map[string]PriceBundle, error) {
	if len(c.pullURLs) == 0 {
		return nil, ErrNoEndpoints
	}
	var lastErr error
	for _, base := range c.pullURLs {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		var snap struct {
			ChainID   string        `json:"chain_id"`
			RealmPath string        `json:"realm_path"`
			Feeds     []PriceBundle `json:"feeds"`
		}
		if err := c.getJSON(ctx, base+"/v1/prices"+c.priceQuery(), &snap); err != nil {
			lastErr = err
			continue
		}
		out := make(map[string]PriceBundle, len(snap.Feeds))
		for _, b := range snap.Feeds {
			if c.checkPrice(b) == nil {
				out[strings.ToUpper(b.FeedID)] = b
			}
		}
		if len(out) > 0 {
			return out, nil
		}
		lastErr = fmt.Errorf("%w: no valid feeds from %s", ErrInvalidBundle, base)
	}
	return nil, fmt.Errorf("oracle: all pull endpoints failed: %w", lastErr)
}

// FetchPackedBatch fetches each feed and returns their packed observations in
// order (for multi-feed realm calls), failing if any feed is unavailable.
func (c *Client) FetchPackedBatch(ctx context.Context, feedIDs []string) ([]string, error) {
	out := make([]string, 0, len(feedIDs))
	for _, id := range feedIDs {
		b, err := c.FetchPrice(ctx, id)
		if err != nil {
			return nil, err
		}
		out = append(out, b.PackedObservations)
	}
	return out, nil
}

// FetchReserves returns all valid PoR bundles from the first PoR endpoint that
// yields at least one, keyed by reserve ID.
func (c *Client) FetchReserves(ctx context.Context) (map[string]PoRBundle, error) {
	if len(c.porURLs) == 0 {
		return nil, ErrNoEndpoints
	}
	var lastErr error
	for _, base := range c.porURLs {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		var body struct {
			Reserves []PoRBundle `json:"reserves"`
		}
		if err := c.getJSON(ctx, base+"/v1/reserves", &body); err != nil {
			lastErr = err
			continue
		}
		out := make(map[string]PoRBundle, len(body.Reserves))
		for _, r := range body.Reserves {
			if r.Validate() == nil {
				out[r.ReserveID] = r
			}
		}
		if len(out) > 0 {
			return out, nil
		}
		lastErr = fmt.Errorf("%w: no valid reserves from %s", ErrInvalidPoR, base)
	}
	return nil, fmt.Errorf("oracle: all PoR endpoints failed: %w", lastErr)
}

// FetchReserve returns one validated PoR bundle (e.g. "WETH_BRIDGE").
func (c *Client) FetchReserve(ctx context.Context, reserveID string) (PoRBundle, error) {
	if len(c.porURLs) == 0 {
		return PoRBundle{}, ErrNoEndpoints
	}
	reserveID = strings.TrimSpace(reserveID)
	if reserveID == "" {
		return PoRBundle{}, fmt.Errorf("%w: empty reserve id", ErrInvalidPoR)
	}
	var lastErr error
	for _, base := range c.porURLs {
		if ctx.Err() != nil {
			return PoRBundle{}, ctx.Err()
		}
		var r PoRBundle
		if err := c.getJSON(ctx, base+"/v1/reserves/"+url.PathEscape(reserveID), &r); err != nil {
			lastErr = err
			continue
		}
		if r.ReserveID != reserveID {
			lastErr = fmt.Errorf("%w: %s returned reserve %q for %q", ErrInvalidPoR, base, r.ReserveID, reserveID)
			continue
		}
		if err := r.Validate(); err != nil {
			lastErr = err
			continue
		}
		return r, nil
	}
	return PoRBundle{}, fmt.Errorf("oracle: all PoR endpoints failed for %s: %w", reserveID, lastErr)
}

// PoRReserveState is one reserve in por_v2.ExportPoRJSON().
type PoRReserveState struct {
	ReserveID         string `json:"reserve_id"`
	AssetSymbol       string `json:"asset_symbol"`
	Custodian         string `json:"custodian"`
	AssetType         string `json:"asset_type"`
	Decimals          uint8  `json:"decimals"`
	MinBackingBps     uint64 `json:"min_backing_bps"`
	MaxAgeSec         int64  `json:"max_age_sec"`
	MintCapScaled     uint64 `json:"mint_cap_scaled"`
	ManualPaused      bool   `json:"manual_paused"`
	AutoPaused        bool   `json:"auto_paused"`
	MintAllowed       bool   `json:"mint_allowed"`
	HasAttestation    bool   `json:"has_attestation"`
	ReservesScaled    uint64 `json:"reserves_scaled"`
	LiabilitiesScaled uint64 `json:"liabilities_scaled"`
	NavScaled         uint64 `json:"nav_scaled"`
	BackingRatioBps   uint64 `json:"backing_ratio_bps"`
	Timestamp         int64  `json:"timestamp"`
	BlockHeight       int64  `json:"block_height"`
	RoundID           uint64 `json:"round_id"`
	SignerCount       int    `json:"signer_count"`
}

// PoRRealmState is the decoded por_v2.ExportPoRJSON() document.
type PoRRealmState struct {
	ChainID     string            `json:"chain_id"`
	BlockHeight int64             `json:"block_height"`
	BlockTime   int64             `json:"block_time"`
	Threshold   int               `json:"threshold"`
	SignerCount int               `json:"signer_count"`
	Reserves    []PoRReserveState `json:"reserves"`
}

// ParsePoRRealmJSON decodes por_v2.ExportPoRJSON() output (already unwrapped
// from the qeval string literal, e.g. via gno.UnwrapGnoString).
func ParsePoRRealmJSON(s string) (PoRRealmState, error) {
	var st PoRRealmState
	if err := json.Unmarshal([]byte(s), &st); err != nil {
		return PoRRealmState{}, fmt.Errorf("oracle: decode por_v2 export: %w", err)
	}
	return st, nil
}

// Reserve returns the named reserve.
func (s PoRRealmState) Reserve(id string) (PoRReserveState, bool) {
	for _, r := range s.Reserves {
		if r.ReserveID == id {
			return r, true
		}
	}
	return PoRReserveState{}, false
}

// AssertBridgeHealthy mirrors por_v2.AssertMintAllowed(id, 0) using the
// exported snapshot (block_time is the realm's clock), as used by r/ausd/por_guard.
func (s PoRRealmState) AssertBridgeHealthy(id string) (bool, string) {
	r, ok := s.Reserve(id)
	switch {
	case !ok:
		return false, "reserve_not_configured"
	case r.ManualPaused:
		return false, "manual_pause_active"
	case r.AutoPaused:
		return false, "undercollateralized_circuit_breaker"
	case !r.HasAttestation:
		return false, "no_reserve_attestation"
	case s.BlockTime-r.Timestamp > r.MaxAgeSec:
		return false, "attestation_expired"
	case r.BackingRatioBps < r.MinBackingBps:
		return false, "backing_below_minimum_bps"
	}
	if r.LiabilitiesScaled > 0 {
		hi, lo := bits.Mul64(r.ReservesScaled, 10_000)
		if hi >= r.LiabilitiesScaled {
			return false, "mint_breaches_backing_ratio"
		}
		projectedBps, _ := bits.Div64(hi, lo, r.LiabilitiesScaled)
		if projectedBps < r.MinBackingBps {
			return false, "mint_breaches_backing_ratio"
		}
	}
	if r.MintCapScaled > 0 && r.LiabilitiesScaled > r.MintCapScaled {
		return false, "exceeds_mint_cap"
	}
	return true, "ok"
}
