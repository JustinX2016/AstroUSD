// PKGPATH: gno.land/r/ausd/redemption_queue_ft
package redemption_queue_ft

import (
	"chain"
	"chain/banker"
	"testing"
	"time"

	"gno.land/p/ausd/types"
	"gno.land/r/astrooracle/oracle_v2"
	"gno.land/r/ausd/ausd"
	"gno.land/r/ausd/cdp_engine"
	"gno.land/r/ausd/oracle_adapter"
	"gno.land/r/ausd/stability_pool"
)

const (
	sPub        = "8923e454c89e2083e155b924b53fe9d433bba8fd553b04930f447729555f2388"
	gnot200T0   = "200000000,1700000100,8923e454c89e2083e155b924b53fe9d433bba8fd553b04930f447729555f2388,8ab9aa6fb9209c41e6a3ebb7a95d672791def3fe502195c1733988ba2a737986580335bce0a7a904ada6239544ff1c6c093cf65f7c6296383d96aafce7e3ef0c"
	gnot200T100 = "200000000,1700000200,8923e454c89e2083e155b924b53fe9d433bba8fd553b04930f447729555f2388,d98dd6d49bcaa5f4405170116d3c6e19d39d69b50f225b3af93bf96ffcceaf78026ef2fffb00b3e561e1a7bf5d03bfc5ad7f5f40d9333d238546577d6f601b08"
	gnot200T12h = "200000000,1700043400,8923e454c89e2083e155b924b53fe9d433bba8fd553b04930f447729555f2388,2d6ceb5691b7c66d8df7d9f0137c40b891037bf2f454bfcf5f0203158b4b6edd92d138db2a2b298c0cff18e5a3d1064715392995be0e918d09bae848684e8e05"
	gnot200T7d  = "200000000,1700605000,8923e454c89e2083e155b924b53fe9d433bba8fd553b04930f447729555f2388,2ccef3206abebf2607a55b60e7e1364198efcfa9c3e1274e499c0b25d7572e1b5f83b75385d3d3e27c9c69ea37475988c72f53e769b5c9d228a960168c32c803"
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

func assertPanics(label string, fn func()) {
	if r := revive(fn); r == nil {
		panic(label + ": expected panic")
	}
}

func assertInv(label string) {
	if err := cdp_engine.CheckInvariants(); err != nil {
		panic(label + ": invariant failed: " + err.Error())
	}
}

func main(cur realm) {
	engAddr := chain.PackageAddress("gno.land/r/ausd/cdp_engine")
	redeemer := chain.PackageAddress("gno.land/r/test/rq_redeemer")
	delegate := chain.PackageAddress("gno.land/r/test/rq_delegate")
	reserve := chain.PackageAddress("gno.land/r/test/rq_reserve")

	users := []address{
		chain.PackageAddress("gno.land/r/test/rq_u1"),
		chain.PackageAddress("gno.land/r/test/rq_u2"),
		chain.PackageAddress("gno.land/r/test/rq_u3"),
		chain.PackageAddress("gno.land/r/test/rq_u4"),
		chain.PackageAddress("gno.land/r/test/rq_u5"),
	}
	// Intentionally open vaults in UNSORTED rate order: 600, 100, 1000, 250, 400 bps!
	rates := []uint64{600, 100, 1000, 250, 400}

	// 0. Bootstrap
	setCtx(oracle_v2.Admin(), 100, 1700000105, nil)
	oracle_v2.AddSigner(cross(cur), sPub, "rq-s1")
	oracle_v2.SetThreshold(cross(cur), 1)
	oracle_v2.RegisterFeed(cross(cur), "GNOT/USD", 8, 300, 1500, 3000, 300, 300, 30, 60, 32)
	oracle_v2.UpdatePricePacked(cross(cur), "GNOT/USD", gnot200T0)

	setCtx(oracle_adapter.Admin(), 100, 1700000105, nil)
	oracle_adapter.ConfigureFeed(cross(cur), "GNOT/USD", 300, 0, 3600)

	setCtx(ausd.Admin(), 100, 1700000105, nil)
	ausd.SetMinter(cross(cur), engAddr, true)
	ausd.SetGlobalDebtCap(cross(cur), 10_000_000_000_000)

	setCtx(stability_pool.Admin(), 100, 1700000105, nil)
	stability_pool.SetEngineAddress(cross(cur), engAddr)

	setCtx(cdp_engine.Admin(), 100, 1700000105, nil)
	cdp_engine.SetProtocolReserve(cross(cur), reserve)
	cdp_engine.RegisterBranch(cross(cur), types.DefaultUgnotBranchConfig())

	// 1. Open 5 vaults (each 500 GNOT = $1000, mint 200 aUSD -> ICR 476%)
	vids := make([]uint64, 5)
	for i := 0; i < 5; i++ {
		send := chain.Coins{{Denom: "ugnot", Amount: 500_000_000}}
		testing.IssueCoins(engAddr, send)
		setCtx(users[i], 101, 1700000105, send)
		vids[i] = cdp_engine.OpenVaultUgnot(cross(cur), 200_000_000, rates[i], gnot200T0)
		// Send 150 aUSD from each user to redeemer (750 aUSD total)
		setCtx(users[i], 101, 1700000105, nil)
		ausd.Transfer(cross(cur), redeemer, 150_000_000)
	}
	assertInv("after 5 vault opens")

	// 2. Redeem 450 aUSD: MUST hit strictly ascending rates:
	//    vids[1] (100 bps, 200 aUSD -> fully closed!),
	//    vids[3] (250 bps, 200 aUSD -> fully closed!),
	//    vids[4] (400 bps, 50 aUSD -> partially reduced to ~150 aUSD!),
	//    vids[0] (600 bps) and vids[2] (1000 bps) MUST BE UNTOUCHED!
	ro := banker.NewReadonlyBanker()
	resPre := ro.GetCoins(reserve).AmountOf("ugnot")
	setCtx(redeemer, 110, 1700000205, nil)
	ausd.Approve(cross(cur), engAddr, 750_000_000)

	// Tight maxFeeBps rejects cleanly (450/1000 = 45% redeemed -> baseRate clamped at MaxRedeemFeeBps-MinRedeemFeeBps = 450 bps -> fee 500 bps)
	// H-03: $0.01 dust redemption MUST panic ErrInvalidAmount (below MinRedeemAusd).
	assertPanics("dust redeem rejected (H-03)", func() {
		cdp_engine.Redeem(cross(cur), "ugnot", 10_000, 500, 10, gnot200T100)
	})
	assertPanics("maxFeeBps exceeded", func() {
		cdp_engine.Redeem(cross(cur), "ugnot", 450_000_000, 100, 10, gnot200T100)
	})
	netColl := cdp_engine.Redeem(cross(cur), "ugnot", 450_000_000, 500, 10, gnot200T100)
	if netColl == 0 {
		panic("expected >0 collateral from redeem")
	}
	if ro.GetCoins(reserve).AmountOf("ugnot") <= resPre {
		panic("expected redemption fee routed to protocol reserve")
	}
	if cdp_engine.HasVault(vids[1]) || cdp_engine.HasVault(vids[3]) {
		panic("lowest-rate vaults (100 bps, 250 bps) must be fully redeemed & closed")
	}
	if !cdp_engine.HasVault(vids[4]) || cdp_engine.GetVault(vids[4]).PrincipalDebt >= 160_000_000 {
		panic("400 bps vault must be partially redeemed")
	}
	if cdp_engine.GetVault(vids[0]).PrincipalDebt != 200_000_000 || cdp_engine.GetVault(vids[2]).PrincipalDebt != 200_000_000 {
		panic("higher-rate vaults (600 bps, 1000 bps) must remain untouched")
	}
	baseAfter1 := cdp_engine.GetBranchState("ugnot").RedeemBaseRateBps
	if baseAfter1 != 450 {
		panic("expected RedeemBaseRateBps clamped at MaxRedeemFeeBps-MinRedeemFeeBps (450 bps)")
	}
	assertInv("after ascending redemption")

	// 3. Advance 12h (2 * 6h half-lives): small redeem observes baseRate decayed exponentially!
	setCtx(redeemer, 200, 1700043405, nil)
	cdp_engine.Redeem(cross(cur), "ugnot", 10_000_000, 500, 10, gnot200T12h)
	baseAfter12h := cdp_engine.GetBranchState("ugnot").RedeemBaseRateBps
	if baseAfter12h >= baseAfter1 || baseAfter12h < baseAfter1/4 {
		panic("expected exponential half-life decay on RedeemBaseRateBps")
	}
	// 3b. Regression (#62 CRITICAL — MIN_NET_DEBT rule): vids[4] now has ~140 aUSD debt (MinDebtAusd = 100 aUSD).
	// Redeeming (v4Debt - 1) micro-aUSD would leave 1 micro-aUSD dust if unguarded and permanently DoS future redeems!
	// With MIN_NET_DEBT enforcement, vids[4] is capped at >= 100 aUSD (taking ~40 aUSD) and the remainder spills into vids[0] (600 bps).
	v4Pre := cdp_engine.GetVault(vids[4]).PrincipalDebt
	cdp_engine.Redeem(cross(cur), "ugnot", v4Pre-1, 500, 10, gnot200T12h)
	v4Post := cdp_engine.GetVault(vids[4]).PrincipalDebt
	if v4Post != 0 && v4Post < 100_000_000 {
		panic("MIN_NET_DEBT violated: partial redemption created sub-MinDebt dust vault")
	}
	assertInv("after 12h decay + MIN_NET_DEBT redemption")

	// 4. 7-day Rate-Change Anti-Spam Cooldown Fee on vids[0] (600 bps -> 750 bps, then down-jump 750 -> 50 still charges max(old,new)=750 bps!)
	debtBefore := cdp_engine.GetVault(vids[0]).PrincipalDebt
	setCtx(users[0], 201, 1700043405, nil)
	cdp_engine.AdjustVault(cross(cur), vids[0], 0, 0, 0, 0, 750, true, "")
	debtAfterSpam := cdp_engine.GetVault(vids[0]).PrincipalDebt
	if debtAfterSpam-debtBefore < 140_000 {
		panic("expected 7-day upfront rate-change cooldown fee")
	}
	// ECON-05: Down-jump 750 -> 50 inside 7d charges on max(750, 50) = 750 bps (~0.144+ aUSD), NOT 50 bps (~0.0096 aUSD).
	cdp_engine.AdjustVault(cross(cur), vids[0], 0, 0, 0, 0, 50, true, "")
	debtAfterDownJump := cdp_engine.GetVault(vids[0]).PrincipalDebt
	if debtAfterDownJump-debtAfterSpam < 140_000 {
		panic("expected ECON-05 down-jump cooldown fee charged on max(old, new) == 750 bps")
	}
	assertInv("after cooldown spam fee")

	// 5. Auto-Rate Delegate: owner sets delegate bounded to [300, 800] bps on vids[2]
	setCtx(users[2], 202, 1700043405, nil)
	cdp_engine.SetRateDelegate(cross(cur), vids[2], delegate, 300, 800, true)

	// Delegate CANNOT adjust collateral/debt via AdjustVault!
	setCtx(delegate, 203, 1700043405, nil)
	assertPanics("delegate cannot call AdjustVault", func() {
		cdp_engine.AdjustVault(cross(cur), vids[2], 0, 1_000_000, 0, 0, 500, true, gnot200T12h)
	})
	// Delegate CANNOT set rate outside [300, 800] bps!
	assertPanics("delegate below min", func() { cdp_engine.UpdateDelegatedRate(cross(cur), vids[2], 250) })
	assertPanics("delegate above max", func() { cdp_engine.UpdateDelegatedRate(cross(cur), vids[2], 900) })

	// Advance past 7-day cooldown (604800s): delegate updates rate to 550 bps with ZERO cooldown fee!
	setCtx(delegate, 300, 1700605005, nil)
	cdp_engine.UpdateDelegatedRate(cross(cur), vids[2], 550)
	if cdp_engine.GetVault(vids[2]).AnnualRateBps != 550 {
		panic("expected delegated rate updated to 550 bps")
	}
	// Non-delegate rejected
	setCtx(redeemer, 301, 1700605005, nil)
	assertPanics("non-delegate rejected", func() { cdp_engine.UpdateDelegatedRate(cross(cur), vids[2], 500) })

	assertInv("final")
	println("REDEMPTION_QUEUE_FILETEST_OK")
}

// Output:
// REDEMPTION_QUEUE_FILETEST_OK
