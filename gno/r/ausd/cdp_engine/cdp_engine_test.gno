package cdp_engine

import (
	"chain"
	"errors"
	"strings"
	"testing"
	"time"

	"gno.land/p/ausd/types"
	"gno.land/r/astrooracle/oracle_v2"
	"gno.land/r/ausd/ausd"
	"gno.land/r/ausd/oracle_adapter"
	"gno.land/r/ausd/stability_pool"
)

const (
	unitSignerPub = "8923e454c89e2083e155b924b53fe9d433bba8fd553b04930f447729555f2388"
	unitGnot200T0 = "200000000,1700000100,8923e454c89e2083e155b924b53fe9d433bba8fd553b04930f447729555f2388,8ab9aa6fb9209c41e6a3ebb7a95d672791def3fe502195c1733988ba2a737986580335bce0a7a904ada6239544ff1c6c093cf65f7c6296383d96aafce7e3ef0c"
)

func setUnitCtx(caller address, ts int64, send chain.Coins) {
	ctx := testing.GetContext()
	ctx.ChainID = "dev"
	ctx.Height = 100
	ctx.Time = time.Unix(ts, 0)
	ctx.OriginCaller = caller
	ctx.CurrentRealm = testing.NewUserRealm(caller)
	ctx.OriginSend = send
	testing.SetContext(ctx)
}

func assertErr(t *testing.T, label string, want error, fn func()) {
	t.Helper()
	r := revive(fn)
	if r == nil {
		t.Fatalf("%s: expected panic", label)
	}
	err, ok := r.(error)
	if !ok || !errors.Is(err, want) {
		t.Fatalf("%s: expected %v, got %v", label, want, r)
	}
}

