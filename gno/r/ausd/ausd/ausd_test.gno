package ausd

import (
	"chain"
	"strings"
	"testing"
	"time"

	"gno.land/p/ausd/types"
	"gno.land/r/nt/grc20reg/v0"
)

func setCtx(caller address) {
	ctx := testing.GetContext()
	ctx.ChainID = "dev"
	ctx.Height = 100
	ctx.Time = time.Unix(1_700_000_000, 0)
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

func TestAusdLifecycle(cur realm, t *testing.T) {
	// test addresses must be valid bech32 for IsValid(); derive real ones
	minter := chain.PackageAddress("gno.land/r/ausd/cdp_engine")
	alice := chain.PackageAddress("gno.land/r/test/alice")
	bob := chain.PackageAddress("gno.land/r/test/bob")
	guard := chain.PackageAddress("gno.land/r/test/guard")
	newAdmin := chain.PackageAddress("gno.land/r/test/newadmin")

	adm := Admin()

	// ---- metadata & registry
	if GetName() != "Astro USD" || GetSymbol() != "aUSD" || GetDecimals() != 6 {
		t.Fatalf("metadata")
	}
	if GetRegistryKey() != "gno.land/r/ausd/ausd.aUSD" {
		t.Fatalf("registry key %s", GetRegistryKey())
	}
	if grc20reg.Get(GetRegistryKey()) == nil {
		t.Fatalf("token must be registered in grc20reg")
	}
	if GlobalDebtCap() != DefaultGlobalDebtCap || MintPaused() {
		t.Fatalf("defaults")
	}

	// ---- minter ACL
	setCtx(minter)
	mustPanic(t, "non-minter mint", types.ErrUnauthorized, func() { Mint(cross(cur), alice, 1) })
	setCtx(alice)
	mustPanic(t, "non-admin SetMinter", types.ErrUnauthorized, func() { SetMinter(cross(cur), alice, true) })
	setCtx(adm)
	SetMinter(cross(cur), minter, true)
	if !IsMinter(minter) {
		t.Fatalf("minter not set")
	}

	setCtx(minter)
	Mint(cross(cur), alice, 500_000_000)
	if BalanceOf(alice) != 500_000_000 || TotalSupply() != 500_000_000 {
		t.Fatalf("mint balances")
	}
	mustPanic(t, "zero mint", types.ErrInvalidAmount, func() { Mint(cross(cur), alice, 0) })
	mustPanic(t, "negative mint", types.ErrInvalidAmount, func() { Mint(cross(cur), alice, -5) })

	// ---- global debt cap
	setCtx(adm)
	SetGlobalDebtCap(cross(cur), 600_000_000)
	if MintHeadroom() != 100_000_000 {
		t.Fatalf("headroom %d", MintHeadroom())
	}
	setCtx(minter)
	mustPanic(t, "cap exceeded", types.ErrGlobalCapExceeded, func() { Mint(cross(cur), alice, 100_000_001) })
	Mint(cross(cur), bob, 100_000_000) // exactly at cap
	if TotalSupply() != 600_000_000 || MintHeadroom() != 0 {
		t.Fatalf("cap boundary")
	}
	setCtx(adm)
	mustPanic(t, "cap > int64", types.ErrInvalidConfig, func() { SetGlobalDebtCap(cross(cur), 1<<63) })

	// ---- H-02: MintAccruedInterest bypasses saturated globalDebtCap & MintPaused (minter-only)
	setCtx(alice)
	mustPanic(t, "non-minter MintAccruedInterest", types.ErrUnauthorized, func() {
		MintAccruedInterest(cross(cur), alice, 1_000_000)
	})
	setCtx(minter)
	// Cap is still 600M and TotalSupply is 600M (MintHeadroom == 0)
	MintAccruedInterest(cross(cur), bob, 10_000_000)
	if TotalSupply() != 610_000_000 || BalanceOf(bob) != 110_000_000 {
		t.Fatalf("MintAccruedInterest at cap failed: supply=%d bob=%d", TotalSupply(), BalanceOf(bob))
	}
	setCtx(adm)
	SetMintPaused(cross(cur), true)
	setCtx(minter)
	MintAccruedInterest(cross(cur), bob, 5_000_000)
	if TotalSupply() != 615_000_000 {
		t.Fatalf("MintAccruedInterest while paused failed: supply=%d", TotalSupply())
	}
	// Burn extra interest-minted 15M so downstream balance/supply assertions stay invariant
	setCtx(bob)
	Burn(cross(cur), 15_000_000)
	setCtx(adm)
	SetMintPaused(cross(cur), false)
	SetGlobalDebtCap(cross(cur), DefaultGlobalDebtCap)

	// ---- H-01: Supply TWAP ignores same-block flash mint even after 48h idle window
	if got := TotalSupplyTWAP(types.DefaultPSMSupplyRefWindowSec); got != 0 {
		t.Fatalf("same-block supply TWAP at T0 should be 0, got %d", got)
	}
	setCtxTime := func(caller address, ts int64) {
		ctx := testing.GetContext()
		ctx.ChainID = "dev"
		ctx.Height = 100
		ctx.Time = time.Unix(ts, 0)
		ctx.OriginCaller = caller
		ctx.CurrentRealm = testing.NewUserRealm(caller)
		testing.SetContext(ctx)
	}
	// After 12h with 600M supply, TWAP is ~50% (300M)
	setCtxTime(alice, 1_700_000_000+43_200)
	if got := TotalSupplyTWAP(86_400); got != 300_000_000 {
		t.Fatalf("12h TWAP = %d, want 300000000", got)
	}
	// After 48h completely idle, a same-block +300M flash mint MUST NOT inflate TWAP above 600M!
	setCtxTime(minter, 1_700_000_000+172_800)
	Mint(cross(cur), bob, 300_000_000)
	if got := TotalSupplyTWAP(86_400); got != 600_000_000 {
		t.Fatalf("48h-idle flash-mint inflated TWAP to %d, want 600000000", got)
	}
	setCtxTime(bob, 1_700_000_000+172_800)
	Burn(cross(cur), 300_000_000)
	setCtx(adm)

	// ---- pause: guardian may pause, only admin may unpause
	SetGuardian(cross(cur), guard)
	setCtx(guard)
	SetMintPaused(cross(cur), true)
	mustPanic(t, "guardian unpause", types.ErrUnauthorized, func() { SetMintPaused(cross(cur), false) })
	setCtx(minter)
	mustPanic(t, "paused mint", types.ErrMintPaused, func() { Mint(cross(cur), alice, 1) })
	setCtx(alice)
	mustPanic(t, "random pause", types.ErrUnauthorized, func() { SetMintPaused(cross(cur), true) })
	setCtx(adm)
	SetMintPaused(cross(cur), false)

	// ---- transfers & allowances
	setCtx(alice)
	Transfer(cross(cur), bob, 100_000_000)
	if BalanceOf(alice) != 400_000_000 || BalanceOf(bob) != 200_000_000 {
		t.Fatalf("transfer")
	}
	Approve(cross(cur), minter, 50_000_000)
	if Allowance(alice, minter) != 50_000_000 {
		t.Fatalf("allowance")
	}

	// ---- BurnFrom requires minter + allowance
	setCtx(bob)
	mustPanic(t, "non-minter BurnFrom", types.ErrUnauthorized, func() { BurnFrom(cross(cur), alice, 1) })
	setCtx(minter)
	mustPanic(t, "BurnFrom over allowance", nil, func() { BurnFrom(cross(cur), alice, 50_000_001) })
	BurnFrom(cross(cur), alice, 50_000_000)
	if BalanceOf(alice) != 350_000_000 || Allowance(alice, minter) != 0 || TotalSupply() != 550_000_000 {
		t.Fatalf("BurnFrom accounting")
	}

	// ---- any holder may burn its own balance
	setCtx(bob)
	Burn(cross(cur), 20_000_000)
	if BalanceOf(bob) != 180_000_000 || TotalSupply() != 530_000_000 {
		t.Fatalf("Burn accounting")
	}
	mustPanic(t, "burn more than balance", nil, func() { Burn(cross(cur), 1_000_000_000) })

	// ---- TransferFrom by spender
	setCtx(bob)
	Approve(cross(cur), alice, 10_000_000)
	setCtx(alice)
	TransferFrom(cross(cur), bob, alice, 10_000_000)
	if BalanceOf(alice) != 360_000_000 || BalanceOf(bob) != 170_000_000 {
		t.Fatalf("TransferFrom")
	}

	// ---- revoke minter
	setCtx(adm)
	SetMinter(cross(cur), minter, false)
	setCtx(minter)
	mustPanic(t, "revoked minter", types.ErrUnauthorized, func() { Mint(cross(cur), alice, 1) })

	// ---- render & JSON export
	r := Render("")
	if !strings.Contains(r, "Astro USD (aUSD)") || !strings.Contains(r, "gno.land/r/ausd/ausd.aUSD") {
		t.Fatalf("render:\n%s", r)
	}
	if Render("balance/"+alice.String()) != "360000000" {
		t.Fatalf("render balance")
	}
	tokJSON := ExportTokenJSON()
	if !strings.Contains(tokJSON, `"total_supply":530000000`) || !strings.Contains(tokJSON, `"mint_paused":false`) {
		t.Fatalf("ExportTokenJSON: %s", tokJSON)
	}

	// ---- two-step admin handover (last: changes admin)
	setCtx(alice)
	mustPanic(t, "non-admin propose", types.ErrUnauthorized, func() { ProposeAdmin(cross(cur), alice) })
	mustPanic(t, "accept without pending", types.ErrNoPendingAdmin, func() { AcceptAdmin(cross(cur)) })
	setCtx(adm)
	ProposeAdmin(cross(cur), newAdmin)
	if PendingAdmin() != newAdmin {
		t.Fatalf("pending admin")
	}
	setCtx(alice)
	mustPanic(t, "wrong acceptor", types.ErrUnauthorized, func() { AcceptAdmin(cross(cur)) })
	setCtx(newAdmin)
	AcceptAdmin(cross(cur))
	if Admin() != newAdmin || PendingAdmin() != "" {
		t.Fatalf("handover")
	}
	setCtx(adm)
	mustPanic(t, "old admin locked out", types.ErrUnauthorized, func() { SetMinter(cross(cur), adm, true) })
}
