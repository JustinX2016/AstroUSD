// PKGPATH: gno.land/r/ausd/ugnot_cdp_ft
package ugnot_cdp_ft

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
	sPub         = "8923e454c89e2083e155b924b53fe9d433bba8fd553b04930f447729555f2388"
	gnot200T0    = "200000000,1700000100,8923e454c89e2083e155b924b53fe9d433bba8fd553b04930f447729555f2388,8ab9aa6fb9209c41e6a3ebb7a95d672791def3fe502195c1733988ba2a737986580335bce0a7a904ada6239544ff1c6c093cf65f7c6296383d96aafce7e3ef0c"
	gnot200T1d   = "200000000,1700086500,8923e454c89e2083e155b924b53fe9d433bba8fd553b04930f447729555f2388,d1b5fefdcd1ec1fe882f6225c0ab779b3b066ded6ccfcd73353e5f97e177e1443796c57f71982d1773f3fce6c32390c86608c563a0a6da2acc90630dfc06240b"
	gnot100Crash = "100000000,1700086510,8923e454c89e2083e155b924b53fe9d433bba8fd553b04930f447729555f2388,9edc202e1126cf002b301208165fe415297be260ac1034d53a6e2aeb7fccc9a8205d5a5fba72bd03d637e4a555e22aca3e29d3a7064748740ce45bb418234409"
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

func assertInv(label string) {
	if err := cdp_engine.CheckInvariants(); err != nil {
		panic(label + ": invariant failed: " + err.Error())
	}
}