func TestSafeModeOriginSendExportsAndAdmin(cur realm, t *testing.T) {
	engAddr := chain.PackageAddress("gno.land/r/ausd/cdp_engine")
	alice := chain.PackageAddress("gno.land/r/test/unit_alice")
	guard := chain.PackageAddress("gno.land/r/test/unit_guard")
	newAdm := chain.PackageAddress("gno.land/r/test/unit_newadm")
	adm := Admin()

	setUnitCtx(oracle_v2.Admin(), 1700000105, nil)
	oracle_v2.AddSigner(cross(cur), unitSignerPub, "u-s1")
	oracle_v2.SetThreshold(cross(cur), 1)
	oracle_v2.RegisterFeed(cross(cur), "GNOT/USD", 8, 300, 1500, 3000, 300, 300, 30, 60, 32)
	oracle_v2.UpdatePricePacked(cross(cur), "GNOT/USD", unitGnot200T0)

	setUnitCtx(oracle_adapter.Admin(), 1700000105, nil)
	oracle_adapter.ConfigureFeed(cross(cur), "GNOT/USD", 300, 0, 3600)

	setUnitCtx(ausd.Admin(), 1700000105, nil)
	ausd.SetMinter(cross(cur), engAddr, true)
	ausd.SetGlobalDebtCap(cross(cur), 10_000_000_000_000)

	setUnitCtx(stability_pool.Admin(), 1700000105, nil)
	stability_pool.SetEngineAddress(cross(cur), engAddr)

	setUnitCtx(adm, 1700000105, nil)
	SetGuardian(cross(cur), guard)
	// Test RegisterBranchParams scalar CLI wrapper (matching deploy-onyx.ps1!)
	RegisterBranchParams(
		cross(cur),
		"ugnot", "NATIVE_UGNOT", "GNOT", "", 6, "GNOT/USD", "",
		15000, 18000, 11500, 100_000_000, 10_000_000,
		500, 50, 50, 5000, 604800, 500_000_000_000, 43200, 50, 500,
	)

	// 1. Valid direct user open (cross-realm non-user OriginSend rejection is tested in ugnot_cdp_filetest.gno)
	send := chain.Coins{{Denom: "ugnot", Amount: 500_000_000}}
	testing.IssueCoins(engAddr, send)
	setUnitCtx(alice, 1700000105, send)
	vid := OpenVaultUgnot(cross(cur), 200_000_000, 400, unitGnot200T0)
	if vid != 1 || !HasVault(vid) {
		t.Fatalf("expected vault 1")
	}

	// 3. Oracle Safe Mode: pause adapter -> OpenVault/Mint/WithdrawCollateral/in-cooldown rate-spam blocked, Repay & CloseVault STILL WORK!
	setUnitCtx(oracle_adapter.Admin(), 1700000105, nil)
	oracle_adapter.EmergencyPause(cross(cur))

	setUnitCtx(alice, 1700000105, nil)
	assertErr(t, "mint blocked in Safe Mode", types.ErrOracleSafeMode, func() {
		AdjustVault(cross(cur), vid, 0, 0, 50_000_000, 0, 400, true, "")
	})
	assertErr(t, "withdraw blocked in Safe Mode", types.ErrOracleSafeMode, func() {
		AdjustVault(cross(cur), vid, 0, 10_000_000, 0, 0, 400, true, "")
	})
	assertErr(t, "in-cooldown rate toggle blocked in Safe Mode", types.ErrOracleSafeMode, func() {
		AdjustVault(cross(cur), vid, 0, 0, 0, 0, 5_000, true, "")
	})
	// Repay works during Oracle Safe Mode!
	ausd.Approve(cross(cur), engAddr, 250_000_000)
	AdjustVault(cross(cur), vid, 0, 0, 0, 50_000_000, 400, true, "")
	if GetVault(vid).PrincipalDebt != 150_000_000 {
		t.Fatalf("repay failed in Safe Mode")
	}

	// Unpause adapter -> regression tests for cooldown rate-toggle security (#43 CRITICAL)
	setUnitCtx(oracle_adapter.Admin(), 1700000105, nil)
	oracle_adapter.SetPaused(cross(cur), false)

	// (a) UpdateDelegatedRate MUST reject inside 7-day cooldown (no delegate cooldown fee griefing/minting)
	del := chain.PackageAddress("gno.land/r/test/unit_delegate")
	setUnitCtx(alice, 1700000105, nil)
	SetRateDelegate(cross(cur), vid, del, 100, 5_000, true)
	setUnitCtx(del, 1700000105, nil)
	assertErr(t, "delegate blocked during 7d cooldown", types.ErrMaxFeeExceeded, func() {
		UpdateDelegatedRate(cross(cur), vid, 5_000)
	})

	// (b) Cooldown rate toggle MUST reject if it would breach branch DebtCapAusd
	setUnitCtx(adm, 1700000105, nil)
	SetBranchDebtCap(cross(cur), "ugnot", 150_000_000)
	setUnitCtx(alice, 1700000105, nil)
	assertErr(t, "cooldown rate fee blocked by DebtCap", types.ErrDebtCapExceeded, func() {
		AdjustVault(cross(cur), vid, 0, 0, 0, 0, 5_000, true, unitGnot200T0)
	})
	setUnitCtx(adm, 1700000105, nil)
	SetBranchDebtCap(cross(cur), "ugnot", 500_000_000_000)

	// (c) Cooldown rate toggle MUST reject if paused globally
	EmergencyPause(cross(cur))
	setUnitCtx(alice, 1700000105, nil)
	assertErr(t, "cooldown rate fee blocked when paused", types.ErrPaused, func() {
		AdjustVault(cross(cur), vid, 0, 0, 0, 0, 5_000, true, unitGnot200T0)
	})
	setUnitCtx(adm, 1700000105, nil)
	SetPaused(cross(cur), false)

	// (d) Cooldown rate toggle MUST reject if it would breach MCR (open tight vault near MCR/CCR & spam 5000 bps)
	// 500 GNOT ($1000 @ $2.00): max debt for 180% CCR is 555.5 aUSD -> borrow 545 aUSD (+10 gas = 555, ICR=180.18%).
	// Setting 5000 bps inside 7d adds ~5.22 aUSD fee (total debt ~560.22 -> ICR=178.5% < 180% CCR in recovery or < MCR when pushed).
	// Set a branch near MCR by withdrawing collateral down to 150.2% ICR first (branch TCR stays > 180% thanks to vid #1):
	setUnitCtx(alice, 1700000105, nil)
	// Alice vid #1 has 500 GNOT ($1000), 150 aUSD debt. Withdraw to 121 GNOT ($242 vs 160 debt = 151.25% ICR),
	// wait: branch TCR = 242/150 = 161% < 180% CCR (Recovery Mode) so withdraw is bounded by CCR (180%);
	// open vault #2 with 2000 GNOT ($4000) / 100 aUSD so branch TCR >> 180% CCR, then trim vid #1 to 150.6% ICR!
	send2 := chain.Coins{{Denom: "ugnot", Amount: 2_000_000_000}}
	testing.IssueCoins(engAddr, send2)
	setUnitCtx(alice, 1700000105, send2)
	vid2 := OpenVaultUgnot(cross(cur), 100_000_000, 400, unitGnot200T0)
	setUnitCtx(alice, 1700000105, nil)
	// vid #1: 500 GNOT -> withdraw 379.5 GNOT -> leaves 120.5 GNOT ($241 vs 160 eff debt -> ICR = 150.62% >= 150% MCR)
	AdjustVault(cross(cur), vid, 0, 379_500_000, 0, 0, 400, true, unitGnot200T0)
	// Now toggling rate to 5000 bps adds ~1.438 aUSD cooldown fee -> eff debt 161.438 -> ICR = 241/161.438 = 149.28% < 150% MCR!
	assertErr(t, "cooldown rate spam blocked by MCR", types.ErrBelowMCR, func() {
		AdjustVault(cross(cur), vid, 0, 0, 0, 0, 5_000, true, unitGnot200T0)
	})
	// Close vid2 to restore single-vault state for export checks below
	ausd.Approve(cross(cur), engAddr, 250_000_000)
	CloseVault(cross(cur), vid2, "")

	for _, check := range []struct {
		name, out, sub string
	}{
		{"ExportBranchesJSON", ExportBranchesJSON(), `"branch_id":"ugnot"`},
		{"ExportEngineJSON", ExportEngineJSON(), `"vault_count":1`},
		{"ExportBranchJSON", ExportBranchJSON("ugnot"), `"mcr_bps":15000`},
		{"ExportVaultJSON", ExportVaultJSON(vid), `"annual_rate_bps":400`},
		{"ExportVaultsJSON", ExportVaultsJSON("ugnot", 0, 50), `"id":1`},
		{"ExportVaultsByOwnerJSON", ExportVaultsByOwnerJSON(alice), alice.String()},
		{"ExportRateCurveJSON", ExportRateCurveJSON("ugnot", 50), `"rate_bps":400`},
		{"ExportSolvencyStatelessJSON", ExportSolvencyStatelessJSON(""), `"healthy":true`},
		{"Render", Render(""), "# aUSD CDP Engine"},
	} {
		if !strings.Contains(check.out, check.sub) {
			t.Fatalf("%s missing %q: %s", check.name, check.sub, check.out)
		}
	}

	// (e) Regression (#62 HIGH): single vault CANNOT AdjustVault to push branch postTCR below CCR (180%)!
	// Right now only vid #1 (120.5 GNOT = $241, 150 aUSD debt -> ICR=150.62%) is open, let's top up so ICR > 180% first:
	// Actually vid #1 is at 150.62% ICR (< CCR), so first close vid #1? Even better: test right after opening a fresh 196% vault!
	send3 := chain.Coins{{Denom: "ugnot", Amount: 500_000_000}}
	testing.IssueCoins(engAddr, send3)
	setUnitCtx(alice, 1700000105, send3)
	// First restore vid #1 to 500 GNOT ($1000 / 150 = 666% TCR) so branch is NOT in recovery mode before testing postTCR < CCR
	AdjustVault(cross(cur), vid, 500_000_000, 0, 0, 0, 400, true, "")
	// Now vid #1 has 620.5 GNOT ($1241) and 150 aUSD (+10 gas = 160 eff).
	// Attempting to withdraw 495 GNOT leaves 125.5 GNOT ($251): ICR = 251/160 = 156.8% (>= 150% MCR),
	// BUT branch postTCR = 251/150 = 167.3% < 180% CCR -> MUST panic ErrBelowCCR!
	assertErr(t, "AdjustVault cannot push branch postTCR below CCR", types.ErrBelowCCR, func() {
		AdjustVault(cross(cur), vid, 0, 495_000_000, 0, 0, 400, true, unitGnot200T0)
	})

	// (f) H-02 Regression: ausd.MintPaused & saturated GlobalDebtCap MUST NOT brick Repay/CloseVault,
	// AND must NEVER forgive accrued borrow interest (minted via MintAccruedInterest).
	assertErr(t, "no-op AdjustVault rejected (H-02)", types.ErrInvalidAmount, func() {
		AdjustVault(cross(cur), vid, 0, 0, 0, 0, 400, true, "")
	})
	setUnitCtx(ausd.Admin(), 1700086505, nil) // +1 full day elapsed -> interest accrues
	ausd.SetMintPaused(cross(cur), true)
	setUnitCtx(alice, 1700086505, nil)
	ausd.Approve(cross(cur), engAddr, 250_000_000)
	AdjustVault(cross(cur), vid, 0, 0, 0, 10_000_000, 400, true, "")
	if gotD1 := GetVault(vid).PrincipalDebt; gotD1 != 140_016_439 || CheckInvariants() != nil {
		t.Fatalf("repay must preserve accrued interest (got %d, want 140016439) while ausd.MintPaused == true", gotD1)
	}
	setUnitCtx(ausd.Admin(), 1700172905, nil) // +2 days elapsed, cap == current supply (headroom == 0)
	ausd.SetMintPaused(cross(cur), false)
	origCap := ausd.GlobalDebtCap()
	ausd.SetGlobalDebtCap(cross(cur), uint64(ausd.TotalSupply()))
	setUnitCtx(alice, 1700172905, nil)
	AdjustVault(cross(cur), vid, 0, 0, 0, 10_000_000, 400, true, "")
	if gotD2 := GetVault(vid).PrincipalDebt; gotD2 != 130_031_784 || CheckInvariants() != nil {
		t.Fatalf("repay must preserve accrued interest (got %d, want 130031784) when GlobalDebtCap headroom == 0", gotD2)
	}
	setUnitCtx(ausd.Admin(), 1700172905, nil)
	ausd.SetGlobalDebtCap(cross(cur), origCap)
	// Give Alice 1 aUSD to cover the 31,784 micro-aUSD accrued interest owed on CloseVault.
	setUnitCtx(engAddr, 1700172905, nil)
	ausd.Mint(cross(cur), alice, 1_000_000)

	// CloseVault works even if Oracle Safe Mode is re-enabled!
	setUnitCtx(oracle_adapter.Admin(), 1700172905, nil)
	oracle_adapter.EmergencyPause(cross(cur))
	setUnitCtx(alice, 1700172905, nil)
	CloseVault(cross(cur), vid, "")
	if HasVault(vid) || CheckInvariants() != nil {
		t.Fatalf("CloseVault in Safe Mode failed")
	}

	// 4. Guardian pause & 2-step Admin handover
	setUnitCtx(guard, 1700172905, nil)
	EmergencyPause(cross(cur))
	if !Paused() {
		t.Fatalf("expected paused")
	}
	assertErr(t, "guardian cannot unpause", types.ErrUnauthorized, func() { SetPaused(cross(cur), false) })
	setUnitCtx(adm, 1700172905, nil)
	SetPaused(cross(cur), false)
	ProposeAdmin(cross(cur), newAdm)
	setUnitCtx(alice, 1700172905, nil)
	assertErr(t, "wrong acceptor", types.ErrUnauthorized, func() { AcceptAdmin(cross(cur)) })
	setUnitCtx(newAdm, 1700172905, nil)
	AcceptAdmin(cross(cur))
	if Admin() != newAdm {
		t.Fatalf("admin handover failed")
	}
}
