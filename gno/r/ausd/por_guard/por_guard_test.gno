package por_guard

import (
	"chain"
	"errors"
	"strings"
	"testing"
	"time"

	"gno.land/p/ausd/types"
	"gno.land/r/astrooracle/oracle_v2"
	"gno.land/r/astrooracle/por_v2"
	"gno.land/r/ausd/mock_bridged/mock_weth"
)

const testT0 int64 = 1700000000

var (
	testUserAddr = chain.PackageAddress("gno.land/r/test/ausd_por_user")
	seeded       bool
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

func seedOnce(cur realm) {
	if seeded {
		return
	}
	adminAddr := oracle_v2.Admin()
	setCtx(adminAddr, testT0+105, 200)
	oracle_v2.AddSigner(cross(cur), testSignerPub, "por-test-s1")
	setCtx(adminAddr, testT0+105, 200)
	oracle_v2.SetThreshold(cross(cur), 1)
	setCtx(adminAddr, testT0+105, 200)
	oracle_v2.RegisterFeed(cross(cur), "USDC/USD", 8, 300, 1000, 2500, 300, 60, 15, 30, 8)
	setCtx(adminAddr, testT0+105, 200)
	por_v2.ConfigureReserveFeed(cross(cur), "WETH_BRIDGE", "wETH", "Astro Bridge Escrow", "BRIDGED", 8, 10000, 3600, 0)
	setCtx(adminAddr, testT0+105, 200)
	// MintCapScaled equals full existing liabilities (1e12): AssertMintAllowed(id, 0)
	// MUST still pass (mintAmountScaled == 0), confirming we never add aUSD mints onto bridge cap.
	por_v2.ConfigureReserveFeed(cross(cur), "IBCUSDC_BRIDGE", "ibcUSDC", "IBC Escrow", "STABLECOIN", 6, 10000, 3600, 1_000_000_000_000)
	seeded = true
}

func catchPanic(fn func()) (recovered any) {
	defer func() {
		if r := recover(); r != nil {
			recovered = r
		}
	}()
	return revive(fn)
}

func expectPanicIsWithSubstring(t *testing.T, label string, target error, substr string, fn func()) {
	t.Helper()
	r := catchPanic(fn)
	if r == nil {
		t.Fatalf("%s: expected panic matching %v, got none", label, target)
	}
	err, ok := r.(error)
	if !ok {
		t.Fatalf("%s: expected error panic matching %v, got %T (%v)", label, target, r, r)
	}
	if !errors.Is(err, target) {
		t.Fatalf("%s: expected error matching %v, got %v", label, target, err)
	}
	if substr != "" && !strings.Contains(err.Error(), substr) {
		t.Fatalf("%s: expected error containing %q, got %q", label, substr, err.Error())
	}
}

func TestBridgeHealthAndCircuitBreaker(cur realm, t *testing.T) {
	seedOnce(cur)
	adminAddr := oracle_v2.Admin()

	// 1. Unconfigured reserve is rejected with ErrBridgeUnhealthy ("reserve_not_configured").
	setCtx(testUserAddr, testT0+105, 201)
	if ok, reason := IsBridgeHealthy("UNCONFIGURED_BRIDGE"); ok || reason != "reserve_not_configured" {
		t.Fatalf("unconfigured IsBridgeHealthy = (%v, %q)", ok, reason)
	}
	expectPanicIsWithSubstring(t, "unconfigured reserve", types.ErrBridgeUnhealthy, "reserve_not_configured", func() {
		AssertBridgeHealthy("UNCONFIGURED_BRIDGE")
	})

	// 2. Configured reserve without attestation is rejected ("no_reserve_attestation").
	if ok, reason := IsBridgeHealthy("WETH_BRIDGE"); ok || reason != "no_reserve_attestation" {
		t.Fatalf("no attestation IsBridgeHealthy = (%v, %q)", ok, reason)
	}
	expectPanicIsWithSubstring(t, "no attestation", types.ErrBridgeUnhealthy, "no_reserve_attestation", func() {
		AssertBridgeHealthy("WETH_BRIDGE")
	})

	// 3. Healthy 100% backing (IBCUSDC_BRIDGE) & 101.5% backing (WETH_BRIDGE) both pass.
	setCtx(testUserAddr, testT0+105, 201)
	por_v2.UpdateReservePacked(cross(cur), "IBCUSDC_BRIDGE", usdcFull)
	setCtx(testUserAddr, testT0+105, 201)
	por_v2.UpdateReservePacked(cross(cur), "WETH_BRIDGE", wethHealthy)

	if ok, reason := IsBridgeHealthy("IBCUSDC_BRIDGE"); !ok || reason != "ok" {
		t.Fatalf("100%% backing IBCUSDC_BRIDGE = (%v, %q), want (true, ok)", ok, reason)
	}
	if ok, reason := BridgeStatus("IBCUSDC_BRIDGE"); !ok || reason != "ok" {
		t.Fatalf("BridgeStatus(IBCUSDC_BRIDGE) = (%v, %q), want (true, ok)", ok, reason)
	}
	if uc, _ := IsBridgeUndercollateralized("IBCUSDC_BRIDGE"); uc {
		t.Fatalf("healthy reserve must not report undercollateralized")
	}
	AssertBridgeHealthy("IBCUSDC_BRIDGE")

	if ok, reason := IsBridgeHealthy("WETH_BRIDGE"); !ok || reason != "ok" {
		t.Fatalf("101.5%% backing WETH_BRIDGE = (%v, %q), want (true, ok)", ok, reason)
	}
	AssertBridgeHealthy("WETH_BRIDGE")

	// 3b. ECON-04: Same-block GRC-20 TotalSupply > attested ReservesScaled trips AssertBridgeHealthyWithSupply immediately!
	wethKey := mock_weth.GetRegistryKey()
	wethAdm := mock_weth.Admin()
	setCtx(wethAdm, testT0+105, 201)
	mock_weth.AdminMint(cross(cur), testUserAddr, 50_000_000_00) // 50 wETH <= 101.5 -> passes
	setCtx(testUserAddr, testT0+105, 201)
	AssertBridgeHealthyWithSupply("WETH_BRIDGE", wethKey)
	// Counterfeit mint pushes total supply to 150 wETH > 101.5 reserves in the exact same block
	setCtx(wethAdm, testT0+105, 201)
	mock_weth.AdminMint(cross(cur), testUserAddr, 100_000_000_00)
	setCtx(testUserAddr, testT0+105, 201)
	expectPanicIsWithSubstring(t, "same-block infinite mint caught", types.ErrBridgeUnhealthy, "live_supply_exceeds_por_reserves", func() {
		AssertBridgeHealthyWithSupply("WETH_BRIDGE", wethKey)
	})

	// 4. Bridge exploit simulation: backing drops to 92% -> por_v2 trips AutoPaused circuit breaker.
	setCtx(testUserAddr, testT0+205, 202)
	por_v2.UpdateReservePacked(cross(cur), "WETH_BRIDGE", wethUnder92)

	if ok, reason := IsBridgeHealthy("WETH_BRIDGE"); ok || reason != "undercollateralized_circuit_breaker" {
		t.Fatalf("92%% backing WETH_BRIDGE = (%v, %q)", ok, reason)
	}
	if uc, reason := IsBridgeUndercollateralized("WETH_BRIDGE"); !uc || reason != "undercollateralized_circuit_breaker" {
		t.Fatalf("92%% backing IsBridgeUndercollateralized = (%v, %q)", uc, reason)
	}
	expectPanicIsWithSubstring(t, "92% circuit breaker", types.ErrBridgeUnhealthy, "undercollateralized_circuit_breaker", func() {
		AssertBridgeHealthy("WETH_BRIDGE")
	})

	// 5. Manual pause by admin/guardian blocks AssertBridgeHealthy ("manual_pause_active"),
	// but MUST NOT trigger IsBridgeUndercollateralized.
	setCtx(adminAddr, testT0+205, 202)
	por_v2.SetReserveManualPause(cross(cur), "IBCUSDC_BRIDGE", true)

	setCtx(testUserAddr, testT0+205, 202)
	if ok, reason := IsBridgeHealthy("IBCUSDC_BRIDGE"); ok || reason != "manual_pause_active" {
		t.Fatalf("manual pause IBCUSDC_BRIDGE = (%v, %q)", ok, reason)
	}
	if uc, reason := IsBridgeUndercollateralized("IBCUSDC_BRIDGE"); uc || reason != "manual_pause_active" {
		t.Fatalf("manual pause IsBridgeUndercollateralized = (%v, %q)", uc, reason)
	}
	expectPanicIsWithSubstring(t, "manual pause", types.ErrBridgeUnhealthy, "manual_pause_active", func() {
		AssertBridgeHealthy("IBCUSDC_BRIDGE")
	})

	// Unpause restores healthy status.
	setCtx(adminAddr, testT0+205, 202)
	por_v2.SetReserveManualPause(cross(cur), "IBCUSDC_BRIDGE", false)
	AssertBridgeHealthy("IBCUSDC_BRIDGE")

	// 6. Expired attestation (now = T0+100 + 3601 > MaxAgeSec 3600) blocks AssertBridgeHealthy,
	// but MUST NOT trigger IsBridgeUndercollateralized.
	setCtx(testUserAddr, testT0+100+3601, 203)
	if ok, reason := IsBridgeHealthy("IBCUSDC_BRIDGE"); ok || reason != "attestation_expired" {
		t.Fatalf("expired IBCUSDC_BRIDGE = (%v, %q)", ok, reason)
	}
	if uc, reason := IsBridgeUndercollateralized("IBCUSDC_BRIDGE"); uc || reason != "attestation_expired" {
		t.Fatalf("expired IsBridgeUndercollateralized = (%v, %q)", uc, reason)
	}
	expectPanicIsWithSubstring(t, "expired attestation", types.ErrBridgeUnhealthy, "attestation_expired", func() {
		AssertBridgeHealthy("IBCUSDC_BRIDGE")
	})
}

func TestPSMCollateralDepegGuardAndRender(cur realm, t *testing.T) {
	seedOnce(cur)

	// 1. $0.985 (exact boundary) accepted with default minUsd8=0 (98_500_000) and explicit 98_500_000.
	setCtx(testUserAddr, testT0+105, 210)
	got := CheckPSMCollateralPrice(cross(cur), "USDC/USD", usdc985, 0)
	if got != 98_500_000 {
		t.Fatalf("$0.985 default floor returned %d, want 98500000", got)
	}
	setCtx(testUserAddr, testT0+105, 210)
	gotExplicit := CheckPSMCollateralPrice(cross(cur), "USDC/USD", "", 98_500_000)
	if gotExplicit != 98_500_000 {
		t.Fatalf("$0.985 explicit floor (cached) returned %d, want 98500000", gotExplicit)
	}

	// Custom tighter floor ($0.990) rejects $0.985.
	setCtx(testUserAddr, testT0+105, 210)
	expectPanicIsWithSubstring(t, "$0.985 below $0.990 custom floor", types.ErrStablecoinDepegged, "price=98500000", func() {
		CheckPSMCollateralPrice(cross(cur), "USDC/USD", "", 99_000_000)
	})

	// 2. Depeg to $0.95 (95_000_000 < 98_500_000) panics with ErrStablecoinDepegged.
	setCtx(testUserAddr, testT0+115, 211)
	expectPanicIsWithSubstring(t, "$0.95 depeg rejected", types.ErrStablecoinDepegged, "price=95000000", func() {
		CheckPSMCollateralPrice(cross(cur), "USDC/USD", usdc95, 0)
	})

	// 3. Recovery to $1.00 (100_000_000) accepted.
	setCtx(testUserAddr, testT0+125, 212)
	gotPar := CheckPSMCollateralPrice(cross(cur), "USDC/USD", usdc100, 0)
	if gotPar != 100_000_000 {
		t.Fatalf("$1.00 recovery returned %d, want 100000000", gotPar)
	}

	// 4. Invalid minUsd8 > $1.00 rejected with ErrInvalidConfig.
	setCtx(testUserAddr, testT0+125, 212)
	expectPanicIsWithSubstring(t, "invalid minUsd8 > 1e8", types.ErrInvalidConfig, "", func() {
		CheckPSMCollateralPrice(cross(cur), "USDC/USD", "", 100_000_001)
	})

	// 5. Render output sanity check (overview + per-reserve path).
	out := Render("")
	if !strings.Contains(out, "# aUSD PoR & Depeg Guard") || !strings.Contains(out, "0.98500000") || !strings.Contains(out, "WETH_BRIDGE") {
		t.Fatalf("unexpected Render(\"\"):\n%s", out)
	}
	outPath := Render("WETH_BRIDGE")
	if !strings.Contains(outPath, "WETH_BRIDGE") || !strings.Contains(outPath, "UNHEALTHY") {
		t.Fatalf("unexpected Render(\"WETH_BRIDGE\"):\n%s", outPath)
	}
}
