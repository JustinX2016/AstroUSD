package oracle_adapter

import (
	"chain"
	"errors"
	"strings"
	"testing"
	"time"

	"gno.land/p/astrooracle/gnoswap_twap"
	"gno.land/p/astrooracle/types_v2"
	"gno.land/p/ausd/types"
	"gno.land/p/nt/avl/v0"
	"gno.land/r/astrooracle/oracle_v2"
)

// Compile-time check that GnoSwap CLMM TWAP Adapter satisfies TWAPReader.
var _ TWAPReader = (*gnoswap_twap.Adapter)(nil)

const testT0 int64 = 1700000000

var (
	testAdminAddr    = chain.PackageAddress("gno.land/r/test/ausd_adapter_admin")
	testNewAdminAddr = chain.PackageAddress("gno.land/r/test/ausd_adapter_new_admin")
	testGuardianAddr = chain.PackageAddress("gno.land/r/test/ausd_adapter_guardian")
	testUserAddr     = chain.PackageAddress("gno.land/r/test/ausd_adapter_user")
	oracleSeeded     bool
)

func setCtx(caller address, unixSec, height int64) {
	ctx := testing.GetContext()
	ctx.ChainID = "dev"
	ctx.Height = height
	ctx.Time = time.Unix(unixSec, 0)
	ctx.OriginCaller = caller
	ctx.CurrentRealm = testing.NewUserRealm(caller)
	testing.SetContext(ctx)
}

func seedOracleOnce(cur realm) {
	if oracleSeeded {
		return
	}
	oracleAdmin := oracle_v2.Admin()
	setCtx(oracleAdmin, testT0+110, 100)
	oracle_v2.AddSigner(cross(cur), testSignerPub, "ausd-test-s1")
	setCtx(oracleAdmin, testT0+110, 100)
	oracle_v2.SetThreshold(cross(cur), 1)
	setCtx(oracleAdmin, testT0+110, 100)
	oracle_v2.RegisterFeed(cross(cur), "GNOT/USD", 8, 300, 1000, 2500, 300, 60, 15, 30, 8)
	setCtx(oracleAdmin, testT0+110, 100)
	oracle_v2.RegisterFeed(cross(cur), "ETH/USD", 8, 300, 1000, 2500, 300, 60, 15, 30, 8)
	setCtx(oracleAdmin, testT0+110, 100)
	oracle_v2.RegisterFeed(cross(cur), "BAD/USD", 6, 300, 1000, 2500, 300, 60, 15, 30, 8)
	oracleSeeded = true
}

func resetAdapterState(cur realm) {
	admin = testAdminAddr
	pendingAdmin = ""
	guardian = testGuardianAddr
	paused = false
	policies = avl.Tree{}
	extTWAPs = avl.Tree{}

	oracleAdmin := oracle_v2.Admin()
	setCtx(oracleAdmin, testT0+110, 100)
	oracle_v2.SetPaused(cross(cur), false)
	setCtx(oracleAdmin, testT0+110, 100)
	oracle_v2.SetFeedPaused(cross(cur), "GNOT/USD", false)
	setCtx(oracleAdmin, testT0+110, 100)
	oracle_v2.SetFeedPaused(cross(cur), "ETH/USD", false)
}

func catchPanic(fn func()) (recovered any) {
	defer func() {
		if r := recover(); r != nil {
			recovered = r
		}
	}()
	return revive(fn)
}

func expectPanicIs(t *testing.T, label string, target error, fn func()) {
	t.Helper()
	r := catchPanic(fn)
	if r == nil {
		t.Fatalf("%s: expected panic matching %v, got none", label, target)
	}
	err, ok := r.(error)
	if !ok {
		t.Fatalf("%s: expected error panic matching %v, got non-error %T (%v)", label, target, r, r)
	}
	if !errors.Is(err, target) {
		t.Fatalf("%s: expected error matching %v, got %v", label, target, err)
	}
}

