package types

import (
	"testing"
)

func TestBranchKind(t *testing.T) {
	for _, k := range []BranchKind{BranchNativeUgnot, BranchBridgedGRC20, BranchLPNFTFuture} {
		if !k.IsValid() {
			t.Fatalf("%s must be valid", string(k))
		}
	}
	if BranchKind("FOO").IsValid() || BranchKind("").IsValid() {
		t.Fatalf("unknown kind must be invalid")
	}
	if string(BranchNativeUgnot) != "NATIVE_UGNOT" || string(BranchBridgedGRC20) != "BRIDGED_GRC20" || string(BranchLPNFTFuture) != "LP_NFT_FUTURE" {
		t.Fatalf("kind string values must match spec")
	}
}

func TestDefaultConfigsValidate(t *testing.T) {
	u := DefaultUgnotBranchConfig()
	if err := u.Validate(); err != nil {
		t.Fatalf("ugnot default: %v", err)
	}
	if u.MCRBps != 15000 || u.CCRBps != 18000 || u.SCRBps != 11500 || u.RateCooldownSec != 604800 || u.RedeemBaseHalfLifeSec != 21600 {
		t.Fatalf("ugnot params drift from RISK_AND_TOKENOMICS")
	}
	w := DefaultWethBranchConfig("gno.land/r/ausd/mock_bridged.wETH", 18)
	if err := w.Validate(); err != nil {
		t.Fatalf("weth default: %v", err)
	}
	if w.MCRBps != 12500 || w.CCRBps != 15000 || w.SCRBps != 11000 || w.LiqSPBonusBps != 450 || w.PoRReserveID != "WETH_BRIDGE" || w.MaxHourlyMintAusd != 50_000_000_000 {
		t.Fatalf("weth params drift")
	}
	p := DefaultIbcUsdcPSMConfig("gno.land/r/ausd/mock_bridged.ibcUSDC")
	if err := p.Validate(); err != nil {
		t.Fatalf("psm default: %v", err)
	}
	if p.MinFeedUsd8 != 98_500_000 || p.MaxSupplyBps != 2500 || p.HardCapAusd != 250_000_000_000 || p.MaxHourlyMintAusd != 25_000_000_000 {
		t.Fatalf("psm params drift")
	}
}

func TestBranchConfigBoundedGovernance(t *testing.T) {
	type mut func(c *BranchConfig)
	bad := []mut{
		func(c *BranchConfig) { c.BranchID = "" },
		func(c *BranchConfig) { c.Symbol = "" },
		func(c *BranchConfig) { c.OracleFeedID = "" },
		func(c *BranchConfig) { c.Kind = BranchKind("X") },
		func(c *BranchConfig) { c.TokenRegistryKey = "some.key" },   // native must not have token key
		func(c *BranchConfig) { c.PoRReserveID = "WETH_BRIDGE" },    // native must not have PoR
		func(c *BranchConfig) { c.MCRBps = 10_999 },                 // MCR < 110%
		func(c *BranchConfig) { c.SCRBps = c.MCRBps },               // SCR >= MCR
		func(c *BranchConfig) { c.SCRBps = 9_999 },                  // SCR < 100%
		func(c *BranchConfig) { c.CCRBps = c.MCRBps - 1 },           // CCR < MCR
		func(c *BranchConfig) { c.RateCooldownSec = 14*86400 + 1 },  // > 14 days
		func(c *BranchConfig) { c.RateCooldownSec = -1 },
		func(c *BranchConfig) { c.MinRateBps = 0 },
		func(c *BranchConfig) { c.MinRateBps = c.MaxRateBps + 1 },
		func(c *BranchConfig) { c.MaxRateBps = 10_001 },
		func(c *BranchConfig) { c.RedeemBaseHalfLifeSec = 0 },
		func(c *BranchConfig) { c.MinRedeemFeeBps = c.MaxRedeemFeeBps + 1 },
		func(c *BranchConfig) { c.MaxRedeemFeeBps = 10_001 },
		func(c *BranchConfig) { c.MinDebtAusd = 0 },
		func(c *BranchConfig) { c.DebtCapAusd = c.MinDebtAusd - 1 },
		func(c *BranchConfig) { c.LiqSPBonusBps = 2_000 },
		func(c *BranchConfig) { c.CollateralDecimals = 25 },
		func(c *BranchConfig) { c.LiqSPBonusBps = ^uint64(0) - 10; c.LiqKeeperTipBps = 20 },        // GNO-C1 wraparound to 9
		func(c *BranchConfig) { c.LiqSPBonusBps = 20; c.LiqKeeperTipBps = ^uint64(0) - 10 },        // wraparound, other order
		func(c *BranchConfig) { c.LiqSPBonusBps = ^uint64(0) - 9_999; c.LiqKeeperTipBps = 0 },      // BpsScale+bonus wraps
		func(c *BranchConfig) { c.MCRBps = 11_000; c.SCRBps = 10_500; c.LiqSPBonusBps = 1_000; c.LiqKeeperTipBps = 50 }, // payout > MCR
	}
	for i, m := range bad {
		c := DefaultUgnotBranchConfig()
		m(&c)
		if c.Validate() != ErrInvalidConfig {
			t.Fatalf("case %d must be rejected", i)
		}
	}
	// bridged without PoR / token key
	w := DefaultWethBranchConfig("k", 18)
	w.PoRReserveID = ""
	if w.Validate() != ErrInvalidConfig {
		t.Fatalf("bridged without PoR must be rejected")
	}
	w = DefaultWethBranchConfig("", 18)
	if w.Validate() != ErrInvalidConfig {
		t.Fatalf("bridged without token key must be rejected")
	}
	// boundary: exactly 14-day cooldown & MCR = 110% accepted
	c := DefaultUgnotBranchConfig()
	c.RateCooldownSec = 14 * 86400
	c.MCRBps = 11_000
	c.SCRBps = 10_500
	c.CCRBps = 11_000
	if err := c.Validate(); err != nil {
		t.Fatalf("boundary config must be valid: %v", err)
	}
	if !c.IsRateInBounds(50) || !c.IsRateInBounds(5000) || c.IsRateInBounds(49) || c.IsRateInBounds(5001) {
		t.Fatalf("IsRateInBounds")
	}
}

