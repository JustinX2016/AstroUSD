// PKGPATH: gno.land/r/ausd/p0_p1_security_ft
package p0_p1_security_ft

import (
	"chain"
	"chain/banker"
	"errors"
	"strconv"
	"strings"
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
	gnot100Crash   = "100000000,1700086510,8923e454c89e2083e155b924b53fe9d433bba8fd553b04930f447729555f2388,9edc202e1126cf002b301208165fe415297be260ac1034d53a6e2aeb7fccc9a8205d5a5fba72bd03d637e4a555e22aca3e29d3a7064748740ce45bb418234409"
	eth3000T0      = "300000000000,1700000100,8923e454c89e2083e155b924b53fe9d433bba8fd553b04930f447729555f2388,6ff54f7d44b8cfd25c47003149cc3f7ac761909d85a5a7d277769385e48609b2d4322479db672a86f6e4e1dcc1ff2045aafce6fc610d69099515dd0d4bc30007"
	wethPoRHealthy = "10150000000|10000000000|100000000|1700000100|8923e454c89e2083e155b924b53fe9d433bba8fd553b04930f447729555f2388|39f48da19b4c34f66806bc001f144f5d9fd4d1b9fe50b7fac21c0a4a85e6fe60866e05df88f161b00d9e998fd373e8b3e481b34b843b771221f057f341b0a00d"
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
		panic(label + ": expected " + want.Error() + ", got " + err.Error())
	}
}

func assertInv(label string) {
	if err := cdp_engine.CheckInvariants(); err != nil {
		panic(label + ": invariant failed: " + err.Error())
	}
}