type mockTWAP struct {
	price uint64
	ok    bool
}

func (m mockTWAP) GetTWAP(_ string, _ int64) (uint64, bool) {
	return m.price, m.ok
}

func TestDecimalsAndZeroPriceHardChecks(cur realm, t *testing.T) {
	seedOracleOnce(cur)
	resetAdapterState(cur)

	// GNO-L6: 6-decimal feed MUST be rejected on pull, read-latest, and stateless paths.
	setCtx(testUserAddr, testT0+110, 101)
	expectPanicIs(t, "bad decimals pull", types.ErrInvalidDecimals, func() {
		VerifyLatestOrNewer(cross(cur), "BAD/USD", badR1, 60)
	})
	expectPanicIs(t, "bad decimals read-latest", types.ErrInvalidDecimals, func() {
		VerifyLatestOrNewer(cross(cur), "BAD/USD", "", 60)
	})
	expectPanicIs(t, "bad decimals stateless", types.ErrInvalidDecimals, func() {
		VerifyStateless("BAD/USD", badR1, 60)
	})
	if safe, reason := SafeModeStatus("BAD/USD"); !safe || reason != "invalid_decimals" {
		t.Fatalf("SafeModeStatus(BAD/USD) = (%v, %q), want (true, invalid_decimals)", safe, reason)
	}

	// Even if oracle_v2 itself has a committed 6-decimal round, LastGoodPrice must reject it.
	setCtx(testUserAddr, testT0+110, 101)
	oracle_v2.UpdatePricePacked(cross(cur), "BAD/USD", badR1)
	if _, ok := LastGoodPrice("BAD/USD"); ok {
		t.Fatalf("LastGoodPrice must reject 6-decimal rounds")
	}

	// Zero-price unit hard check (GNO-L6) + malformed zero-price packed observation.
	if err := validatePriceData(types_v2.PriceData{FeedID: "GNOT/USD", Price: 0, Decimals: 8}); !errors.Is(err, types.ErrInvalidPrice) {
		t.Fatalf("validatePriceData(price=0) = %v, want ErrInvalidPrice", err)
	}
	if err := validatePriceData(types_v2.PriceData{FeedID: "GNOT/USD", Price: 100, Decimals: 6}); !errors.Is(err, types.ErrInvalidDecimals) {
		t.Fatalf("validatePriceData(dec=6) = %v, want ErrInvalidDecimals", err)
	}
	expectPanicIs(t, "mustValid zero price", types.ErrInvalidPrice, func() {
		mustValid(types_v2.PriceData{FeedID: "GNOT/USD", Price: 0, Decimals: 8})
	})

	zeroPacked := "0,1700000100," + testSignerPub + "," + strings.Repeat("aa", 64)
	setCtx(testUserAddr, testT0+110, 101)
	expectPanicIs(t, "zero packed price", types.ErrInvalidPrice, func() {
		VerifyLatestOrNewer(cross(cur), "GNOT/USD", zeroPacked, 60)
	})

	// Read-latest on uninitialized 8-decimal feed fails with ErrInvalidPrice (no_price).
	setCtx(testUserAddr, testT0+110, 101)
	expectPanicIs(t, "no price yet", types.ErrInvalidPrice, func() {
		VerifyLatestOrNewer(cross(cur), "ETH/USD", "", 60)
	})
}