func TestPSMConfigBounds(t *testing.T) {
	type mut func(c *PSMConfig)
	bad := []mut{
		func(c *PSMConfig) { c.AssetID = "" },
		func(c *PSMConfig) { c.TokenRegKey = "" },
		func(c *PSMConfig) { c.OracleFeedID = "" },
		func(c *PSMConfig) { c.PoRReserveID = "" },
		func(c *PSMConfig) { c.MaxSupplyBps = 5_001 },
		func(c *PSMConfig) { c.MaxSupplyBps = 0 },
		func(c *PSMConfig) { c.HardCapAusd = 0 },
		func(c *PSMConfig) { c.MinFeedUsd8 = 0 },
		func(c *PSMConfig) { c.MinFeedUsd8 = 100_000_001 },
		func(c *PSMConfig) { c.FeeInBps = 501 },
		func(c *PSMConfig) { c.FeeOutBps = 501 },
		func(c *PSMConfig) { c.TokenDecimals = 25 },
	}
	for i, m := range bad {
		c := DefaultIbcUsdcPSMConfig("k")
		m(&c)
		if c.Validate() != ErrInvalidConfig {
			t.Fatalf("psm case %d must be rejected", i)
		}
	}
	c := DefaultIbcUsdcPSMConfig("k")
	c.MaxSupplyBps = 5_000
	if c.Validate() != nil {
		t.Fatalf("50%% boundary must be valid")
	}
}

func TestBranchStateAndSnapshots(t *testing.T) {
	s := NewBranchState(1_700_000_000)
	if s.BorrowIndex != "1000000000000000000" || s.RedistCollPerDebt != "0" || s.RedistDebtPerDebt != "0" {
		t.Fatalf("fresh state")
	}
	if s.LastAccrualTime != 1_700_000_000 || s.LastRedeemTime != 1_700_000_000 {
		t.Fatalf("timestamps")
	}
	if err := s.Validate(); err != nil {
		t.Fatalf("fresh state invalid: %v", err)
	}
	s.BorrowIndex = "1e18"
	if s.Validate() != ErrInvalidU128 {
		t.Fatalf("non-decimal U128 must be rejected")
	}
	s = NewBranchState(0)
	s.ShutdownCollPerAusd = "-5"
	if s.Validate() != ErrInvalidU128 {
		t.Fatalf("bad shutdown ratio")
	}

	v := Vault{ID: 1, BranchID: "ugnot", RedistCollSnapshot: ZeroU128, RedistDebtSnapshot: "123"}
	if v.Validate() != nil {
		t.Fatalf("vault snapshots valid")
	}
	v.RedistDebtSnapshot = ""
	if v.Validate() != ErrInvalidU128 {
		t.Fatalf("empty snapshot must be rejected")
	}

	owner := address("g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x")
	d := NewSPDeposit(owner, 10_000_000, OneAccU128, ZeroU128, ZeroU128, 2, 1, 99)
	if d.Validate() != nil || d.Depositor != owner || d.Epoch != 2 || d.Scale != 1 || d.UpdatedAt != 99 || d.InitialAusd != 10_000_000 {
		t.Fatalf("NewSPDeposit")
	}
	d.SnapshotB = "340282366920938463463374607431768211456" // 2^128 overflows
	if d.Validate() != ErrInvalidU128 {
		t.Fatalf("overflowing U128 must be rejected")
	}
}

