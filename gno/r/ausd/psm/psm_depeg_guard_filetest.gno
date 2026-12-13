// PKGPATH: gno.land/r/ausd/psm_filetest
package psm_filetest

import (
	"chain"
	"errors"
	"testing"
	"time"

	"gno.land/p/ausd/types"
	"gno.land/r/astrooracle/oracle_v2"
	"gno.land/r/astrooracle/por_v2"
	"gno.land/r/ausd/ausd"
	"gno.land/r/ausd/mock_bridged/mock_ibcusdc"
	"gno.land/r/ausd/psm"
)

const (
	t0 int64 = 1700000000

	// Deterministic Ed25519 fixtures on chain "dev".
	testSignerPub = "6a8be80e443fa79a2c22baa66ae28309c7f75f4e18c471cb423b9fb7996d34d1"
	usdc985       = "98500000,1700000100,6a8be80e443fa79a2c22baa66ae28309c7f75f4e18c471cb423b9fb7996d34d1,4d10575c8259f2eb88d2f2775a5e61a571b599a8dbb701022b8d131b20f8ff0cea6f6962dafaf7c370811c0b53a46b5a81b0aa4cf2034ed84a67c72b87a69602"
	usdc95        = "95000000,1700000110,6a8be80e443fa79a2c22baa66ae28309c7f75f4e18c471cb423b9fb7996d34d1,372cbfb3d10f744d00cd90484b9d574d08c4e48c07eb3b709e21f64a53326b72221c4c10d06a10085a6d21350aa1d739c2a62571b2ef09c906e539098dba4705"
	usdc100       = "100000000,1700000120,6a8be80e443fa79a2c22baa66ae28309c7f75f4e18c471cb423b9fb7996d34d1,85c0b1ba719c43d51189c35b157a1727e80919124b7d5da4855ec14dd03caea1e9a68fd78a0fb69241b9cc946c13e61878918497ac8e664b52d29801e225fa0b"
	usdcFull      = "1000000000000|1000000000000|100000000|1700000100|6a8be80e443fa79a2c22baa66ae28309c7f75f4e18c471cb423b9fb7996d34d1|072c29d565be7f99cec8ba4c41d2bc774ddf78b46fb30a397090cee9965ce8732863b5cd8422a578e46f41b2845953bcda89b89c0a40ceb77af0e74b6a44cd02"

	psmTestSignerPub  = "778b5187cc0c1dbcf905fd4858d99129fa8b7f91c646e54c2c27d3f769c9dbca"
	usdcBridgeUnder92 = "920000000000|1000000000000|100000000|1700000120|778b5187cc0c1dbcf905fd4858d99129fa8b7f91c646e54c2c27d3f769c9dbca|719738abf9dab49e3698539cd8bb29aaa927f2065c751e6ec0cc5338aec7ef30798ce8063e364a1bdefb3e996d10f92026d6c812a851d511fc532e5af6d31b07"
)

func setActor(caller address, unixSec, height int64) {
	ctx := testing.GetContext()
	ctx.ChainID = "dev"
	ctx.Height = height
	ctx.Time = time.Unix(unixSec, 0)
	ctx.OriginCaller = caller
	ctx.CurrentRealm = testing.NewUserRealm(caller)
	testing.SetContext(ctx)
}

func assertPanicIs(label string, target error, fn func()) {
	r := revive(fn)
	if r == nil {
		panic(label + ": expected panic, got none")
	}
	err, ok := r.(error)
	if !ok || !errors.Is(err, target) {
		panic(label + ": unexpected panic")
	}
}

func assertInvariants(label string) {
	if err := psm.CheckInvariants(); err != nil {
		panic(label + ": invariant failed: " + err.Error())
	}
}