func main(cur realm) {
	engAddr := chain.PackageAddress("gno.land/r/ausd/cdp_engine")
	spAddr := chain.PackageAddress("gno.land/r/ausd/stability_pool")

	owner1 := chain.PackageAddress("gno.land/r/test/p0_owner1")
	owner2 := chain.PackageAddress("gno.land/r/test/p0_owner2")
	owner3 := chain.PackageAddress("gno.land/r/test/p0_owner3")
	wOwner := chain.PackageAddress("gno.land/r/test/p0_wowner")
	spUgnot := chain.PackageAddress("gno.land/r/test/p0_sp_ugnot")
	earlySP := chain.PackageAddress("gno.land/r/test/p0_sp_early")
	sniperSP := chain.PackageAddress("gno.land/r/test/p0_sp_sniper")
	redeemer := chain.PackageAddress("gno.land/r/test/p0_redeemer")
	keeper := chain.PackageAddress("gno.land/r/test/p0_keeper")
	donor := chain.PackageAddress("gno.land/r/test/p0_donor")

	// 0. Bootstrap all realms at t0 = 1700000105.
	setCtx(oracle_v2.Admin(), 100, 1700000105, nil)
	oracle_v2.AddSigner(cross(cur), sPub, "p0-s1")
	oracle_v2.SetThreshold(cross(cur), 1)
	oracle_v2.RegisterFeed(cross(cur), "GNOT/USD", 8, 300, 5000, 5000, 0, 300, 30, 3600, 32)
	oracle_v2.RegisterFeed(cross(cur), "ETH/USD", 8, 300, 5000, 5000, 0, 300, 30, 3600, 32)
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

	// 1. ECON-04 (same-block bridge supply guard):
	// por_v2 attests 101.5 wETH reserves; an infinite bridge mint (105 wETH total supply)
	// MUST panic ErrBridgeUnhealthy on OpenVaultGRC20 in the SAME block!
	setCtx(mock_weth.Admin(), 101, 1700000105, nil)
	mock_weth.AdminMint(cross(cur), wOwner, 10_500_000_000) // 105 wETH > 101.5 wETH reserves
	setCtx(wOwner, 101, 1700000105, nil)
	mock_weth.Approve(cross(cur), engAddr, 10_500_000_000)
	assertPanicIs("ECON-04 same-block over-mint rejected", types.ErrBridgeUnhealthy, func() {
		cdp_engine.OpenVaultGRC20(cross(cur), "weth", 100_000_000, 500_000_000, 400, eth3000T0)
	})
	// Burn excess mock_weth back down to 5 wETH so WETH_BRIDGE is backed > 20x.
	setCtx(mock_weth.Admin(), 101, 1700000105, nil)
	mock_weth.AdminBurn(cross(cur), wOwner, 10_000_000_000)
	setCtx(wOwner, 101, 1700000105, nil)
	w1 := cdp_engine.OpenVaultGRC20(cross(cur), "weth", 100_000_000, 1_000_000_000, 1000, eth3000T0) // 10% APR for ECON-06
	if w1 == 0 {
		panic("expected w1")
	}
	ausd.Transfer(cross(cur), earlySP, 500_000_000)

	// 2. ECON-04 (1h leaky-bucket mint velocity cap): cap ugnot at 400 aUSD/hr.
	setCtx(cdp_engine.Admin(), 102, 1700000105, nil)
	cdp_engine.SetBranchMintVelocityCap(cross(cur), "ugnot", 400_000_000)

	// Open v1 (154 GNOT, 100 aUSD, 100 bps) -> will be 140% ICR at $1.00 (liquidatable with 40% borrower equity).
	c1 := chain.Coins{{Denom: "ugnot", Amount: 154_000_000}}
	testing.IssueCoins(engAddr, c1)
	setCtx(owner1, 102, 1700000105, c1)
	v1 := cdp_engine.OpenVaultUgnot(cross(cur), 100_000_000, 100, gnot200T0)

	// Open v2 (1000 GNOT, 200 aUSD, 300 bps) -> healthy survivor at $1.00.
	c2 := chain.Coins{{Denom: "ugnot", Amount: 1_000_000_000}}
	testing.IssueCoins(engAddr, c2)
	setCtx(owner2, 102, 1700000105, c2)
	v2 := cdp_engine.OpenVaultUgnot(cross(cur), 200_000_000, 300, gnot200T0)

	// Open v3 (115 GNOT, 100 aUSD, 400 bps) -> 209% at $2.00; 104.5% at $1.00 for Layer 3 test (totals 400 aUSD minted).
	c3 := chain.Coins{{Denom: "ugnot", Amount: 115_000_000}}
	testing.IssueCoins(engAddr, c3)
	setCtx(owner3, 102, 1700000105, c3)
	v3 := cdp_engine.OpenVaultUgnot(cross(cur), 100_000_000, 400, gnot200T0)

	// Next mint exceeds 400 aUSD/hr leaky-bucket cap -> panics ErrMintVelocityExceeded!
	c4 := chain.Coins{{Denom: "ugnot", Amount: 200_000_000}}
	testing.IssueCoins(engAddr, c4)
	setCtx(owner2, 102, 1700000105, c4)
	assertPanicIs("ECON-04 mint velocity cap enforced", types.ErrMintVelocityExceeded, func() {
		cdp_engine.OpenVaultUgnot(cross(cur), 100_000_000, 300, gnot200T0)
	})
	setCtx(cdp_engine.Admin(), 102, 1700000105, nil)
	cdp_engine.SetBranchMintVelocityCap(cross(cur), "ugnot", 0)

	// 3. ECON-08: Branch TCR includes LiqGasReserveAusd!
	// Coll = 1269 GNOT ($2538), Principal = 400 aUSD, GasReserves = 30 aUSD -> effDebt = 430 aUSD -> TCR = 59023 bps (vs 63450 bps without gas).
	brJSON := cdp_engine.ExportBranchJSON("ugnot")
	if !strings.Contains(brJSON, `"tcr_bps":59023`) {
		panic("ECON-08: ExportBranchJSON must include TotalGasReserveAusd in tcr_bps: " + brJSON)
	}

	// Fund spUgnot (50 aUSD), earlySP (500 aUSD into weth), redeemer (50 aUSD), and donor (50 aUSD).
	setCtx(owner1, 103, 1700000105, nil)
	ausd.Transfer(cross(cur), spUgnot, 50_000_000)
	setCtx(owner2, 103, 1700000105, nil)
	ausd.Transfer(cross(cur), redeemer, 50_000_000)
	ausd.Transfer(cross(cur), donor, 50_000_000)
	setCtx(spUgnot, 103, 1700000105, nil)
	ausd.Approve(cross(cur), spAddr, 50_000_000)
	stability_pool.Deposit(cross(cur), "ugnot", 50_000_000)

	setCtx(earlySP, 103, 1700000105, nil)
	ausd.Approve(cross(cur), spAddr, 500_000_000)
	stability_pool.Deposit(cross(cur), "weth", 500_000_000)
	assertInv("after t0 setup")

	// 4. Advance +1 day (ts = 1700086515): GNOT crashes to $1.00 (gnot100Crash)!
	// H-04: v1 (100 bps, ICR=140% < 150% MCR) MUST BE SKIPPED by Redeem; v2 (300 bps, ICR=476%) is redeemed instead!
	setCtx(redeemer, 200, 1700086515, nil)
	ausd.Approve(cross(cur), engAddr, 50_000_000)
	v1PreDebt := cdp_engine.GetVault(v1).PrincipalDebt
	cdp_engine.Redeem(cross(cur), "ugnot", 50_000_000, 500, 10, gnot100Crash)
	if cdp_engine.GetVault(v1).PrincipalDebt < v1PreDebt || cdp_engine.GetVault(v1).Collateral != 154_000_000 {
		panic("H-04: Redeem stripped underwater v1 (< MCR) instead of skipping!")
	}
	if cdp_engine.GetVault(v2).PrincipalDebt >= 160_000_000 {
		panic("H-04: Redeem did not advance past underwater v1 to solvent v2")
	}

	// 5. ECON-01: Partial-SP liquidation of v1 (50 aUSD SP < ~110 aUSD debt, v2/v3 survive for Layer 2)!
	// Total seized collateral MUST be capped at debt * 1.05 (~115.5 GNOT), refunding owner1 surplus equity (~37.7 GNOT)!
	ro := banker.NewReadonlyBanker()
	owner1GnotPre := ro.GetCoins(owner1).AmountOf("ugnot")
	setCtx(keeper, 201, 1700086515, nil)
	cdp_engine.LiquidateBatch(cross(cur), "ugnot", strconv.FormatUint(v1, 10), gnot100Crash)
	owner1Surplus := ro.GetCoins(owner1).AmountOf("ugnot") - owner1GnotPre
	if owner1Surplus < 35_000_000 {
		panic("ECON-01: partial-SP liquidation confiscated owner1 borrower equity! surplus=" + strconv.FormatInt(owner1Surplus, 10))
	}
	assertInv("after ECON-01 partial-SP liquidation")

	// 6. ECON-03: TopUpProtocolReserve + Layer 3 auto-shutdown retains solvent collateral without BadDebtAusd!
	setCtx(donor, 202, 1700086515, nil)
	ausd.Approve(cross(cur), engAddr, 5_000_000)
	resPre := cdp_engine.ProtocolReserveAusd()
	cdp_engine.TopUpProtocolReserve(cross(cur), 5_000_000)
	if cdp_engine.ProtocolReserveAusd()-resPre != 5_000_000 {
		panic("ECON-03: TopUpProtocolReserve did not increase reserve")
	}

	// Close v2 so v3 is the ONLY vault left in ugnot (SP is already empty).
	setCtx(engAddr, 202, 1700086515, nil)
	ausd.Mint(cross(cur), owner2, 200_000_000)
	setCtx(owner2, 202, 1700086515, nil)
	ausd.Approve(cross(cur), engAddr, 400_000_000)
	cdp_engine.CloseVault(cross(cur), v2, "")

	// Liquidate v3 alone at $1.00 (v3 has 115 GNOT + redist Coll > totalDebt): triggers Layer 3 auto-shutdown!
	setCtx(keeper, 203, 1700086515, nil)
	cdp_engine.LiquidateBatch(cross(cur), "ugnot", strconv.FormatUint(v3, 10), gnot100Crash)
	if !cdp_engine.GetBranchConfig("ugnot").Shutdown {
		panic("ECON-03: expected Layer 3 to auto-shutdown ugnot branch instead of booking BadDebtAusd")
	}
	if !strings.Contains(cdp_engine.ExportSolvencyStatelessJSON(""), `"bad_debt_ausd":0`) {
		panic("ECON-03: expected zero bad_debt_ausd when Layer 3 collateral covers debt")
	}
	if cdp_engine.GetBranchState("ugnot").ShutdownRedeemableColl == 0 {
		panic("ECON-03: expected non-zero ShutdownRedeemableColl retained for aUSD holders")
	}
	setCtx(donor, 204, 1700086515, nil)
	ausd.Approve(cross(cur), engAddr, 20_000_000)
	if outGnot := cdp_engine.RedeemFromShutdownBranch(cross(cur), "ugnot", 20_000_000); outGnot == 0 {
		panic("ECON-03: aUSD holder failed to redeem from Layer 3 auto-shutdown branch")
	}
	assertInv("after ECON-03 Layer 3 auto-shutdown")

	// 7. ECON-06: Continuous branch interest streaming defeats 30-day late SP sniper on "weth"!
	// Advance 30 days (2_592_000s) WITHOUT touching vault w1: sniper deposits 5,000 aUSD into "weth" SP.
	// Note: w1 is untouched; sniper's Deposit calls syncBranchInterest BEFORE snapshotting sniper!
	setCtx(engAddr, 300, 1700086515+2_592_000, nil)
	ausd.Mint(cross(cur), sniperSP, 5_000_000_000)
	setCtx(sniperSP, 301, 1700086515+2_592_000, nil)
	ausd.Approve(cross(cur), spAddr, 5_000_000_000)
	stability_pool.Deposit(cross(cur), "weth", 5_000_000_000)

	earlyPos := stability_pool.GetDepositorPosition("weth", earlySP)
	sniperPos := stability_pool.GetDepositorPosition("weth", sniperSP)
	if earlyPos.YieldGainAusd < 5_000_000 || sniperPos.YieldGainAusd != 0 {
		panic("ECON-06: late SP sniper stole backdated interest! early=" +
			strconv.FormatUint(earlyPos.YieldGainAusd, 10) + " sniper=" + strconv.FormatUint(sniperPos.YieldGainAusd, 10))
	}
	assertInv("final")
	println("P0_P1_SECURITY_FILETEST_OK")
}

// Output:
// P0_P1_SECURITY_FILETEST_OK
