// PKGPATH: gno.land/r/ausd/por_bridge_guard_ft
package por_bridge_guard_ft

import (
	"chain"
	"errors"
	"testing"
	"time"

	"gno.land/p/ausd/types"
	"gno.land/r/astrooracle/oracle_v2"
	"gno.land/r/astrooracle/por_v2"
	"gno.land/r/ausd/ausd"
	"gno.land/r/ausd/cdp_engine"
	"gno.land/r/ausd/mock_bridged/mock_weth"
	"gno.land/r/ausd/oracle_adapter"
	"gno.land/r/ausd/stability_pool"
)

const (
	sPub           = "8923e454c89e2083e155b924b53fe9d433bba8fd553b04930f447729555f2388"
	gnot200T0      = "200000000,1700000100,8923e454c89e2083e155b924b53fe9d433bba8fd553b04930f447729555f2388,8ab9aa6fb9209c41e6a3ebb7a95d672791def3fe502195c1733988ba2a737986580335bce0a7a904ada6239544ff1c6c093cf65f7c6296383d96aafce7e3ef0c"
	gnot200T300    = "200000000,1700000300,8923e454c89e2083e155b924b53fe9d433bba8fd553b04930f447729555f2388,d2c42bcf400df394c4fdfd98b589d1a926768a0644dafeea0ab85563796839179defb0e15c2d994986f6abb2065de5685c6010b63258df8cdeb119f4b755b402"
	eth3000T0      = "300000000000,1700000100,8923e454c89e2083e155b924b53fe9d433bba8fd553b04930f447729555f2388,6ff54f7d44b8cfd25c47003149cc3f7ac761909d85a5a7d277769385e48609b2d4322479db672a86f6e4e1dcc1ff2045aafce6fc610d69099515dd0d4bc30007"
	eth3000T200    = "300000000000,1700000300,8923e454c89e2083e155b924b53fe9d433bba8fd553b04930f447729555f2388,cd15dacbc965b31c1a4261f21690ba7f0f3751dc7dc84c8a73f69506c7f699c2bbab796541a55c539100430328c95fdf76c9c6c24a843c25b6803a494a246e0e"
	wethPoRHealthy = "10150000000|10000000000|100000000|1700000100|8923e454c89e2083e155b924b53fe9d433bba8fd553b04930f447729555f2388|39f48da19b4c34f66806bc001f144f5d9fd4d1b9fe50b7fac21c0a4a85e6fe60866e05df88f161b00d9e998fd373e8b3e481b34b843b771221f057f341b0a00d"
	wethPoR92      = "9200000000|10000000000|100000000|1700000300|8923e454c89e2083e155b924b53fe9d433bba8fd553b04930f447729555f2388|83c7dd3ee4ffae67adcf27e874783ec543cb0d2d0d19bb8e183acc1b4fcd2b5f8cb51b1f2613c86b0e032f8a6b835f3b09e51d64355ada66543cd2026fa17f08"
)

func setCtx(caller address, height, ts int64, send chain.Coins) {
	ctx := testing.GetContext()
	ctx.ChainID = "dev"
	ctx.Height = height
	ctx.Time = time.Unix(ts, 0)
	ctx.OriginCaller = caller
	ctx.CurrentRealm = testing.NewUserRealm(caller)
	ctx.OriginSend = send
	testing.SetContext(ctx)
}

func assertPanicIs(label string, want error, fn func()) {
	r := revive(fn)
	if r == nil {
		panic(label + ": expected panic")
	}
	err, ok := r.(error)
	if !ok || !errors.Is(err, want) {
		panic(label + ": wrong error")
	}
}

func assertInv(label string) {
	if err := cdp_engine.CheckInvariants(); err != nil {
		panic(label + ": invariant failed: " + err.Error())
	}
}

