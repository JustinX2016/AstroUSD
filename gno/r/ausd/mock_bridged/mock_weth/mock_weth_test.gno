package mock_weth

import (
	"chain"
	"strings"
	"testing"
	"time"

	"gno.land/p/ausd/types"
	"gno.land/r/nt/grc20reg/v0"
)

func setCtx(caller address, unix int64) {
	ctx := testing.GetContext()
	ctx.ChainID = "dev"
	ctx.Height = 10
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

func TestMockWeth(cur realm, t *testing.T) {
	alice := chain.PackageAddress("gno.land/r/test/alice")
	bob := chain.PackageAddress("gno.land/r/test/bob")
	adm := Admin()

	if GetSymbol() != "wETH" || GetDecimals() != 8 {
		t.Fatalf("metadata")
	}
	if GetRegistryKey() != "gno.land/r/ausd/mock_bridged/mock_weth.wETH" || grc20reg.Get(GetRegistryKey()) == nil {
		t.Fatalf("registry %s", GetRegistryKey())
	}

	setCtx(alice, 1_700_000_000)
	if Faucet(cross(cur)) != DefaultFaucetAmount || BalanceOf(alice) != DefaultFaucetAmount {
		t.Fatalf("faucet")
	}
	if LastFaucetClaim(alice) != 1_700_000_000 {
		t.Fatalf("last claim")
	}
	setCtx(alice, 1_700_000_000+DefaultCooldownSec-1)
	mustPanic(t, "cooldown", types.ErrFaucetCooldown, func() { Faucet(cross(cur)) })
	setCtx(alice, 1_700_000_000+DefaultCooldownSec)
	Faucet(cross(cur))
	if BalanceOf(alice) != 2*DefaultFaucetAmount {
		t.Fatalf("second claim")
	}

	// transfers + registry-mediated TransferFrom path used by cdp_engine
	Transfer(cross(cur), bob, 100)
	Approve(cross(cur), bob, 50)
	setCtx(bob, 1_700_010_000)
	TransferFrom(cross(cur), alice, bob, 50)
	if BalanceOf(bob) != 150 || Allowance(alice, bob) != 0 {
		t.Fatalf("transfer/allowance")
	}

	// admin-only operations
	mustPanic(t, "non-admin mint", types.ErrUnauthorized, func() { AdminMint(cross(cur), bob, 1) })
	mustPanic(t, "non-admin cfg", types.ErrUnauthorized, func() { SetFaucetConfig(cross(cur), 1, 1, true) })
	setCtx(adm, 1_700_010_000)
	AdminMint(cross(cur), bob, 1_000)
	AdminBurn(cross(cur), bob, 150)
	if BalanceOf(bob) != 1_000 {
		t.Fatalf("admin mint/burn")
	}
	mustPanic(t, "bad cfg", types.ErrInvalidConfig, func() { SetFaucetConfig(cross(cur), -1, 1, true) })
	SetFaucetConfig(cross(cur), 5, 10, false)
	setCtx(bob, 1_700_020_000)
	mustPanic(t, "disabled", types.ErrFaucetDisabled, func() { Faucet(cross(cur)) })

	if !strings.Contains(Render(""), "TESTNET ONLY") || Render("balance/"+bob.String()) != "1000" {
		t.Fatalf("render")
	}

	setCtx(adm, 1_700_020_000)
	ProposeAdmin(cross(cur), bob)
	setCtx(alice, 1_700_020_000)
	mustPanic(t, "wrong acceptor", types.ErrUnauthorized, func() { AcceptAdmin(cross(cur)) })
	setCtx(bob, 1_700_020_000)
	AcceptAdmin(cross(cur))
	if Admin() != bob {
		t.Fatalf("admin handover")
	}
}