func main(cur realm) {
	psmAddr := chain.PackageAddress("gno.land/r/ausd/psm")
	cdpVaults := chain.PackageAddress("gno.land/r/test/filetest_cdp_vaults")
	reserve := chain.PackageAddress("gno.land/r/test/filetest_reserve")
	alice := chain.PackageAddress("gno.land/r/test/filetest_alice")
	bob := chain.PackageAddress("gno.land/r/test/filetest_bob")

	oracleAdm := oracle_v2.Admin()
	ausdAdm := ausd.Admin()
	psmAdm := psm.Admin()
	usdcAdm := mock_ibcusdc.Admin()

	// 1. Seed oracle_v2 signers, USDC/USD feed, and IBCUSDC_BRIDGE PoR feed.
	setActor(oracleAdm, t0+105, 100)
	oracle_v2.AddSigner(cross(cur), testSignerPub, "s1")
	setActor(oracleAdm, t0+105, 100)
	oracle_v2.AddSigner(cross(cur), psmTestSignerPub, "s2")
	setActor(oracleAdm, t0+105, 100)
	oracle_v2.SetThreshold(cross(cur), 1)
	setActor(oracleAdm, t0+105, 100)
	oracle_v2.RegisterFeed(cross(cur), "USDC/USD", 8, 300, 1000, 2500, 300, 60, 15, 30, 8)
	setActor(oracleAdm, t0+105, 100)
	por_v2.ConfigureReserveFeed(cross(cur), "IBCUSDC_BRIDGE", "ibcUSDC", "IBC Escrow", "STABLECOIN", 6, 10000, 3600, 1_000_000_000_000)

	// Publish healthy 100% PoR attestation.
	setActor(alice, t0+105, 101)
	por_v2.UpdateReservePacked(cross(cur), "IBCUSDC_BRIDGE", usdcFull)

	// 2. Configure ibcUSDC in PSM first at t0-90_000, seed 100k supply organically so 24h ramp matures by t0+105.
	setActor(ausdAdm, t0-90_000, 101)
	ausd.SetGlobalDebtCap(cross(cur), 10_000_000_000_000)
	setActor(ausdAdm, t0-90_000, 101)
	ausd.SetMinter(cross(cur), cdpVaults, true)
	setActor(ausdAdm, t0-90_000, 101)
	ausd.SetMinter(cross(cur), psmAddr, true)

	// 3. Configure ibcUSDC in PSM: MinFeedUsd8=$0.985, 10 bps in/out, HardCap=40k aUSD, MaxSupplyBps=2500 (25%).
	setActor(psmAdm, t0-90_000, 102)
	psm.SetProtocolReserve(cross(cur), reserve)
	psm.ConfigureAsset(
		cross(cur),
		"ibcUSDC",
		mock_ibcusdc.GetRegistryKey(),
		6,
		"USDC/USD",
		"IBCUSDC_BRIDGE",
		98_500_000,
		10,
		10,
		40_000_000_000,
		2500,
		false,
		false,
	)
	setActor(cdpVaults, t0-90_000, 102)
	ausd.Mint(cross(cur), bob, 100_000_000_000) // 100,000 aUSD organic supply at t0-90_000
	setActor(alice, t0+105, 102)
	psm.SyncSupplyReference(cross(cur))
	assertInvariants("bootstrap")

	// Fund Alice with 100,000 ibcUSDC and approve PSM.
	setActor(usdcAdm, t0+105, 102)
	mock_ibcusdc.AdminMint(cross(cur), alice, 100_000_000_000)
	setActor(alice, t0+105, 102)
	mock_ibcusdc.Approve(cross(cur), psmAddr, 100_000_000_000)

	// 4. Healthy SwapInToAUSD at $0.985: base 10 bps + 150 bps dynamic depeg surcharge = 160 bps (160 aUSD fee, 9,840 net aUSD)!
	netAusd := psm.SwapInToAUSD(cross(cur), "ibcUSDC", 10_000_000_000, 9_840_000_000, usdc985)
	assertInvariants("healthy_swap_in")
	println("healthy_swap_in_net_ausd:", netAusd)

	// 5a. Dynamic <= 25% MaxSupplyBps cap rejects excess (supply=110k -> 25% cap=27.5k; 10k + 18k > 27.5k).
	setActor(alice, t0+105, 103)
	assertPanicIs("dynamic_cap", types.ErrPSMCapExceeded, func() {
		psm.SwapInToAUSD(cross(cur), "ibcUSDC", 18_000_000_000, 0, "")
	})
	println("dynamic_cap_blocked: true")

	// 5b. AUD-14 Flash-inflation resistance: flash-minting +200k aUSD at dt=0 MUST NOT bypass 27.5k cap!
	setActor(cdpVaults, t0+105, 103)
	ausd.Mint(cross(cur), bob, 200_000_000_000) // instantaneous supply=310k, but damped ref stays 110k at dt=0!
	setActor(alice, t0+105, 103)
	assertPanicIs("flash_inflation_blocked", types.ErrPSMCapExceeded, func() {
		psm.SwapInToAUSD(cross(cur), "ibcUSDC", 18_000_000_000, 0, "")
	})
	assertInvariants("caps_checked")
	println("flash_cap_blocked: true")

	// 6. USDC depeg ($0.95 < $0.985): SwapInToAUSD panics ErrStablecoinDepegged while SwapOutFromAUSD succeeds!
	setActor(alice, t0+115, 104)
	assertPanicIs("usdc_depeg", types.ErrStablecoinDepegged, func() {
		psm.SwapInToAUSD(cross(cur), "ibcUSDC", 1_000_000_000, 0, usdc95)
	})
	println("depeg_swap_in_blocked: true")

	ausd.Approve(cross(cur), psmAddr, 9_840_000_000)
	depegOut := psm.SwapOutFromAUSD(cross(cur), "ibcUSDC", 2_000_000_000, 1_998_000_000)
	assertInvariants("depeg_swap_out")
	println("depeg_swap_out_ibcusdc:", depegOut)

	// 7. IBCUSDC_BRIDGE PoR undercollateralized (92% < 100%): SwapInToAUSD panics ErrBridgeUnhealthy
	//    even with $1.00 USDC price, while SwapOutFromAUSD STILL succeeds!
	setActor(alice, t0+125, 105)
	por_v2.UpdateReservePacked(cross(cur), "IBCUSDC_BRIDGE", usdcBridgeUnder92)
	assertPanicIs("por_unhealthy", types.ErrBridgeUnhealthy, func() {
		psm.SwapInToAUSD(cross(cur), "ibcUSDC", 1_000_000_000, 0, usdc100)
	})
	println("por_swap_in_blocked: true")

	porOut := psm.SwapOutFromAUSD(cross(cur), "ibcUSDC", 3_000_000_000, 2_997_000_000)
	assertInvariants("por_swap_out")
	println("por_swap_out_ibcusdc:", porOut)

	println("final_minted_ausd:", psm.GetAssetMinted("ibcUSDC"))
	println("final_custody_ibcusdc:", psm.GetAssetCustody("ibcUSDC"))
	println("final_accrued_fees_ausd:", psm.AccruedFeesAusd())
	println("invariants_ok:", psm.CheckInvariants() == nil)
}

// Output:
// healthy_swap_in_net_ausd: 9840000000
// dynamic_cap_blocked: true
// flash_cap_blocked: true
// depeg_swap_in_blocked: true
// depeg_swap_out_ibcusdc: 1998000000
// por_swap_in_blocked: true
// por_swap_out_ibcusdc: 2997000000
// final_minted_ausd: 5005000000
// final_custody_ibcusdc: 5005000000
// final_accrued_fees_ausd: 165000000
// invariants_ok: true