func main(cur realm) {
	engAddr := chain.PackageAddress("gno.land/r/ausd/cdp_engine")
	spAddr := chain.PackageAddress("gno.land/r/ausd/stability_pool")

	alice := chain.PackageAddress("gno.land/r/test/ugnot_alice")
	bob := chain.PackageAddress("gno.land/r/test/ugnot_bob")
	spDep := chain.PackageAddress("gno.land/r/test/ugnot_sp")
	keeper := chain.PackageAddress("gno.land/r/test/ugnot_keeper")
	eco := chain.PackageAddress("gno.land/r/test/ugnot_eco")

	// 0. Bootstrap oracle_v2 (allow 60% deviation so -50% GNOT crash stress test commits cleanly)
	setCtx(oracle_v2.Admin(), 100, 1700000105, nil)
	oracle_v2.AddSigner(cross(cur), sPub, "cdp-s1")
	oracle_v2.SetThreshold(cross(cur), 1)
	oracle_v2.RegisterFeed(cross(cur), "GNOT/USD", 8, 300, 5000, 5000, 0, 300, 30, 60, 32)
	oracle_v2.UpdatePricePacked(cross(cur), "GNOT/USD", gnot200T0)

	setCtx(oracle_adapter.Admin(), 100, 1700000105, nil)
	oracle_adapter.ConfigureFeed(cross(cur), "GNOT/USD", 300, 0, 3600)

	setCtx(ausd.Admin(), 100, 1700000105, nil)
	ausd.SetMinter(cross(cur), engAddr, true)
	ausd.SetGlobalDebtCap(cross(cur), 10_000_000_000_000)

	setCtx(stability_pool.Admin(), 100, 1700000105, nil)
	stability_pool.SetEngineAddress(cross(cur), engAddr)

	setCtx(cdp_engine.Admin(), 100, 1700000105, nil)
	cdp_engine.SetEcosystemTreasury(cross(cur), eco)
	cdp_engine.RegisterBranch(cross(cur), types.DefaultUgnotBranchConfig())
	assertInv("bootstrap")

	// 0b. Cross-realm OriginSend spoof guard: a code realm calling OpenVaultUgnot MUST panic ErrOriginSendNotAllowed!
	ctxSpoof := testing.GetContext()
	ctxSpoof.ChainID = "dev"
	ctxSpoof.Height = 101
	ctxSpoof.Time = time.Unix(1700000105, 0)
	ctxSpoof.OriginCaller = alice
	ctxSpoof.CurrentRealm = testing.NewCodeRealm("gno.land/r/evil/caller")
	ctxSpoof.OriginSend = chain.Coins{{Denom: "ugnot", Amount: 500_000_000}}
	testing.SetContext(ctxSpoof)
	if r := revive(func() { cdp_engine.OpenVaultUgnot(cross(cur), 200_000_000, 400, gnot200T0) }); r == nil {
		panic("expected cross-realm OriginSend call to be rejected")
	}

	// 1. Alice opens Vault #1: 500 GNOT ($1000 @ $2.00), mints 500 aUSD (+10 gas reserve = 510 debt, ICR=196% >= 180% CCR) at 10% rate
	collAlice := chain.Coins{{Denom: "ugnot", Amount: 500_000_000}}
	testing.IssueCoins(engAddr, collAlice)
	setCtx(alice, 101, 1700000105, collAlice)
	v1 := cdp_engine.OpenVaultUgnot(cross(cur), 500_000_000, 1_000, gnot200T0)

	// Bob opens Vault #2 (whale, very safe): 2000 GNOT ($4000), mints 500 aUSD (ICR=784%) at 5% rate
	collBob := chain.Coins{{Denom: "ugnot", Amount: 2_000_000_000}}
	testing.IssueCoins(engAddr, collBob)
	setCtx(bob, 101, 1700000105, collBob)
	v2 := cdp_engine.OpenVaultUgnot(cross(cur), 500_000_000, 500, gnot200T0)
	assertInv("after opens")

	// 2. SP Depositor puts 200 aUSD into UGNOT Stability Pool (intentionally < Alice's 510 debt so liquidation exercises BOTH SP depletion AND Debt Redistribution!)
	setCtx(bob, 102, 1700000105, nil)
	ausd.Transfer(cross(cur), spDep, 200_000_000)
	setCtx(spDep, 102, 1700000105, nil)
	ausd.Approve(cross(cur), spAddr, 200_000_000)
	stability_pool.Deposit(cross(cur), "ugnot", 200_000_000)
	assertInv("after SP deposit")

	// 3. Advance 1 full day (86400s): Alice adjusts (+50 GNOT add, then withdraws 50 GNOT -> accrues 1 day interest split 75% SP / 15% Reserve / 10% Eco)
	add50 := chain.Coins{{Denom: "ugnot", Amount: 50_000_000}}
	testing.IssueCoins(engAddr, add50)
	setCtx(alice, 200, 1700086505, add50)
	cdp_engine.AdjustVault(cross(cur), v1, 50_000_000, 0, 0, 0, 1_000, true, gnot200T1d)
	setCtx(alice, 201, 1700086505, nil)
	cdp_engine.AdjustVault(cross(cur), v1, 0, 50_000_000, 0, 0, 1_000, true, gnot200T1d)

	if cdp_engine.ProtocolReserveAusd() == 0 || ausd.BalanceOf(eco) == 0 {
		panic("expected non-zero protocol reserve & ecosystem interest share")
	}
	if stability_pool.GetDepositorPosition("ugnot", spDep).YieldGainAusd == 0 {
		panic("expected SP depositor to earn 75% borrow interest share")
	}
	assertInv("after 1d interest accrual")

	// 4. Stress Scenario 1: GNOT crashes -50% ($2.00 -> $1.00)!
	// Alice's Vault #1: 500 GNOT = $500 vs ~510.13 aUSD debt -> ICR ~98% < 150% MCR!
	// Bob's Vault #2: 2000 GNOT = $2000 vs ~510 aUSD debt -> ICR ~392% (healthy!)
	ro := banker.NewReadonlyBanker()
	keeperAusdPre := ausd.BalanceOf(keeper)
	keeperGnotPre := ro.GetCoins(keeper).AmountOf("ugnot")

	setCtx(keeper, 210, 1700086515, nil)
	nLiq := cdp_engine.LiquidateBatch(cross(cur), "ugnot", "1,2", gnot100Crash)
	if nLiq != 1 {
		panic("expected exactly 1 vault liquidated")
	}
	if cdp_engine.HasVault(v1) || !cdp_engine.HasVault(v2) {
		panic("expected v1 liquidated and v2 surviving")
	}
	// Keeper got 10 aUSD gas reserve + 0.5% ugnot tip
	if ausd.BalanceOf(keeper)-keeperAusdPre != 10_000_000 {
		panic("keeper did not receive 10 aUSD gas reserve")
	}
	if ro.GetCoins(keeper).AmountOf("ugnot")-keeperGnotPre != 2_500_000 {
		panic("keeper did not receive 0.5% ugnot tip")
	}
	// SP was fully depleted (200 aUSD -> 0, Epoch++), SP depositor earned GNOT collateral gain
	if stability_pool.GetTotalDeposits("ugnot") != 0 {
		panic("expected SP depleted to 0")
	}
	spPos := stability_pool.GetDepositorPosition("ugnot", spDep)
	if spPos.CompoundedAusd != 0 || spPos.CollateralGain == 0 {
		panic("expected SP depositor to have 0 compounded deposit and >0 GNOT gain")
	}
	// Surviving Bob received Debt Redistribution (L_Coll > 0, L_Debt > 0)
	brSt := cdp_engine.GetBranchState("ugnot")
	if brSt.RedistCollPerDebt == "0" || brSt.RedistDebtPerDebt == "0" {
		panic("expected non-zero redistribution accumulators")
	}
	assertInv("after -50% crash liquidation + redistribution")

	// 5. SP Depositor claims gains (exiting cleanly -> triggers empty-pool dust sweep)
	setCtx(spDep, 211, 1700086515, nil)
	stability_pool.ClaimGains(cross(cur), "ugnot")
	assertInv("after SP claim")

	// 6. Bob closes Vault #2 (repays original principal + redistributed debt + accrued interest) -> verify 100% AVL cleanup!
	// Fund Bob with enough aUSD (Alice transfers 500 aUSD, Keeper transfers 10 aUSD, SP/Eco cover ~0.2 aUSD interest)
	setCtx(alice, 212, 1700086515, nil)
	ausd.Transfer(cross(cur), bob, 500_000_000)
	setCtx(keeper, 212, 1700086515, nil)
	ausd.Transfer(cross(cur), bob, 10_000_000)
	setCtx(engAddr, 212, 1700086515, nil)
	ausd.Mint(cross(cur), bob, 5_000_000) // small market buy to cover accrued interest owed to Reserve/Eco/SP
	setCtx(bob, 212, 1700086515, nil)
	ausd.Approve(cross(cur), engAddr, 900_000_000)
	bobGnotPre := ro.GetCoins(bob).AmountOf("ugnot")
	cdp_engine.CloseVault(cross(cur), v2, "")

	if cdp_engine.HasVault(v2) || cdp_engine.GetBranchVaultCount("ugnot") != 0 {
		panic("expected 0 vaults after CloseVault AVL cleanup")
	}
	// Bob received his 2000 GNOT + redistributed collateral from Alice's vault!
	if ro.GetCoins(bob).AmountOf("ugnot")-bobGnotPre <= 2_000_000_000 {
		panic("expected Bob to receive redistributed collateral on close")
	}
	assertInv("final")
	println("UGNOT_CDP_FILETEST_OK")
}

// Output:
// UGNOT_CDP_FILETEST_OK
