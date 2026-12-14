package psm

import (
	"chain"
	"errors"
	"strings"
	"testing"
	"time"

	"gno.land/p/ausd/types"
	"gno.land/r/astrooracle/oracle_v2"
	"gno.land/r/astrooracle/por_v2"
	"gno.land/r/ausd/ausd"
	"gno.land/r/ausd/mock_bridged/mock_ibcusdc"
	"gno.land/r/ausd/mock_bridged/mock_weth"
	"gno.land/r/ausd/oracle_adapter"
)

const (
	testT0 int64 = 1700000000

	// Deterministic Ed25519 fixtures on chain "dev"
	// (oracle fixtures reused from r/ausd/por_guard/fixtures_test.gno;
	//  undercollateralized & recovered IBCUSDC_BRIDGE PoR fixtures signed for psmTestSignerPub).
	testSignerPub = "6a8be80e443fa79a2c22baa66ae28309c7f75f4e18c471cb423b9fb7996d34d1"
	usdc985       = "98500000,1700000100,6a8be80e443fa79a2c22baa66ae28309c7f75f4e18c471cb423b9fb7996d34d1,4d10575c8259f2eb88d2f2775a5e61a571b599a8dbb701022b8d131b20f8ff0cea6f6962dafaf7c370811c0b53a46b5a81b0aa4cf2034ed84a67c72b87a69602"
	usdc95        = "95000000,1700000110,6a8be80e443fa79a2c22baa66ae28309c7f75f4e18c471cb423b9fb7996d34d1,372cbfb3d10f744d00cd90484b9d574d08c4e48c07eb3b709e21f64a53326b72221c4c10d06a10085a6d21350aa1d739c2a62571b2ef09c906e539098dba4705"
	usdc100       = "100000000,1700000120,6a8be80e443fa79a2c22baa66ae28309c7f75f4e18c471cb423b9fb7996d34d1,85c0b1ba719c43d51189c35b157a1727e80919124b7d5da4855ec14dd03caea1e9a68fd78a0fb69241b9cc946c13e61878918497ac8e664b52d29801e225fa0b"
	usdcFull      = "1000000000000|1000000000000|100000000|1700000100|6a8be80e443fa79a2c22baa66ae28309c7f75f4e18c471cb423b9fb7996d34d1|072c29d565be7f99cec8ba4c41d2bc774ddf78b46fb30a397090cee9965ce8732863b5cd8422a578e46f41b2845953bcda89b89c0a40ceb77af0e74b6a44cd02"

	psmTestSignerPub  = "778b5187cc0c1dbcf905fd4858d99129fa8b7f91c646e54c2c27d3f769c9dbca"
	usdcBridgeUnder92 = "920000000000|1000000000000|100000000|1700000120|778b5187cc0c1dbcf905fd4858d99129fa8b7f91c646e54c2c27d3f769c9dbca|719738abf9dab49e3698539cd8bb29aaa927f2065c751e6ec0cc5338aec7ef30798ce8063e364a1bdefb3e996d10f92026d6c812a851d511fc532e5af6d31b07"
	usdcBridgeRec100  = "1000000000000|1000000000000|100000000|1700000130|778b5187cc0c1dbcf905fd4858d99129fa8b7f91c646e54c2c27d3f769c9dbca|11b285281665b9d72f537c8395ec84cea0d315c3c4ab5e37a69bbddf9e0e18884208cadf1d56b82e885897a944b8839c586e4291877efb2c7429b5e2fa95a70b"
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
		t.Fatalf("%s: expected error matching %v, got %T (%v)", label, target, r, r)
	}
	if !errors.Is(err, target) {
		t.Fatalf("%s: expected error matching %v, got %v", label, target, err)
	}
}

func checkInv(t *testing.T, label string) {
	t.Helper()
	if err := CheckInvariants(); err != nil {
		t.Fatalf("%s: CheckInvariants failed: %v", label, err)
	}
}