func TestVerifyLatestOrNewerStaleAndDeviationGuard(cur realm, t *testing.T) {
	seedOracleOnce(cur)
	resetAdapterState(cur)

	// 1. First pull commits round 1 ($1.50 @ T0+100).
	setCtx(testUserAddr, testT0+110, 102)
	pd1 := VerifyLatestOrNewer(cross(cur), "GNOT/USD", gnotR1, 60)
	if pd1.Price != 150_000_000 || pd1.Decimals != 8 || pd1.RoundID != 1 {
		t.Fatalf("round 1 = %+v, want price=150000000 dec=8 round=1", pd1)
	}

	// 2. Concurrent same-tick pull returns stateless RoundID==0 without ErrReplayTimestamp.
	setCtx(testUserAddr, testT0+110, 102)
	pdSame := VerifyLatestOrNewer(cross(cur), "GNOT/USD", gnotR1, 60)
	if pdSame.Price != 150_000_000 || pdSame.RoundID != 0 {
		t.Fatalf("same-tick = %+v, want price=150000000 round=0", pdSame)
	}

	// 3. Empty packedObs reads latest committed round with freshness check.
	setCtx(testUserAddr, testT0+110, 102)
	pdCached := VerifyLatestOrNewer(cross(cur), "GNOT/USD", "", 60)
	if pdCached.Price != 150_000_000 || pdCached.RoundID != 1 {
		t.Fatalf("empty packedObs = %+v, want round 1", pdCached)
	}

	// 4. Tighter caller maxAgeSec rejects 10s-old tick when caller asks for maxAgeSec=5.
	setCtx(testUserAddr, testT0+110, 102)
	expectPanicIs(t, "caller tighter maxAge", types.ErrStalePrice, func() {
		VerifyLatestOrNewer(cross(cur), "GNOT/USD", "", 5)
	})

	// 5. GNO-C4: past-tick replay (ts=T0+90 < latest T0+100) is rejected as stale.
	setCtx(testUserAddr, testT0+110, 102)
	expectPanicIs(t, "past-tick replay", types.ErrStalePrice, func() {
		VerifyLatestOrNewer(cross(cur), "GNOT/USD", gnotOld, 60)
	})

	// 6. GNO-C4: RoundID==0 same-tick equivocation (+20% > 10% EffectiveMaxDeviationBps)
	// bypasses oracle_v2's circuit breaker, MUST be rejected by adapter's ErrDeviationGuard.
	setCtx(testUserAddr, testT0+110, 102)
	expectPanicIs(t, "RoundID==0 +20% deviation guard", ErrDeviationGuard, func() {
		VerifyLatestOrNewer(cross(cur), "GNOT/USD", gnotEquiv20, 60)
	})
	expectPanicIs(t, "VerifyStateless +20% deviation guard", ErrDeviationGuard, func() {
		VerifyStateless("GNOT/USD", gnotEquiv20, 60)
	})

	// Within deviation (+2% <= 10%) is accepted on both RoundID==0 and stateless paths.
	setCtx(testUserAddr, testT0+110, 102)
	pd2Pct := VerifyLatestOrNewer(cross(cur), "GNOT/USD", gnotEquiv2, 60)
	if pd2Pct.Price != 153_000_000 || pd2Pct.RoundID != 0 {
		t.Fatalf("+2%% same-tick = %+v, want price=153000000 round=0", pd2Pct)
	}
	pdStateless := VerifyStateless("GNOT/USD", gnotEquiv2, 60)
	if pdStateless.Price != 153_000_000 {
		t.Fatalf("VerifyStateless +2%% = %+v", pdStateless)
	}

	// Tighter per-feed MaxDevOverrideBps (100 bps = 1%) rejects the +2% tick.
	setCtx(testAdminAddr, testT0+110, 102)
	ConfigureFeed(cross(cur), "GNOT/USD", 60, 100, 3600)
	setCtx(testUserAddr, testT0+110, 102)
	expectPanicIs(t, "override 100bps rejects +2%", ErrDeviationGuard, func() {
		VerifyLatestOrNewer(cross(cur), "GNOT/USD", gnotEquiv2, 60)
	})

	// 7. Staleness beyond MaxAgeSec (T0+170 -> age 70s > 60s) rejected on all entrypoints.
	setCtx(testUserAddr, testT0+170, 103)
	expectPanicIs(t, "stale read-latest", types.ErrStalePrice, func() {
		VerifyLatestOrNewer(cross(cur), "GNOT/USD", "", 60)
	})
	expectPanicIs(t, "stale pull", types.ErrStalePrice, func() {
		VerifyLatestOrNewer(cross(cur), "GNOT/USD", gnotR1, 60)
	})
	expectPanicIs(t, "stale stateless", types.ErrStalePrice, func() {
		VerifyStateless("GNOT/USD", gnotR1, 60)
	})
}