func TestRateDelegate(t *testing.T) {
	branch := DefaultUgnotBranchConfig()
	del := address("g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x")
	other := address("g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5")
	d := RateDelegateConfig{Delegate: del, MinRateBps: 100, MaxRateBps: 900, Enabled: true}
	if err := d.Validate(branch); err != nil {
		t.Fatalf("valid delegate: %v", err)
	}
	if !d.CanSetRate(del, 500) || !d.CanSetRate(del, 100) || !d.CanSetRate(del, 900) {
		t.Fatalf("delegate within band")
	}
	if d.CanSetRate(del, 99) || d.CanSetRate(del, 901) || d.CanSetRate(other, 500) {
		t.Fatalf("delegate outside band / wrong caller")
	}
	d.Enabled = false
	if d.CanSetRate(del, 500) {
		t.Fatalf("disabled delegate")
	}
	if d.Validate(branch) != nil {
		t.Fatalf("disabled delegate config always valid")
	}
	bad := RateDelegateConfig{Delegate: del, MinRateBps: 10, MaxRateBps: 900, Enabled: true}
	if bad.Validate(branch) != ErrRateOutOfBounds {
		t.Fatalf("min below branch band")
	}
	bad = RateDelegateConfig{Delegate: del, MinRateBps: 900, MaxRateBps: 100, Enabled: true}
	if bad.Validate(branch) != ErrRateOutOfBounds {
		t.Fatalf("inverted band")
	}
	bad = RateDelegateConfig{MinRateBps: 100, MaxRateBps: 900, Enabled: true}
	if bad.Validate(branch) != ErrInvalidConfig {
		t.Fatalf("empty delegate")
	}
}

func TestErrorsDistinct(t *testing.T) {
	errs := []error{
		ErrOverflow, ErrUnderflow, ErrDivisionByZero, ErrInvalidAmount, ErrInvalidConfig, ErrInvalidU128,
		ErrUnauthorized, ErrNotDelegate, ErrPaused, ErrMintPaused, ErrBranchNotFound, ErrBranchExists,
		ErrBranchShutdown, ErrVaultNotFound, ErrBelowMCR, ErrBelowCCR, ErrBelowMinDebt, ErrDebtCapExceeded,
		ErrGlobalCapExceeded, ErrRateOutOfBounds, ErrMaxFeeExceeded, ErrSlippage, ErrInvalidDecimals,
		ErrInvalidPrice, ErrStalePrice, ErrOracleSafeMode, ErrBridgeUnhealthy, ErrStablecoinDepegged,
		ErrPSMAssetNotFound, ErrPSMPaused, ErrPSMCapExceeded, ErrInsufficientBalance, ErrInsufficientDeposit,
		ErrBelowMinDeposit, ErrEmptyPool, ErrOffsetExceedsPool, ErrNothingToLiquidate, ErrNothingToRedeem,
		ErrInvariantViolation, ErrOriginSendNotAllowed, ErrInvalidAddress, ErrNoPendingAdmin,
		ErrFaucetDisabled, ErrFaucetCooldown, ErrEngineAlreadySet, ErrEngineNotSet, ErrPoolExists,
		ErrPoolNotFound, ErrFundsNotReceived, ErrNoDeposit, ErrWithdrawCooldown, ErrMintVelocityExceeded,
	}
	seen := map[string]bool{}
	for _, e := range errs {
		if e == nil || e.Error() == "" {
			t.Fatalf("nil/empty error")
		}
		if seen[e.Error()] {
			t.Fatalf("duplicate error message %q", e.Error())
		}
		seen[e.Error()] = true
	}
	if FeeShareSPBps+FeeShareReserveBps+FeeShareEcosystemBps != 10_000 {
		t.Fatalf("fee shares must sum to 100%%")
	}
}