func main(cur realm) {
	engAddr := chain.PackageAddress("gno.land/r/ausd/cdp_engine")
	alice := chain.PackageAddress("gno.land/r/test/por_alice")
	bob := chain.PackageAddress("gno.land/r/test/por_bob")
	holder := chain.PackageAddress("gno.land/r/test/por_holder")

	// 0. Bootstrap oracle_v2 + por_v2 (WETH_BRIDGE at 101.5% healthy) + cdp_engine ("ugnot" & "weth")
	setCtx(oracle_v2.Admin(), 100, 1700000105, nil)
	oracle_v2.AddSigner(cross(cur), sPub, "por-s1")
	oracle_v2.SetThreshold(cross(cur), 1)
	oracle_v2.RegisterFeed(cross(cur), "GNOT/USD", 8, 300, 1500, 3000, 300, 300, 30, 60, 32)
	oracle_v2.RegisterFeed(cross(cur), "ETH/USD", 8, 300, 1500, 3000, 300, 300, 30, 60, 32)
	oracle_v2.UpdatePricePacked(cross(cur), "GNOT/USD", gnot200T0)
	oracle_v2.UpdatePricePacked(cross(cur), "ETH/USD", eth3000T0)

	por_v2.ConfigureReserveFeed(cross(cur), "WETH_BRIDGE", "wETH", "Union-ZK-IBC-Demo", "BRIDGED", 8, 10000, 200, 0)
	por_v2.UpdateReservePacked(cross(cur), "WETH_BRIDGE", wethPoRHealthy)

	setCtx(oracle_adapter.Admin(), 100, 1700000105, nil)
	oracle_adapter.ConfigureFeed(cross(cur), "GNOT/USD", 300, 0, 3600)
	oracle_adapter.ConfigureFeed(cross(cur), "ETH/USD", 300, 0, 3600)

	setCtx(ausd.Admin(), 100, 1700000105, nil)
	ausd.SetMinter(cross(cur), engAddr, true)
	ausd.SetGlobalDebtCap(cross(cur), 10_000_000_000_000)

	setCtx(stability_pool.Admin(), 100, 1700000105, nil)
	stability_pool.SetEngineAddress(cross(cur), engAddr)

	setCtx(cdp_engine.Admin(), 100, 1700000105, nil)
	cdp_engine.RegisterBranch(cross(cur), types.DefaultUgnotBranchConfig())
	cdp_engine.RegisterBranch(cross(cur), types.DefaultWethBranchConfig(mock_weth.GetRegistryKey(), 8))

	// Fund Alice with 5 wETH (8 decimals = 500_000_000)
	setCtx(mock_weth.Admin(), 101, 1700000105, nil)
	mock_weth.AdminMint(cross(cur), alice, 500_000_000)

	// 1. While WETH_BRIDGE is healthy (101.5%), Alice opens a wETH vault (1 wETH = $3000, mint 1000 aUSD)
	setCtx(alice, 102, 1700000105, nil)
	mock_weth.Approve(cross(cur), engAddr, 500_000_000)
	wethVault := cdp_engine.OpenVaultGRC20(cross(cur), "weth", 100_000_000, 1_000_000_000, 400, eth3000T0)
	// Alice transfers 500 aUSD to holder
	ausd.Transfer(cross(cur), holder, 500_000_000)
	assertInv("after healthy weth vault open")

	// 1b. AUD-12 Regression: stale/expired PoR attestation & manual pause MUST NOT let a
	// permissionless caller shut down a solvent branch!
	setCtx(holder, 110, 1700000305, nil) // PoR MaxAgeSec=200 expired (1700000100+200 < 1700000305), while eth3000T200 is fresh!
	assertPanicIs("stale attestation cannot shutdown solvent weth branch", types.ErrBelowMCR, func() {
		cdp_engine.TriggerBranchShutdown(cross(cur), "weth", eth3000T200)
	})
	setCtx(oracle_v2.Admin(), 110, 1700000305, nil)
	por_v2.SetReserveManualPause(cross(cur), "WETH_BRIDGE", true)
	setCtx(holder, 110, 1700000305, nil)
	assertPanicIs("manual pause cannot permissionless shutdown solvent weth branch", types.ErrBelowMCR, func() {
		cdp_engine.TriggerBranchShutdown(cross(cur), "weth", eth3000T200)
	})
	setCtx(oracle_v2.Admin(), 110, 1700000305, nil)
	por_v2.SetReserveManualPause(cross(cur), "WETH_BRIDGE", false)

	// 2. Stress Scenario 2: Bridge Exploit! WETH_BRIDGE reserves drop to 92% -> por_v2 AutoPaused = true!
	setCtx(oracle_v2.Admin(), 110, 1700000305, nil)
	por_v2.UpdateReservePacked(cross(cur), "WETH_BRIDGE", wethPoR92)

	// Attempting to open a NEW wETH vault or expand debt / withdraw collateral on wETH MUST PANIC ErrBridgeUnhealthy!
	setCtx(alice, 111, 1700000305, nil)
	assertPanicIs("weth open blocked on 92% PoR", types.ErrBridgeUnhealthy, func() {
		cdp_engine.OpenVaultGRC20(cross(cur), "weth", 100_000_000, 500_000_000, 400, eth3000T200)
	})
	assertPanicIs("weth mint blocked on 92% PoR", types.ErrBridgeUnhealthy, func() {
		cdp_engine.AdjustVault(cross(cur), wethVault, 0, 0, 100_000_000, 0, 400, false, eth3000T200)
	})
	assertPanicIs("weth withdraw blocked on 92% PoR", types.ErrBridgeUnhealthy, func() {
		cdp_engine.AdjustVault(cross(cur), wethVault, 0, 10_000_000, 0, 0, 400, false, eth3000T200)
	})

	// Cooldown rate toggle on bridged branch MUST also be blocked by por_guard when bridge is at 92%!
	assertPanicIs("weth cooldown rate spam blocked on 92% PoR", types.ErrBridgeUnhealthy, func() {
		cdp_engine.AdjustVault(cross(cur), wethVault, 0, 0, 0, 0, 5_000, false, eth3000T200)
	})

	// 3. Branch Isolation: "ugnot" branch MUST stay 100% operational despite wETH bridge exploit!
	bobSend := chain.Coins{{Denom: "ugnot", Amount: 500_000_000}}
	testing.IssueCoins(engAddr, bobSend)
	setCtx(bob, 112, 1700000305, bobSend)
	ugnotVault := cdp_engine.OpenVaultUgnot(cross(cur), 300_000_000, 350, gnot200T300)
	if !cdp_engine.HasVault(ugnotVault) || ausd.BalanceOf(bob) != 300_000_000 {
		panic("ugnot branch must work unaffected during wETH bridge circuit breaker")
	}
	assertInv("after bridge trip + ugnot isolation check")

	// 4. TriggerBranchShutdown("weth") (permissionless because bridge is attested undercollateralized!)
	// Par-capped: 1000 aUSD + 200s continuous interest (253 micro-aUSD @ 4%) @ $3000/wETH reserves 33_333_341 wETH wei,
	// leaving 66_666_658 wETH equity strictly protected for Alice (ClaimShutdownSurplus)!
	setCtx(holder, 113, 1700000305, nil)
	cdp_engine.TriggerBranchShutdown(cross(cur), "weth", eth3000T200)
	if !cdp_engine.GetBranchConfig("weth").Shutdown || cdp_engine.GetBranchConfig("ugnot").Shutdown {
		panic("only weth branch should enter shutdown")
	}
	if cdp_engine.GetBranchState("weth").ShutdownRedeemableColl != 33_333_341 {
		panic("expected par-capped ShutdownRedeemableColl == 33_333_341")
	}

	// Holder redeems 500 aUSD at $1.00 par for 16_666_666 (~0.16666666 wETH = $500)
	ausd.Approve(cross(cur), engAddr, 500_000_000)
	gotWeth := cdp_engine.RedeemFromShutdownBranch(cross(cur), "weth", 500_000_000)
	if gotWeth != 16_666_666 || mock_weth.BalanceOf(holder) != 16_666_666 {
		panic("unexpected shutdown par-capped wETH payout")
	}
	// Regression (#43 MED + AUD-12): redeeming MORE aUSD than remaining redeemable collateral MUST clamp burned aUSD proportionally
	// and NEVER touch Alice's remaining surplus!
	setCtx(bob, 113, 1700000305, nil)
	ausd.Transfer(cross(cur), alice, 200_000_000)
	setCtx(alice, 113, 1700000305, nil)
	aliceAusdPre := ausd.BalanceOf(alice)
	ausd.Approve(cross(cur), engAddr, 600_000_000)
	gotWeth2 := cdp_engine.RedeemFromShutdownBranch(cross(cur), "weth", 600_000_000)
	if gotWeth2 != 16_666_675 {
		panic("expected remaining 16_666_675 on clamped shutdown redeem")
	}
	if aliceAusdPre-ausd.BalanceOf(alice) != 500_000_253 {
		panic("must burn only 500_000_253 proportional to remaining par collateral + accrued interest, not full 600 aUSD")
	}
	// Regression (#62 HIGH): once ShutdownRedeemableColl reaches 0, further redeems MUST panic ErrNothingToRedeem!
	assertPanicIs("shutdown redeem rejected once redeemable pool empty", types.ErrNothingToRedeem, func() {
		cdp_engine.RedeemFromShutdownBranch(cross(cur), "weth", 10_000_000)
	})
	// CloseVault on shut-down wETH branch is blocked (use ClaimShutdownSurplus instead)
	setCtx(alice, 114, 1700000305, nil)
	assertPanicIs("close blocked after branch shutdown", types.ErrBranchShutdown, func() {
		cdp_engine.CloseVault(cross(cur), wethVault, "")
	})
	// Non-owner cannot claim Alice's surplus; Alice reclaims her 66_666_658 wETH equity!
	setCtx(holder, 114, 1700000305, nil)
	assertPanicIs("non-owner cannot ClaimShutdownSurplus", types.ErrUnauthorized, func() {
		cdp_engine.ClaimShutdownSurplus(cross(cur), wethVault)
	})
	setCtx(alice, 114, 1700000305, nil)
	aliceWethPre := mock_weth.BalanceOf(alice)
	surplus := cdp_engine.ClaimShutdownSurplus(cross(cur), wethVault)
	if surplus != 66_666_658 || mock_weth.BalanceOf(alice)-aliceWethPre != 66_666_658 {
		panic("alice must recover her full overcollateralized shutdown equity")
	}
	if cdp_engine.HasVault(wethVault) || cdp_engine.GetBranchVaultCount("weth") != 0 {
		panic("wethVault must be deleted cleanly after ClaimShutdownSurplus")
	}

	// "ugnot" branch STILL adjusts & closes normally!
	setCtx(bob, 115, 1700000305, nil)
	cdp_engine.AdjustVault(cross(cur), ugnotVault, 0, 0, 50_000_000, 0, 350, true, gnot200T300)
	if ausd.BalanceOf(bob) != 150_000_000 {
		panic("ugnot branch must still mint after weth shutdown")
	}

	assertInv("final")
	println("POR_BRIDGE_GUARD_FILETEST_OK")
}

// Output:
// POR_BRIDGE_GUARD_FILETEST_OK