func TestExternalAndRingTWAPGuards(cur realm, t *testing.T) {
	seedOracleOnce(cur)
	resetAdapterState(cur)

	// Ensure GNOT/USD has at least round 1 committed (from prior test or here).
	setCtx(testUserAddr, testT0+110, 104)
	if _, ok := LastGoodPrice("GNOT/USD"); !ok {
		VerifyLatestOrNewer(cross(cur), "GNOT/USD", gnotR1, 60)
	}

	// Non-admin cannot BindExternalTWAP or ConfigureRingTWAP.
	setCtx(testUserAddr, testT0+110, 104)
	expectPanicIs(t, "non-admin BindExternalTWAP", types.ErrUnauthorized, func() {
		BindExternalTWAP(cross(cur), "GNOT/USD", mockTWAP{price: 150_000_000, ok: true}, 300, 150)
	})
	expectPanicIs(t, "non-admin ConfigureRingTWAP", types.ErrUnauthorized, func() {
		ConfigureRingTWAP(cross(cur), "GNOT/USD", true, 300, 2, 500)
	})

	// Admin binds external TWAP at $1.50 with 1.5% (150 bps) tolerance.
	setCtx(testAdminAddr, testT0+110, 104)
	BindExternalTWAP(cross(cur), "GNOT/USD", mockTWAP{price: 150_000_000, ok: true}, 300, 150)
	if !HasExternalTWAP("GNOT/USD") {
		t.Fatalf("expected HasExternalTWAP == true")
	}

	// $1.50 passes, $1.53 (+2% > 1.5%) rejected by ErrExternalTWAPGuard.
	setCtx(testUserAddr, testT0+110, 104)
	if pd := VerifyLatestOrNewer(cross(cur), "GNOT/USD", gnotR1, 60); pd.Price != 150_000_000 {
		t.Fatalf("matching external TWAP = %+v", pd)
	}
	expectPanicIs(t, "external TWAP divergence", ErrExternalTWAPGuard, func() {
		VerifyLatestOrNewer(cross(cur), "GNOT/USD", gnotEquiv2, 60)
	})

	// Clear external TWAP -> $1.53 passes again.
	setCtx(testAdminAddr, testT0+110, 104)
	ClearExternalTWAP(cross(cur), "GNOT/USD")
	if HasExternalTWAP("GNOT/USD") {
		t.Fatalf("expected HasExternalTWAP == false after clear")
	}

	// GNO-M8b: enable ring TWAP requiring 2 samples; with 1 sample (ErrInsufficientSamples),
	// VerifyLatestOrNewer must NOT fail.
	setCtx(testAdminAddr, testT0+110, 104)
	ConfigureRingTWAP(cross(cur), "GNOT/USD", true, 300, 2, 100)
	setCtx(testUserAddr, testT0+110, 104)
	if pd := VerifyLatestOrNewer(cross(cur), "GNOT/USD", gnotR1, 60); pd.Price != 150_000_000 {
		t.Fatalf("ring TWAP sparse tolerance = %+v", pd)
	}

	// Commit round 2 ($1.51 @ T0+200) -> 2 samples exist, ring TWAP ~ $1.50-$1.51; passes within 100 bps.
	setCtx(testUserAddr, testT0+210, 105)
	pd2 := VerifyLatestOrNewer(cross(cur), "GNOT/USD", gnotR2, 60)
	if pd2.Price != 151_000_000 || pd2.RoundID < 2 {
		t.Fatalf("round 2 with ring TWAP = %+v", pd2)
	}
}

