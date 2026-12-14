package stability_pool

import (
	"chain"
	"chain/banker"
	"strings"
	"testing"
	"time"

	"gno.land/p/ausd/fp"
	"gno.land/p/ausd/types"
	"gno.land/r/ausd/ausd"
	"gno.land/r/ausd/mock_bridged/mock_weth"
)

func setCtx(caller address, unix int64) {
	ctx := testing.GetContext()
	ctx.ChainID = "dev"
	ctx.Height = 100
	ctx.Time = time.Unix(unix, 0)
	ctx.OriginCaller = caller
	ctx.CurrentRealm = testing.NewUserRealm(caller)
	testing.SetContext(ctx)
}

func mustPanic(t *testing.T, label string, want error, fn func()) {
	t.Helper()
	r := revive(fn)
	if r == nil {
		t.Fatalf("%s: expected panic", label)
	}
	if want != nil {
		if e, ok := r.(error); !ok || e.Error() != want.Error() {
			t.Fatalf("%s: expected %q, got %v", label, want.Error(), r)
		}
	}
}

func checkInv(t *testing.T, label string) {
	t.Helper()
	if err := CheckInvariants(); err != nil {
		t.Fatalf("%s: invariant failed: %v", label, err)
	}
}

func TestStabilityPoolComprehensive(cur realm, t *testing.T) {
	spAddr := chain.PackageAddress("gno.land/r/ausd/stability_pool")
	engine := chain.PackageAddress("gno.land/r/ausd/cdp_engine")
	reserve := chain.PackageAddress("gno.land/r/test/sp_reserve")
	alice := chain.PackageAddress("gno.land/r/test/sp_alice")
	bob := chain.PackageAddress("gno.land/r/test/sp_bob")
	charlie := chain.PackageAddress("gno.land/r/test/sp_charlie")
	guard := chain.PackageAddress("gno.land/r/test/sp_guard")
	newAdm := chain.PackageAddress("gno.land/r/test/sp_newadm")

	adm := Admin()
	ausdAdm := ausd.Admin()
	wethAdm := mock_weth.Admin()
	now := int64(1_700_000_000)

	// ---- 0. Bootstrap minters, reserve, engine, and two isolated branch pools (UGNOT + WETH)
	setCtx(ausdAdm, now)
	ausd.SetMinter(cross(cur), engine, true)
	ausd.SetGlobalDebtCap(cross(cur), 1_000_000_000_000_000) // 1B aUSD for scale stress tests

	setCtx(adm, now)
	SetProtocolReserve(cross(cur), reserve)
	SetGuardian(cross(cur), guard)
	mustPanic(t, "engine not set", types.ErrEngineNotSet, func() {
		setCtx(engine, now)
		OffsetDebt(cross(cur), "UGNOT", 1, 0)
	})
	setCtx(adm, now)
	SetEngineAddress(cross(cur), engine)
	mustPanic(t, "self as engine rejected", types.ErrInvalidAddress, func() { SetEngineAddress(cross(cur), spAddr) })
	mustPanic(t, "self as reserve rejected", types.ErrInvalidAddress, func() { SetProtocolReserve(cross(cur), spAddr) })

	// Pool registration checks
	mustPanic(t, "colon in branchID", types.ErrInvalidConfig, func() {
		RegisterPool(cross(cur), "BAD:ID", types.BranchNativeUgnot, "", 6, 0)
	})
	mustPanic(t, "native with tokenKey", types.ErrInvalidConfig, func() {
		RegisterPool(cross(cur), "UGNOT", types.BranchNativeUgnot, "k", 6, 0)
	})
	mustPanic(t, "bridged unknown token", types.ErrInvalidConfig, func() {
		RegisterPool(cross(cur), "WETH", types.BranchBridgedGRC20, "unknown.key", 8, 0)
	})

	RegisterPool(cross(cur), "UGNOT", types.BranchNativeUgnot, "", 6, 0)
	RegisterPool(cross(cur), "WETH", types.BranchBridgedGRC20, mock_weth.GetRegistryKey(), 8, 0)
	mustPanic(t, "duplicate pool", types.ErrPoolExists, func() {
		RegisterPool(cross(cur), "UGNOT", types.BranchNativeUgnot, "", 6, 0)
	})
	if !HasPool("UGNOT") || !HasPool("WETH") || HasPool("NONE") {
		t.Fatalf("HasPool mismatch")
	}
	checkInv(t, "after bootstrap")

	// ---- 1. Mint aUSD to Alice, Bob, Charlie
	setCtx(engine, now)
	ausd.Mint(cross(cur), alice, 2_000_000_000)   // 2,000 aUSD
	ausd.Mint(cross(cur), bob, 3_000_000_000)     // 3,000 aUSD
	ausd.Mint(cross(cur), charlie, 1_000_000_000) // 1,000 aUSD

	// ---- 2. MinDeposit check (anti-first-depositor inflation)
	setCtx(alice, now)
	ausd.Approve(cross(cur), spAddr, 2_000_000_000)
	mustPanic(t, "below min deposit", types.ErrBelowMinDeposit, func() {
		Deposit(cross(cur), "UGNOT", DefaultMinDepositAusd-1)
	})
	mustPanic(t, "zero deposit", types.ErrInvalidAmount, func() {
		Deposit(cross(cur), "UGNOT", 0)
	})

	// Alice deposits 1,000 aUSD into UGNOT, Bob deposits 1,000 aUSD into UGNOT,
	// Charlie deposits 500 aUSD into WETH (isolated!)
	Deposit(cross(cur), "UGNOT", 1_000_000_000)
	setCtx(bob, now)
	ausd.Approve(cross(cur), spAddr, 3_000_000_000)
	Deposit(cross(cur), "UGNOT", 1_000_000_000)
	setCtx(charlie, now)
	ausd.Approve(cross(cur), spAddr, 1_000_000_000)
	Deposit(cross(cur), "WETH", 500_000_000)

	if GetTotalDeposits("UGNOT") != 2_000_000_000 || GetTotalDeposits("WETH") != 500_000_000 {
		t.Fatalf("branch deposit isolation mismatch")
	}
	checkInv(t, "after initial deposits")

	// ---- 3. Engine-only ACL & physical arrival checks
	setCtx(alice, now)
	mustPanic(t, "non-engine OffsetDebt", types.ErrUnauthorized, func() { OffsetDebt(cross(cur), "UGNOT", 10, 0) })
	mustPanic(t, "non-engine DistributeInterest", types.ErrUnauthorized, func() { DistributeInterest(cross(cur), "UGNOT", 10) })

	setCtx(engine, now)
	// Calling OffsetDebt without sending ugnot must panic ErrFundsNotReceived
	mustPanic(t, "unfunded ugnot offset", types.ErrFundsNotReceived, func() {
		OffsetDebt(cross(cur), "UGNOT", 100_000_000, 50_000_000)
	})
	// Calling DistributeInterest without sending aUSD must panic ErrFundsNotReceived
	mustPanic(t, "unfunded yield", types.ErrFundsNotReceived, func() {
		DistributeInterest(cross(cur), "UGNOT", 10_000_000)
	})

	// ---- 4. Partial liquidation on UGNOT (50% debt offset, 500 GNOT collateral) — WETH untouched!
	testing.IssueCoins(spAddr, chain.Coins{{Denom: "ugnot", Amount: 500_000_000}})
	actual := OffsetDebt(cross(cur), "UGNOT", 1_000_000_000, 500_000_000)
	if actual != 1_000_000_000 {
		t.Fatalf("actual offset %d", actual)
	}
	// Distribute 100 aUSD interest to UGNOT
	ausd.Mint(cross(cur), spAddr, 100_000_000)
	DistributeInterest(cross(cur), "UGNOT", 100_000_000)

	// Verify strict isolation: Charlie's WETH pool unaffected
	cPos := GetDepositorPosition("WETH", charlie)
	if cPos.CompoundedAusd != 500_000_000 || cPos.CollateralGain != 0 || cPos.YieldGainAusd != 0 {
		t.Fatalf("WETH pool leaked from UGNOT: %+v", cPos)
	}

	// Verify Alice & Bob split UGNOT 50/50
	aPos := GetDepositorPosition("UGNOT", alice)
	bPos := GetDepositorPosition("UGNOT", bob)
	if aPos.CompoundedAusd != 500_000_000 || aPos.CollateralGain != 250_000_000 || aPos.YieldGainAusd != 50_000_000 {
		t.Fatalf("alice pos %+v", aPos)
	}
	if bPos.CompoundedAusd != 500_000_000 || bPos.CollateralGain != 250_000_000 || bPos.YieldGainAusd != 50_000_000 {
		t.Fatalf("bob pos %+v", bPos)
	}
	checkInv(t, "after UGNOT partial offset & yield")

	// ---- 5. M-01 Anti-JIT: Alice calling ClaimGains with collGain > 0 inside 1h cooldown MUST panic!
	ro := banker.NewReadonlyBanker()
	setCtx(alice, now+10)
	mustPanic(t, "alice ClaimGains blocked inside 1h cooldown", types.ErrWithdrawCooldown, func() {
		ClaimGains(cross(cur), "UGNOT")
	})
	aPos = GetDepositorPosition("UGNOT", alice)
	if aPos.CompoundedAusd != 500_000_000 || aPos.CollateralGain != 250_000_000 || aPos.YieldGainAusd != 50_000_000 {
		t.Fatalf("alice pos %+v", aPos)
	}

	// ---- 6. M-01 Anti-JIT: Bob CompoundYield & top-up Deposit with collGain > 0 blocked inside 1h cooldown
	bobGnotPre := ro.GetCoins(bob).AmountOf("ugnot")
	setCtx(bob, now+20)
	mustPanic(t, "bob CompoundYield blocked inside 1h cooldown", types.ErrWithdrawCooldown, func() {
		CompoundYield(cross(cur), "UGNOT")
	})
	mustPanic(t, "bob Deposit top-up with collGain blocked inside 1h cooldown", types.ErrWithdrawCooldown, func() {
		Deposit(cross(cur), "UGNOT", 10_000_000)
	})
	// Alice is also blocked inside cooldown at now+30; emergency exit bypass tested below uses paused=true.
	// Move step 7's Alice checks against pre-compound UGNOT TD (500 Alice + 500 Bob = 1000) OR run pause check first,
	// wait: Alice paused withdraw leaves 400 + Bob 500 = 900 TD before Bob compounds!
	// Even cleaner: assert CompoundYield/Deposit blocked for Bob at now+20, run step 7 pause tests, then Bob compounds at now+3600!

	// ---- 7. Anti-JIT cooldown + Pause check: Withdraw inside 1h cooldown MUST panic ErrWithdrawCooldown,
	// unless paused (emergency exit bypass!) or cooldown elapsed; ClaimGains & CompoundYield never reset cooldown!
	setCtx(alice, now+30)
	mustPanic(t, "withdraw blocked inside 1h JIT cooldown", types.ErrWithdrawCooldown, func() {
		Withdraw(cross(cur), "UGNOT", 100_000_000)
	})
	setCtx(adm, now+30)
	mustPanic(t, "negative cooldown rejected", types.ErrInvalidConfig, func() { SetWithdrawCooldown(cross(cur), "UGNOT", -1) })
	mustPanic(t, "excessive cooldown rejected", types.ErrInvalidConfig, func() {
		SetWithdrawCooldown(cross(cur), "UGNOT", types.MaxSPWithdrawCooldownSec+1)
	})
	if GetWithdrawCooldown("UGNOT") != types.DefaultSPWithdrawCooldownSec {
		t.Fatalf("cooldown mismatch %d", GetWithdrawCooldown("UGNOT"))
	}

	// Guardian pauses deposits/compounding, Withdraw & ClaimGains stay OPEN (bypassing cooldown during pause)!
	setCtx(guard, now+30)
	SetPaused(cross(cur), true)
	mustPanic(t, "guardian cannot unpause", types.ErrUnauthorized, func() { SetPaused(cross(cur), false) })
	setCtx(alice, now+30)
	mustPanic(t, "deposit blocked while paused", types.ErrPaused, func() { Deposit(cross(cur), "UGNOT", 50_000_000) })
	mustPanic(t, "compound blocked while paused", types.ErrPaused, func() { CompoundYield(cross(cur), "UGNOT") })

	// Partial withdraw leaving < MinDepositAusd must fail
	mustPanic(t, "withdraw leaving dust below min", types.ErrBelowMinDeposit, func() {
		Withdraw(cross(cur), "UGNOT", 495_000_000)
	})
	// Partial withdraw works EVEN WHILE PAUSED (emergency exit bypass, paying 100 aUSD + 50 yield + 250 GNOT!)
	aliceAusdPre := ausd.BalanceOf(alice)
	aliceGnotPre := ro.GetCoins(alice).AmountOf("ugnot")
	Withdraw(cross(cur), "UGNOT", 100_000_000)
	if ausd.BalanceOf(alice)-aliceAusdPre != 150_000_000 || ro.GetCoins(alice).AmountOf("ugnot")-aliceGnotPre != 250_000_000 {
		t.Fatalf("alice paused withdraw gains mismatch")
	}
	if GetDepositorPosition("UGNOT", alice).CompoundedAusd != 400_000_000 {
		t.Fatalf("alice post-withdraw comp")
	}
	checkInv(t, "after paused withdraw")

	setCtx(adm, now+35)
	SetPaused(cross(cur), false)
	// Unpaused still inside 1h cooldown blocks Alice's next Withdraw until now+3600!
	setCtx(alice, now+3599)
	mustPanic(t, "withdraw still blocked at t0+3599", types.ErrWithdrawCooldown, func() {
		Withdraw(cross(cur), "UGNOT", 50_000_000)
	})

	// Once 1h cooldown elapses (now+3600), Bob compounds his 50 aUSD yield into 550 aUSD and receives 250 GNOT!
	setCtx(bob, now+3600)
	CompoundYield(cross(cur), "UGNOT")
	if ro.GetCoins(bob).AmountOf("ugnot")-bobGnotPre != 250_000_000 {
		t.Fatalf("bob ugnot payout mismatch")
	}
	bPos = GetDepositorPosition("UGNOT", bob)
	if bPos.CompoundedAusd != 550_000_000 || bPos.CollateralGain != 0 || bPos.YieldGainAusd != 0 {
		t.Fatalf("bob post-compound pos %+v", bPos)
	}
	if GetTotalDeposits("UGNOT") != 950_000_000 {
		t.Fatalf("UGNOT TD %d", GetTotalDeposits("UGNOT"))
	}
	checkInv(t, "after bob CompoundYield")

	// ---- 8. Full Epoch Depletion on UGNOT + prior-epoch gain safety across Epoch 1 activity!
	// UGNOT TD is 950 aUSD (Alice 400, Bob 550). Deplete 100% with 190 GNOT collateral.
	setCtx(engine, now+3640)
	testing.IssueCoins(spAddr, chain.Coins{{Denom: "ugnot", Amount: 190_000_000}})
	off := OffsetDebt(cross(cur), "UGNOT", 2_000_000_000, 190_000_000) // capped at TD=950 aUSD
	if off != 950_000_000 || GetTotalDeposits("UGNOT") != 0 {
		t.Fatalf("depletion off=%d TD=%d", off, GetTotalDeposits("UGNOT"))
	}
	// Yield sent to empty UGNOT pool goes directly to protocolReserveAddr (never stuck!)
	resPre := ausd.BalanceOf(reserve)
	ausd.Mint(cross(cur), spAddr, 25_000_000)
	DistributeInterest(cross(cur), "UGNOT", 25_000_000)
	if ausd.BalanceOf(reserve)-resPre != 25_000_000 {
		t.Fatalf("empty pool yield not routed to reserve")
	}
	checkInv(t, "after UGNOT depletion & empty-pool yield")

	// Charlie enters Epoch 1 of UGNOT while Alice & Bob STILL have unclaimed Epoch 0 collateral!
	setCtx(charlie, now+3650)
	Deposit(cross(cur), "UGNOT", 100_000_000)
	// Partial offset on Epoch 1 (33.33% -> creates rounding dust); JIT withdraw blocked inside 1h!
	setCtx(engine, now+3655)
	testing.IssueCoins(spAddr, chain.Coins{{Denom: "ugnot", Amount: 10_000_000}})
	OffsetDebt(cross(cur), "UGNOT", 33_333_333, 10_000_000)
	setCtx(charlie, now+3660)
	mustPanic(t, "charlie JIT withdraw blocked at +10s", types.ErrWithdrawCooldown, func() {
		Withdraw(cross(cur), "UGNOT", fp.MaxUint64)
	})
	setCtx(charlie, now+7260) // > 3600s after deposit at now+3650
	Withdraw(cross(cur), "UGNOT", fp.MaxUint64) // full exit via cap!
	// Epoch 1 principal dust swept cleanly, yet Alice & Bob's Epoch 0 190 GNOT MUST STILL BE INTACT!
	if GetTotalDeposits("UGNOT") != 0 {
		t.Fatalf("expected TD=0 after Epoch 1 dust sweep, got %d", GetTotalDeposits("UGNOT"))
	}
	if GetDepositorPosition("UGNOT", alice).CollateralGain != 80_000_000 {
		t.Fatalf("alice epoch 0 coll gain corrupted: %d", GetDepositorPosition("UGNOT", alice).CollateralGain)
	}
	if GetDepositorPosition("UGNOT", bob).CollateralGain != 110_000_000 {
		t.Fatalf("bob epoch 0 coll gain corrupted: %d", GetDepositorPosition("UGNOT", bob).CollateralGain)
	}
	checkInv(t, "after epoch 1 sweep while epoch 0 claims pending")

	// Now Alice & Bob claim their Epoch 0 gains -> ActiveDepositors drops to 0 -> full sweep!
	// Note: Withdraw(0) when comp==0 works even without cooldown check because actualWithdraw == 0.
	setCtx(alice, now+7265)
	ClaimGains(cross(cur), "UGNOT")
	setCtx(bob, now+7265)
	Withdraw(cross(cur), "UGNOT", 0) // Withdraw(0) when comp==0 closes & pays gains
	if GetDepositorPosition("UGNOT", bob).InitialAusd != 0 {
		t.Fatalf("bob deposit not closed")
	}
	mustPanic(t, "no deposit left", types.ErrNoDeposit, func() { ClaimGains(cross(cur), "UGNOT") })
	checkInv(t, "after all UGNOT depositors exited")

	// ---- 9. Bridged GRC-20 WETH pool: multi-scale liquidation + GRC-20 collateral payout + sweep
	// Mint 5 wETH (8 dec) to spAddr simulating cdp_engine transfer before OffsetDebt
	setCtx(wethAdm, now+7270)
	mock_weth.AdminMint(cross(cur), spAddr, 500_000_000) // 5.0 wETH
	setCtx(engine, now+7270)
	// Near-total offset (TD=500_000_000, offset=499_999_999 -> scale bump!)
	offW := OffsetDebt(cross(cur), "WETH", 499_999_999, 500_000_000)
	if offW != 499_999_999 {
		t.Fatalf("weth offset %d", offW)
	}
	cPos = GetDepositorPosition("WETH", charlie)
	if cPos.CollateralGain < 499_999_990 || cPos.CollateralGain > 500_000_000 {
		t.Fatalf("charlie weth gain %d", cPos.CollateralGain)
	}
	// Charlie exits WETH pool and receives wETH GRC-20!
	charlieWethPre := mock_weth.BalanceOf(charlie)
	setCtx(charlie, now+7275)
	Withdraw(cross(cur), "WETH", fp.MaxUint64)
	if mock_weth.BalanceOf(charlie)-charlieWethPre != int64(cPos.CollateralGain) {
		t.Fatalf("charlie weth transfer mismatch")
	}
	// Any dust swept cleanly to reserve, WETH pool back to spotless 0
	if GetTotalDeposits("WETH") != 0 {
		t.Fatalf("WETH TD not 0 after exit")
	}
	checkInv(t, "after WETH multi-scale exit & sweep")

	// ---- 9b. M-01 Regression: Full-depletion JIT Deposit -> OffsetDebt (comp==0, collGain>0) -> ClaimGains/Withdraw(0) blocked for 1h
	setCtx(charlie, now+7280)
	Deposit(cross(cur), "UGNOT", 100_000_000)
	setCtx(engine, now+7280)
	testing.IssueCoins(spAddr, chain.Coins{{Denom: "ugnot", Amount: 50_000_000}})
	OffsetDebt(cross(cur), "UGNOT", 100_000_000, 50_000_000)
	setCtx(charlie, now+7280)
	mustPanic(t, "same-block depleted ClaimGains blocked by M-01 cooldown", types.ErrWithdrawCooldown, func() {
		ClaimGains(cross(cur), "UGNOT")
	})
	mustPanic(t, "same-block depleted Withdraw(0) blocked by M-01 cooldown", types.ErrWithdrawCooldown, func() {
		Withdraw(cross(cur), "UGNOT", 0)
	})
	charlieGnotPre := ro.GetCoins(charlie).AmountOf("ugnot")
	setCtx(charlie, now+7280+3600)
	ClaimGains(cross(cur), "UGNOT")
	if ro.GetCoins(charlie).AmountOf("ugnot")-charlieGnotPre != 50_000_000 {
		t.Fatalf("charlie depleted ClaimGains after cooldown mismatch")
	}
	checkInv(t, "after M-01 depleted ClaimGains cooldown check")

	// ---- 10. JSON exports & GnoWeb Render
	pJSON := ExportPoolJSON("UGNOT")
	if !strings.Contains(pJSON, `"branch_id":"UGNOT"`) || !strings.Contains(pJSON, `"min_deposit_ausd":10000000`) || !strings.Contains(pJSON, `"withdraw_cooldown_sec":3600`) {
		t.Fatalf("ExportPoolJSON: %s", pJSON)
	}
	posJSON := GetDepositorPositionJSON("UGNOT", alice)
	if !strings.Contains(posJSON, `"branch_id":"UGNOT"`) || !strings.Contains(posJSON, `"initial_ausd":0`) {
		t.Fatalf("GetDepositorPositionJSON: %s", posJSON)
	}
	rendered := Render("")
	if !strings.Contains(rendered, "# aUSD Stability Pool") || !strings.Contains(rendered, "| UGNOT |") || !strings.Contains(rendered, "| WETH |") {
		t.Fatalf("Render:\n%s", rendered)
	}

	// ---- 11. Two-step admin handover
	setCtx(adm, now+80)
	ProposeAdmin(cross(cur), newAdm)
	setCtx(alice, now+80)
	mustPanic(t, "wrong acceptor", types.ErrUnauthorized, func() { AcceptAdmin(cross(cur)) })
	setCtx(newAdm, now+80)
	AcceptAdmin(cross(cur))
	if Admin() != newAdm || PendingAdmin() != "" {
		t.Fatalf("admin handover")
	}
	checkInv(t, "final")
}