func TestPSMComprehensive(cur realm, t *testing.T) {
	psmAddr := chain.PackageAddress("gno.land/r/ausd/psm")
	cdpMock := chain.PackageAddress("gno.land/r/test/psm_cdp_mock")
	reserve := chain.PackageAddress("gno.land/r/test/psm_reserve")
	guard := chain.PackageAddress("gno.land/r/test/psm_guardian")
	alice := chain.PackageAddress("gno.land/r/test/psm_alice")
	bob := chain.PackageAddress("gno.land/r/test/psm_bob")
	newAdm := chain.PackageAddress("gno.land/r/test/psm_new_admin")

	adm := Admin()
	ausdAdm := ausd.Admin()
	oracleAdm := oracle_v2.Admin()
	adapterAdm := oracle_adapter.Admin()
	usdcAdm := mock_ibcusdc.Admin()

	// ---- 0. Seed oracle_v2, por_v2, ausd minters, and protocol reserve
	setCtx(oracleAdm, testT0+105, 100)
	oracle_v2.AddSigner(cross(cur), testSignerPub, "psm-s1")
	setCtx(oracleAdm, testT0+105, 100)
	oracle_v2.AddSigner(cross(cur), psmTestSignerPub, "psm-s2")
	setCtx(oracleAdm, testT0+105, 100)
	oracle_v2.SetThreshold(cross(cur), 1)
	setCtx(oracleAdm, testT0+105, 100)
	oracle_v2.RegisterFeed(cross(cur), "USDC/USD", 8, 300, 1000, 2500, 300, 60, 15, 30, 8)
	setCtx(oracleAdm, testT0+105, 100)
	por_v2.ConfigureReserveFeed(cross(cur), "IBCUSDC_BRIDGE", "ibcUSDC", "IBC Escrow", "STABLECOIN", 6, 10000, 3600, 1_000_000_000_000)

	setCtx(ausdAdm, testT0+105, 100)
	ausd.SetGlobalDebtCap(cross(cur), 10_000_000_000_000) // 10M aUSD
	setCtx(ausdAdm, testT0+105, 100)
	ausd.SetMinter(cross(cur), cdpMock, true)
	setCtx(ausdAdm, testT0+105, 100)
	ausd.SetMinter(cross(cur), psmAddr, true)

	// ---- 1. Governance & config validation
	setCtx(adm, testT0+105, 101)
	expectPanicIs(t, "self as reserve rejected", types.ErrInvalidAddress, func() {
		SetProtocolReserve(cross(cur), psmAddr)
	})
	expectPanicIs(t, "empty reserve rejected", types.ErrInvalidAddress, func() {
		SetProtocolReserve(cross(cur), address(""))
	})
	SetProtocolReserve(cross(cur), reserve)
	if ProtocolReserveAddress() != reserve {
		t.Fatalf("reserve mismatch: %s", ProtocolReserveAddress())
	}

	SetGuardian(cross(cur), guard)
	if Guardian() != guard {
		t.Fatalf("guardian mismatch: %s", Guardian())
	}

	// Non-admin config rejected
	setCtx(alice, testT0+105, 101)
	expectPanicIs(t, "non-admin ConfigureAsset", types.ErrUnauthorized, func() {
		ConfigureAsset(cross(cur), "ibcUSDC", mock_ibcusdc.GetRegistryKey(), 6, "USDC/USD", "IBCUSDC_BRIDGE", 98_500_000, 10, 10, 250_000_000_000, 2500, false, false)
	})

	// Bounded governance & registry checks
	setCtx(adm, testT0+105, 101)
	expectPanicIs(t, "unknown tokenRegKey", types.ErrInvalidConfig, func() {
		ConfigureAsset(cross(cur), "ibcUSDC", "gno.land/r/unknown.TOK", 6, "USDC/USD", "IBCUSDC_BRIDGE", 98_500_000, 10, 10, 250_000_000_000, 2500, false, false)
	})
	expectPanicIs(t, "ausd as collateral rejected", types.ErrInvalidConfig, func() {
		ConfigureAsset(cross(cur), "badAUSD", ausd.GetRegistryKey(), 6, "USDC/USD", "IBCUSDC_BRIDGE", 98_500_000, 10, 10, 250_000_000_000, 2500, false, false)
	})
	expectPanicIs(t, "decimal mismatch rejected", types.ErrInvalidConfig, func() {
		ConfigureAsset(cross(cur), "ibcUSDC", mock_ibcusdc.GetRegistryKey(), 8, "USDC/USD", "IBCUSDC_BRIDGE", 98_500_000, 10, 10, 250_000_000_000, 2500, false, false)
	})
	expectPanicIs(t, "MaxSupplyBps > 5000 rejected", types.ErrInvalidConfig, func() {
		cfg := types.DefaultIbcUsdcPSMConfig(mock_ibcusdc.GetRegistryKey())
		cfg.MaxSupplyBps = 5001
		ConfigureAssetConfig(cross(cur), cfg)
	})
	expectPanicIs(t, "FeeInBps > 500 rejected", types.ErrInvalidConfig, func() {
		cfg := types.DefaultIbcUsdcPSMConfig(mock_ibcusdc.GetRegistryKey())
		cfg.FeeInBps = 501
		ConfigureAssetConfig(cross(cur), cfg)
	})
	expectPanicIs(t, "MinFeedUsd8 > 1e8 rejected", types.ErrInvalidConfig, func() {
		cfg := types.DefaultIbcUsdcPSMConfig(mock_ibcusdc.GetRegistryKey())
		cfg.MinFeedUsd8 = 100_000_001
		ConfigureAssetConfig(cross(cur), cfg)
	})

	// Configure ibcUSDC via ConfigureAssetParams (10-arg CLI wrapper), then adjust via ConfigureAsset & ConfigureAssetConfig
	setCtx(alice, testT0+105, 101)
	expectPanicIs(t, "non-admin ConfigureAssetParams", types.ErrUnauthorized, func() {
		ConfigureAssetParams(cross(cur), "ibcUSDC", mock_ibcusdc.GetRegistryKey(), 6, "USDC/USD", "IBCUSDC_BRIDGE", 98_500_000, 10, 10, 250_000_000_000, 2500)
	})
	setCtx(adm, testT0-90_000, 99)
	ConfigureAssetParams(cross(cur), "ibcUSDC", mock_ibcusdc.GetRegistryKey(), 6, "USDC/USD", "IBCUSDC_BRIDGE", 98_500_000, 10, 10, 250_000_000_000, 2500)
	if !HasAsset("ibcUSDC") || GetAssetConfig("ibcUSDC").HardCapAusd != 250_000_000_000 {
		t.Fatalf("ConfigureAssetParams failed")
	}
	ConfigureAsset(cross(cur), "ibcUSDC", mock_ibcusdc.GetRegistryKey(), 6, "USDC/USD", "IBCUSDC_BRIDGE", 98_500_000, 10, 10, 50_000_000_000, 2500, false, false)
	if !HasAsset("ibcUSDC") {
		t.Fatalf("expected ibcUSDC configured")
	}
	cfg := GetAssetConfig("ibcUSDC")
	if cfg.HardCapAusd != 50_000_000_000 || cfg.MaxSupplyBps != 2500 || cfg.MinFeedUsd8 != 98_500_000 {
		t.Fatalf("unexpected cfg: %+v", cfg)
	}
	// AUD-14 governance bounds on supply reference window (0..7d)
	expectPanicIs(t, "negative supply window rejected", types.ErrInvalidConfig, func() {
		SetSupplyRefWindow(cross(cur), -1)
	})
	expectPanicIs(t, "excessive supply window rejected", types.ErrInvalidConfig, func() {
		SetSupplyRefWindow(cross(cur), types.MaxPSMSupplyRefWindowSec+1)
	})
	// Check dynamic soft-depeg surcharge calculations: 10 bps @ $1.00, 110 bps @ $0.990, 160 bps @ $0.985
	if EffectiveFeeInBps("ibcUSDC", 100_000_000) != 10 || EffectiveFeeInBps("ibcUSDC", 99_000_000) != 110 || EffectiveFeeInBps("ibcUSDC", 98_500_000) != 160 {
		t.Fatalf("unexpected EffectiveFeeInBps calculations")
	}
	checkInv(t, "after configure")

	// ---- 2. Prepare user balances & approvals + Seed organic supply at testT0-90_000
	setCtx(usdcAdm, testT0+105, 102)
	mock_ibcusdc.AdminMint(cross(cur), alice, 200_000_000_000) // 200k ibcUSDC
	setCtx(alice, testT0+105, 102)
	mock_ibcusdc.Approve(cross(cur), psmAddr, 200_000_000_000)

	// Gate 2 check before PoR attestation exists -> ErrBridgeUnhealthy
	expectPanicIs(t, "no PoR attestation yet", types.ErrBridgeUnhealthy, func() {
		SwapInToAUSD(cross(cur), "ibcUSDC", 1_000_000_000, 0, usdc985)
	})

	// Publish healthy 100% PoR attestation for IBCUSDC_BRIDGE
	setCtx(alice, testT0+105, 103)
	por_v2.UpdateReservePacked(cross(cur), "IBCUSDC_BRIDGE", usdcFull)

	// Gate 4 check with 0 total aUSD supply -> dynCap = 0 -> ErrPSMCapExceeded
	setCtx(alice, testT0+105, 103)
	expectPanicIs(t, "zero aUSD supply blocks PSM mint", types.ErrPSMCapExceeded, func() {
		SwapInToAUSD(cross(cur), "ibcUSDC", 1_000_000_000, 0, usdc985)
	})

	// AUD-14 Flash-inflation resistance: Mint 100,000 aUSD at testT0+105 -> at dt=0 cap stays 0!
	// Advance to testT0+86_505 (86,400s later), Wait: verify dt=0 blocks, then advance 86,400s for organic settle?
	// No: test at dt=0 right now (totalSupply=100k, EffectiveCapAusd==0), then use SetSupplyRefWindow or advance!
	// Even cleaner: check same-block flash-minting keeps EffectiveCapAusd == 0, then temporarily set window=0?
	// Better: keep chronological timestamps AND test 86,400s ramp cleanly after ConfigureAsset at testT0-90_000 ->
	// because Gate 4 didn't mutate lastSupplySync (CEI!), testT0-90_000 stayed intact before syncSupplyRef!
	setCtx(cdpMock, testT0-90_000, 104)
	ausd.Mint(cross(cur), bob, 100_000_000_000)
	if EffectiveCapAusd("ibcUSDC") != 0 {
		t.Fatalf("same-block flash mint inflated cap: %d, want 0", EffectiveCapAusd("ibcUSDC"))
	}
	setCtx(alice, testT0+105, 104)
	SyncSupplyReference(cross(cur))
	if EffectiveCapAusd("ibcUSDC") != 25_000_000_000 {
		t.Fatalf("effective cap = %d, want 25000000000", EffectiveCapAusd("ibcUSDC"))
	}

	// ---- 3. Slippage & invalid amount checks, then SwapIn at $0.985 with 160 bps dynamic fee (10 base + 150 depeg surcharge)
	setCtx(alice, testT0+105, 104)
	expectPanicIs(t, "zero SwapIn", types.ErrInvalidAmount, func() {
		SwapInToAUSD(cross(cur), "ibcUSDC", 0, 0, usdc985)
	})
	expectPanicIs(t, "unknown asset", types.ErrPSMAssetNotFound, func() {
		SwapInToAUSD(cross(cur), "NOPE", 1_000_000, 0, usdc985)
	})
	// 10_000_000_001 * 160 / 10000 = 160_000_000.016 -> ceil = 160_000_001 -> net = 9_840_000_000
	expectPanicIs(t, "SwapIn slippage", types.ErrSlippage, func() {
		SwapInToAUSD(cross(cur), "ibcUSDC", 10_000_000_001, 9_840_000_001, usdc985)
	})

	netIn := SwapInToAUSD(cross(cur), "ibcUSDC", 10_000_000_001, 9_840_000_000, usdc985)
	if netIn != 9_840_000_000 {
		t.Fatalf("netIn = %d, want 9840000000", netIn)
	}
	if GetAssetMinted("ibcUSDC") != 10_000_000_001 || GetAssetCustody("ibcUSDC") != 10_000_000_001 {
		t.Fatalf("minted=%d custody=%d", GetAssetMinted("ibcUSDC"), GetAssetCustody("ibcUSDC"))
	}
	if TotalMintedAusd() != 10_000_000_001 || AccruedFeesAusd() != 160_000_001 {
		t.Fatalf("totalMinted=%d fees=%d", TotalMintedAusd(), AccruedFeesAusd())
	}
	if ausd.BalanceOf(alice) != 9_840_000_000 || ausd.BalanceOf(psmAddr) != 160_000_001 {
		t.Fatalf("ausd balances: alice=%d psm=%d", ausd.BalanceOf(alice), ausd.BalanceOf(psmAddr))
	}
	checkInv(t, "after first SwapIn")

	// Updating existing asset with non-zero custody cannot swap token key or decimals
	setCtx(adm, testT0+105, 104)
	expectPanicIs(t, "cannot change token key with active custody", types.ErrInvalidConfig, func() {
		bad := GetAssetConfig("ibcUSDC")
		bad.TokenRegKey = mock_weth.GetRegistryKey()
		bad.TokenDecimals = 8
		ConfigureAssetConfig(cross(cur), bad)
	})
	// Updating caps/fees preserves minted & custody
	upd := GetAssetConfig("ibcUSDC")
	upd.HardCapAusd = 20_000_000_000
	ConfigureAssetConfig(cross(cur), upd)
	if GetAssetMinted("ibcUSDC") != 10_000_000_001 || GetAssetCustody("ibcUSDC") != 10_000_000_001 {
		t.Fatalf("ConfigureAssetConfig reset accounting")
	}

	// ---- 4. Dynamic 25% cap & Damped flash-inflation protection & HardCapAusd enforcement
	// Flash-mint +200k CDP supply at dt=0 MUST NOT immediately inflate EffectiveCapAusd above 27.5k!
	setCtx(cdpMock, testT0+105, 105)
	ausd.Mint(cross(cur), bob, 200_000_000_000)
	if EffectiveCapAusd("ibcUSDC") != 20_000_000_000 {
		t.Fatalf("effective cap should clamp to HardCapAusd 20k, got %d", EffectiveCapAusd("ibcUSDC"))
	}
	if EffectiveSupplyAusd() != 100_000_000_000 {
		t.Fatalf("damped effective supply changed on same-block mint: got %d, want 100000000000", EffectiveSupplyAusd())
	}
	setCtx(alice, testT0+105, 105)
	expectPanicIs(t, "HardCapAusd exceeded", types.ErrPSMCapExceeded, func() {
		SwapInToAUSD(cross(cur), "ibcUSDC", 15_000_000_000, 0, "")
	})
	// Raise HardCap back to 40k while dt=0: 25% of damped supply (110k) = 27.5k -> 17.5k swap rejected!
	setCtx(adm, testT0+105, 105)
	upd2 := GetAssetConfig("ibcUSDC")
	upd2.HardCapAusd = 40_000_000_000
	ConfigureAssetConfig(cross(cur), upd2)
	setCtx(alice, testT0+105, 105)
	expectPanicIs(t, "damped 25% cap blocks flash-inflated SwapIn", types.ErrPSMCapExceeded, func() {
		SwapInToAUSD(cross(cur), "ibcUSDC", 17_500_000_000, 0, "")
	})

	// ---- 5. Gate 1: Guardian & Admin Pause semantics (SwapOut stays open on PausedIn)
	setCtx(guard, testT0+105, 106)
	expectPanicIs(t, "guardian cannot pause PausedOut", types.ErrUnauthorized, func() {
		SetAssetPaused(cross(cur), "ibcUSDC", true, true)
	})
	SetAssetPaused(cross(cur), "ibcUSDC", true, false)
	expectPanicIs(t, "guardian cannot unpause PausedIn", types.ErrUnauthorized, func() {
		SetAssetPaused(cross(cur), "ibcUSDC", false, false)
	})
	setCtx(alice, testT0+105, 106)
	expectPanicIs(t, "PausedIn blocks SwapIn", types.ErrPSMPaused, func() {
		SwapInToAUSD(cross(cur), "ibcUSDC", 1_000_000_000, 0, "")
	})
	// SwapOut STILL WORKS while PausedIn == true!
	ausd.Approve(cross(cur), psmAddr, 9_990_000_000)
	// 1_000_000_001 * 10 / 10000 -> ceil fee = 1_000_001 -> net = 999_000_000
	expectPanicIs(t, "SwapOut slippage", types.ErrSlippage, func() {
		SwapOutFromAUSD(cross(cur), "ibcUSDC", 1_000_000_001, 999_000_001)
	})
	out1 := SwapOutFromAUSD(cross(cur), "ibcUSDC", 1_000_000_001, 999_000_000)
	if out1 != 999_000_000 {
		t.Fatalf("out1 = %d, want 999000000", out1)
	}
	if AccruedFeesAusd() != 161_000_002 {
		t.Fatalf("accrued fees = %d, want 161000002", AccruedFeesAusd())
	}
	checkInv(t, "after SwapOut during PausedIn")

	// Global emergency freeze (guardian can pause, only admin can unpause) blocks BOTH SwapIn and SwapOut
	setCtx(guard, testT0+105, 106)
	SetPaused(cross(cur), true)
	if !Paused() {
		t.Fatalf("expected Paused() == true")
	}
	expectPanicIs(t, "guardian cannot global unpause", types.ErrUnauthorized, func() {
		SetPaused(cross(cur), false)
	})
	setCtx(alice, testT0+105, 106)
	expectPanicIs(t, "global pause blocks SwapIn", types.ErrPaused, func() {
		SwapInToAUSD(cross(cur), "ibcUSDC", 1_000_000_000, 0, "")
	})
	expectPanicIs(t, "global pause blocks SwapOut", types.ErrPaused, func() {
		SwapOutFromAUSD(cross(cur), "ibcUSDC", 1_000_000_000, 0)
	})

	// Admin unpauses global + tests PausedOut blocking SwapOut, then re-opens both
	setCtx(adm, testT0+105, 107)
	SetPaused(cross(cur), false)
	SetAssetPaused(cross(cur), "ibcUSDC", false, true)
	setCtx(alice, testT0+105, 107)
	expectPanicIs(t, "PausedOut blocks SwapOut", types.ErrPSMPaused, func() {
		SwapOutFromAUSD(cross(cur), "ibcUSDC", 1_000_000_000, 0)
	})
	setCtx(adm, testT0+105, 107)
	SetAssetPaused(cross(cur), "ibcUSDC", false, false)

	// ---- 6. Gate 3: USDC depeg ($0.95) & Oracle Safe Mode block SwapIn, SwapOut stays OPEN
	setCtx(alice, testT0+115, 108)
	expectPanicIs(t, "USDC $0.95 depeg blocks SwapIn", types.ErrStablecoinDepegged, func() {
		SwapInToAUSD(cross(cur), "ibcUSDC", 1_000_000_000, 0, usdc95)
	})
	// Oracle Safe Mode also blocks SwapIn
	setCtx(adapterAdm, testT0+115, 108)
	oracle_adapter.EmergencyPause(cross(cur))
	setCtx(alice, testT0+115, 108)
	expectPanicIs(t, "Oracle Safe Mode blocks SwapIn", types.ErrOracleSafeMode, func() {
		SwapInToAUSD(cross(cur), "ibcUSDC", 1_000_000_000, 0, "")
	})
	// SwapOut works during Oracle Safe Mode + depeg!
	out2 := SwapOutFromAUSD(cross(cur), "ibcUSDC", 1_000_000_000, 999_000_000)
	if out2 != 999_000_000 {
		t.Fatalf("out2 = %d", out2)
	}
	setCtx(adapterAdm, testT0+115, 108)
	oracle_adapter.SetPaused(cross(cur), false)
	checkInv(t, "after depeg & safe mode SwapOut")

	// ---- 7. Gate 2: PoR undercollateralized (92%) blocks SwapIn even at $1.00, SwapOut stays OPEN
	setCtx(alice, testT0+125, 109)
	por_v2.UpdateReservePacked(cross(cur), "IBCUSDC_BRIDGE", usdcBridgeUnder92)
	expectPanicIs(t, "92% PoR blocks SwapIn even at $1.00", types.ErrBridgeUnhealthy, func() {
		SwapInToAUSD(cross(cur), "ibcUSDC", 1_000_000_000, 0, usdc100)
	})
	out3 := SwapOutFromAUSD(cross(cur), "ibcUSDC", 1_000_000_000, 999_000_000)
	if out3 != 999_000_000 {
		t.Fatalf("out3 = %d", out3)
	}
	// SwapOut exceeding remaining custody fails ErrInsufficientBalance
	expectPanicIs(t, "SwapOut exceeds custody", types.ErrInsufficientBalance, func() {
		SwapOutFromAUSD(cross(cur), "ibcUSDC", 50_000_000_000, 0)
	})
	checkInv(t, "after PoR trip SwapOut")

	// Recovery attestation restores SwapIn
	setCtx(alice, testT0+135, 110)
	por_v2.UpdateReservePacked(cross(cur), "IBCUSDC_BRIDGE", usdcBridgeRec100)
	netRec := SwapInToAUSD(cross(cur), "ibcUSDC", 1_000_000_000, 999_000_000, usdc100)
	if netRec != 999_000_000 {
		t.Fatalf("netRec = %d", netRec)
	}
	checkInv(t, "after recovery SwapIn")

	// ---- 8. SweepFees: admin-only, transfers ONLY accrued aUSD fees, NEVER touches custody
	setCtx(alice, testT0+135, 111)
	expectPanicIs(t, "non-admin SweepFees", types.ErrUnauthorized, func() {
		SweepFees(cross(cur))
	})
	custodyBefore := mock_ibcusdc.BalanceOf(psmAddr)
	expectedFees := AccruedFeesAusd() // 160_000_001 + 1_000_001 + 1_000_000 + 1_000_000 + 1_000_000 = 164_000_002
	if expectedFees != 164_000_002 {
		t.Fatalf("expectedFees = %d, want 164000002", expectedFees)
	}
	setCtx(adm, testT0+135, 111)
	swept := SweepFees(cross(cur))
	if swept != expectedFees {
		t.Fatalf("swept = %d, want %d", swept, expectedFees)
	}
	if AccruedFeesAusd() != 0 || ausd.BalanceOf(reserve) != int64(expectedFees) {
		t.Fatalf("post-sweep fees=%d reserveAusd=%d", AccruedFeesAusd(), ausd.BalanceOf(reserve))
	}
	if mock_ibcusdc.BalanceOf(psmAddr) != custodyBefore || mock_ibcusdc.BalanceOf(reserve) != 0 {
		t.Fatalf("SweepFees touched custody tokens!")
	}
	if SweepFees(cross(cur)) != 0 {
		t.Fatalf("second SweepFees should return 0")
	}
	checkInv(t, "after SweepFees")

	// ---- 9. ExportPSMJSON & Render ABI verification
	js := ExportPSMJSON()
	for _, want := range []string{
		`"paused":false`,
		`"total_minted_ausd":8003000001`,
		`"accrued_fees_ausd":0`,
		`"assets":[{`,
		`"asset_id":"ibcUSDC"`,
		`"token_decimals":6`,
		`"oracle_feed_id":"USDC/USD"`,
		`"por_reserve_id":"IBCUSDC_BRIDGE"`,
		`"min_feed_usd8":98500000`,
		`"fee_in_bps":10`,
		`"fee_out_bps":10`,
		`"hard_cap_ausd":40000000000`,
		`"max_supply_bps":2500`,
		`"paused_in":false`,
		`"paused_out":false`,
		`"minted_ausd":8003000001`,
		`"custody_balance":8003000001`,
	} {
		if !strings.Contains(js, want) {
			t.Fatalf("ExportPSMJSON missing %s:\n%s", want, js)
		}
	}
	if Render("json") != js {
		t.Fatalf("Render(\"json\") mismatch")
	}
	rendered := Render("")
	if !strings.Contains(rendered, "# aUSD Capped PSM") || !strings.Contains(rendered, "| ibcUSDC |") || !strings.Contains(rendered, "IBCUSDC_BRIDGE (OK)") {
		t.Fatalf("unexpected Render:\n%s", rendered)
	}

	// ---- 9b. P0/P1 Security Hardening: H-01 (idle flash-mint), M-02 (multi-asset 50% cap), ECON-04 (velocity + live supply)
	setCtx(adm, testT0+150, 112)
	// Raise HardCapAusd high so dynamic cap governs
	upd3 := GetAssetConfig("ibcUSDC")
	upd3.HardCapAusd = 500_000_000_000
	ConfigureAssetConfig(cross(cur), upd3)

	// H-01: After 15s idle (testT0+135 -> testT0+150), a same-block +500k CDP flash-mint MUST NOT move EffectiveSupplyAusd at all!
	effBefore := EffectiveSupplyAusd()
	setCtx(cdpMock, testT0+150, 112)
	ausd.Mint(cross(cur), bob, 500_000_000_000)
	if EffectiveSupplyAusd() != effBefore {
		t.Fatalf("H-01: same-block flash mint inflated EffectiveSupplyAusd from %d to %d", effBefore, EffectiveSupplyAusd())
	}
	setCtx(bob, testT0+150, 112)
	ausd.Burn(cross(cur), 500_000_000_000)

	// M-02: Aggregate MaxSupplyBps across assets cannot exceed types.MaxPSMSupplyBps (5000 bps = 50%)
	setCtx(adm, testT0+150, 112)
	expectPanicIs(t, "M-02 aggregate PSM MaxSupplyBps > 50% rejected", types.ErrInvalidConfig, func() {
		ConfigureAssetParams(cross(cur), "wETH_PSM", mock_weth.GetRegistryKey(), 8, "USDC/USD", "IBCUSDC_BRIDGE", 98_500_000, 10, 10, 50_000_000_000, 2501)
	})
	ConfigureAssetParams(cross(cur), "wETH_PSM", mock_weth.GetRegistryKey(), 8, "USDC/USD", "IBCUSDC_BRIDGE", 98_500_000, 10, 10, 50_000_000_000, 2500)

	// ECON-04: 1h leaky-bucket mint velocity cap
	SetAssetMintVelocityCap(cross(cur), "ibcUSDC", 4_000_000_000) // 4k aUSD/hr
	setCtx(alice, testT0+150, 112)
	SwapInToAUSD(cross(cur), "ibcUSDC", 3_000_000_000, 0, "")
	expectPanicIs(t, "ECON-04 same-sec velocity cap exceeded", types.ErrMintVelocityExceeded, func() {
		SwapInToAUSD(cross(cur), "ibcUSDC", 1_500_000_000, 0, "")
	})
	// +25s (testT0+175, oracle age = 55s <= 60s): partial refill = 27.77 aUSD -> 1.5k still blocked, 1k allowed!
	setCtx(alice, testT0+175, 112)
	expectPanicIs(t, "ECON-04 partial refill still blocks 1.5k", types.ErrMintVelocityExceeded, func() {
		SwapInToAUSD(cross(cur), "ibcUSDC", 1_500_000_000, 0, "")
	})
	SwapInToAUSD(cross(cur), "ibcUSDC", 1_000_000_000, 0, "")

	// ECON-04: Same-block GRC-20 TotalSupply exceeding attested PoR reserves trips SwapIn immediately!
	setCtx(usdcAdm, testT0+175, 112)
	mock_ibcusdc.AdminMint(cross(cur), bob, 2_000_000_000_000) // pushes mock_ibcusdc TotalSupply > 1M reserves
	setCtx(alice, testT0+175, 112)
	expectPanicIs(t, "ECON-04 infinite bridged stablecoin mint blocked same block", types.ErrBridgeUnhealthy, func() {
		SwapInToAUSD(cross(cur), "ibcUSDC", 10_000_000, 0, "")
	})
	setCtx(adm, testT0+175, 112)
	SetAssetMintVelocityCap(cross(cur), "ibcUSDC", 0)
	checkInv(t, "after 9b security hardening")

	// ---- 10. Two-step admin handover + cancel
	setCtx(adm, testT0+175, 112)
	expectPanicIs(t, "AcceptAdmin without pending", types.ErrNoPendingAdmin, func() {
		AcceptAdmin(cross(cur))
	})
	ProposeAdmin(cross(cur), newAdm)
	if PendingAdmin() != newAdm {
		t.Fatalf("PendingAdmin mismatch")
	}
	CancelPendingAdmin(cross(cur))
	if PendingAdmin() != "" {
		t.Fatalf("CancelPendingAdmin did not clear")
	}
	ProposeAdmin(cross(cur), newAdm)
	setCtx(alice, testT0+135, 112)
	expectPanicIs(t, "wrong acceptor", types.ErrUnauthorized, func() {
		AcceptAdmin(cross(cur))
	})
	setCtx(newAdm, testT0+135, 112)
	AcceptAdmin(cross(cur))
	if Admin() != newAdm || PendingAdmin() != "" {
		t.Fatalf("handover failed: admin=%s pending=%s", Admin(), PendingAdmin())
	}
	setCtx(adm, testT0+135, 112)
	expectPanicIs(t, "old admin revoked", types.ErrUnauthorized, func() {
		SetPaused(cross(cur), false)
	})
	checkInv(t, "final")
}