func TestSafeModeAndLastGoodPrice(cur realm, t *testing.T) {
	seedOracleOnce(cur)
	resetAdapterState(cur)

	// Commit ETH/USD at T0+100 ($3000) so we have a clean feed with known timestamp.
	setCtx(testUserAddr, testT0+110, 106)
	pd := VerifyLatestOrNewer(cross(cur), "ETH/USD", ethR1, 60)
	if pd.Price != 300_000_000_000 {
		t.Fatalf("ETH/USD price = %d, want 300000000000", pd.Price)
	}

	// Healthy state: not in Safe Mode.
	if IsSafeMode("ETH/USD") {
		t.Fatalf("expected ETH/USD not in safe mode")
	}
	AssertDebtExpansionAllowed("ETH/USD")

	// 1. Stale beyond SafeModeStaleSec (default 3600s): Safe Mode ON, LastGoodPrice STILL works.
	setCtx(testUserAddr, testT0+100+DefaultSafeModeStaleSec+1, 107)
	if safe, reason := SafeModeStatus("ETH/USD"); !safe || reason != "stale_price" {
		t.Fatalf("stale SafeModeStatus = (%v, %q), want (true, stale_price)", safe, reason)
	}
	expectPanicIs(t, "safe mode stale", types.ErrOracleSafeMode, func() {
		AssertDebtExpansionAllowed("ETH/USD")
	})
	lgp, ok := LastGoodPrice("ETH/USD")
	if !ok || lgp.Price != 300_000_000_000 {
		t.Fatalf("LastGoodPrice during stale safe mode = (%+v, %v)", lgp, ok)
	}

	// Return to fresh time for pause checks.
	setCtx(testUserAddr, testT0+120, 108)
	if IsSafeMode("ETH/USD") {
		t.Fatalf("expected ETH/USD healthy again at T0+120")
	}

	// 2. oracle_v2 feed paused -> Safe Mode ON, VerifyLatestOrNewer & AssertDebtExpansionAllowed panic,
	// LastGoodPrice STILL returns $3000 for repay/close.
	oracleAdmin := oracle_v2.Admin()
	setCtx(oracleAdmin, testT0+120, 108)
	oracle_v2.SetFeedPaused(cross(cur), "ETH/USD", true)

	setCtx(testUserAddr, testT0+120, 108)
	if safe, reason := SafeModeStatus("ETH/USD"); !safe || reason != "feed_paused" {
		t.Fatalf("feed_paused SafeModeStatus = (%v, %q)", safe, reason)
	}
	expectPanicIs(t, "feed paused debt expansion", types.ErrOracleSafeMode, func() {
		AssertDebtExpansionAllowed("ETH/USD")
	})
	expectPanicIs(t, "feed paused verify", types.ErrOracleSafeMode, func() {
		VerifyLatestOrNewer(cross(cur), "ETH/USD", "", 60)
	})
	if p, ok := LastGoodPrice("ETH/USD"); !ok || p.Price != 300_000_000_000 {
		t.Fatalf("LastGoodPrice during feed pause = (%+v, %v)", p, ok)
	}

	setCtx(oracleAdmin, testT0+120, 108)
	oracle_v2.SetFeedPaused(cross(cur), "ETH/USD", false)

	// 3. oracle_v2 global pause -> Safe Mode ON, LastGoodPrice STILL works.
	setCtx(oracleAdmin, testT0+120, 108)
	oracle_v2.SetPaused(cross(cur), true)
	if safe, reason := SafeModeStatus("ETH/USD"); !safe || reason != "oracle_paused" {
		t.Fatalf("oracle_paused SafeModeStatus = (%v, %q)", safe, reason)
	}
	expectPanicIs(t, "global paused debt expansion", types.ErrOracleSafeMode, func() {
		AssertDebtExpansionAllowed("ETH/USD")
	})
	if p, ok := LastGoodPrice("ETH/USD"); !ok || p.Price != 300_000_000_000 {
		t.Fatalf("LastGoodPrice during oracle pause = (%+v, %v)", p, ok)
	}
	setCtx(oracleAdmin, testT0+120, 108)
	oracle_v2.SetPaused(cross(cur), false)

	// 4. Guardian EmergencyPause -> adapter_paused Safe Mode ON, LastGoodPrice STILL works.
	setCtx(testGuardianAddr, testT0+120, 108)
	EmergencyPause(cross(cur))
	if !IsPaused() || !IsSafeMode("ETH/USD") {
		t.Fatalf("expected adapter paused and Safe Mode ON")
	}
	expectPanicIs(t, "adapter paused verify", types.ErrOracleSafeMode, func() {
		VerifyLatestOrNewer(cross(cur), "ETH/USD", "", 60)
	})
	if p, ok := LastGoodPrice("ETH/USD"); !ok || p.Price != 300_000_000_000 {
		t.Fatalf("LastGoodPrice during adapter pause = (%+v, %v)", p, ok)
	}
	// Guardian cannot unpause; only admin can.
	setCtx(testGuardianAddr, testT0+120, 108)
	expectPanicIs(t, "guardian cannot unpause", types.ErrUnauthorized, func() {
		SetPaused(cross(cur), false)
	})
	setCtx(testAdminAddr, testT0+120, 108)
	SetPaused(cross(cur), false)
	if IsSafeMode("ETH/USD") {
		t.Fatalf("expected ETH/USD healthy after unpause")
	}
}

func TestAdminTwoStepAndRender(cur realm, t *testing.T) {
	seedOracleOnce(cur)
	resetAdapterState(cur)

	setCtx(testUserAddr, testT0+120, 109)
	expectPanicIs(t, "accept without pending", ErrNoPendingAdmin, func() {
		AcceptAdmin(cross(cur))
	})
	expectPanicIs(t, "non-admin propose", types.ErrUnauthorized, func() {
		ProposeAdmin(cross(cur), testNewAdminAddr)
	})

	setCtx(testAdminAddr, testT0+120, 109)
	ProposeAdmin(cross(cur), testNewAdminAddr)
	if PendingAdmin() != testNewAdminAddr || Admin() != testAdminAddr {
		t.Fatalf("after propose: admin=%s pending=%s", Admin(), PendingAdmin())
	}

	// Wrong caller cannot accept.
	setCtx(testUserAddr, testT0+120, 109)
	expectPanicIs(t, "wrong caller accept", types.ErrUnauthorized, func() {
		AcceptAdmin(cross(cur))
	})

	// Admin can cancel and re-propose.
	setCtx(testAdminAddr, testT0+120, 109)
	CancelPendingAdmin(cross(cur))
	if PendingAdmin() != "" {
		t.Fatalf("expected empty pending admin after cancel")
	}
	ProposeAdmin(cross(cur), testNewAdminAddr)

	// Proposed candidate accepts.
	setCtx(testNewAdminAddr, testT0+120, 109)
	AcceptAdmin(cross(cur))
	if Admin() != testNewAdminAddr || PendingAdmin() != "" {
		t.Fatalf("after accept: admin=%s pending=%s", Admin(), PendingAdmin())
	}

	// Old admin is now unauthorized.
	setCtx(testAdminAddr, testT0+120, 109)
	expectPanicIs(t, "old admin revoked", types.ErrUnauthorized, func() {
		SetPaused(cross(cur), true)
	})

	// Render contains adapter header and feed rows.
	out := Render("")
	if !strings.Contains(out, "# aUSD Oracle Adapter") || !strings.Contains(out, "GNOT/USD") {
		t.Fatalf("unexpected Render output:\n%s", out)
	}
}
