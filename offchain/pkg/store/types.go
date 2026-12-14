// Package store provides canonical aUSD off-chain state models and a thread-safe,
// zero-CGO persistent JSON snapshot + append-only JSONL event store.
package store

// BranchOverview mirrors cdp_engine.ExportBranchesJSON() / ExportBranchJSON()
// and sdk/ts/src/client.ts decodeBranch.
type BranchOverview struct {
	BranchID           string `json:"branch_id"`
	Kind               string `json:"kind"`
	Symbol             string `json:"symbol"`
	CollateralDecimals uint8  `json:"collateral_decimals"`
	OracleFeedID       string `json:"oracle_feed_id"`
	PoRReserveID       string `json:"por_reserve_id"`
	MCRBps             uint64 `json:"mcr_bps"`
	CCRBps             uint64 `json:"ccr_bps"`
	SCRBps             uint64 `json:"scr_bps"`
	MinRateBps         uint64 `json:"min_rate_bps"`
	MaxRateBps         uint64 `json:"max_rate_bps"`
	RateCooldownSec    int64  `json:"rate_cooldown_sec,omitempty"`
	TotalCollateral    uint64 `json:"total_collateral"`
	TotalDebtAusd      uint64 `json:"total_debt_ausd"`
	DebtCapAusd        uint64 `json:"debt_cap_ausd"`
	PriceUsd8          uint64 `json:"price_usd8"`
	TCRBps             uint64 `json:"tcr_bps"`
	VaultCount         int    `json:"vault_count"`
	AvgRateBps         uint64 `json:"avg_rate_bps"`
	RedeemBaseRateBps  uint64 `json:"redeem_base_rate_bps"`
	RecoveryMode       bool   `json:"recovery_mode"`
	MintPaused         bool   `json:"mint_paused"`
	Shutdown           bool   `json:"shutdown"`
}

// RateDelegateView mirrors types.RateDelegateConfig / sdk/ts decodeVault.
type RateDelegateView struct {
	Delegate   string `json:"delegate"`
	MinRateBps uint64 `json:"min_rate_bps"`
	MaxRateBps uint64 `json:"max_rate_bps"`
	Enabled    bool   `json:"enabled"`
}

// VaultView mirrors cdp_engine.ExportVaultJSON() / ExportVaultsJSON().
type VaultView struct {
	ID                 uint64           `json:"id"`
	BranchID           string           `json:"branch_id"`
	Owner              string           `json:"owner"`
	Collateral         uint64           `json:"collateral"`
	PrincipalDebt      uint64           `json:"principal_debt"`
	TotalDebtAusd      uint64           `json:"total_debt_ausd"`
	LiqGasReserveAusd  uint64           `json:"liq_gas_reserve_ausd"`
	AnnualRateBps      uint64           `json:"annual_rate_bps"`
	LastInterestTime   int64            `json:"last_interest_time"`
	LastRateChangeTime int64            `json:"last_rate_change_time"`
	ICRBps             uint64           `json:"icr_bps"`
	Delegate           RateDelegateView `json:"delegate"`
}

// RedemptionQueueBand mirrors cdp_engine.ExportRateCurveJSON().
type RedemptionQueueBand struct {
	RateBps    uint64 `json:"rate_bps"`
	DebtAusd   uint64 `json:"debt_ausd"`
	VaultCount int    `json:"vault_count"`
}

// SPPoolView mirrors stability_pool.ExportPoolJSON().
type SPPoolView struct {
	BranchID            string `json:"branch_id"`
	TotalDeposits       uint64 `json:"total_deposits"`
	P                   string `json:"p"`
	Epoch               uint64 `json:"epoch"`
	Scale               uint64 `json:"scale"`
	TotalCollateralHeld uint64 `json:"total_collateral_held"`
	TotalYieldReserve   uint64 `json:"total_yield_reserve"`
	MinDepositAusd      uint64 `json:"min_deposit_ausd"`
	InterestAprBps      uint64 `json:"interest_apr_bps"`
	LiquidationAprBps   uint64 `json:"liquidation_apr_bps"`
}

// PSMAssetView mirrors one asset in psm.ExportPSMJSON().
type PSMAssetView struct {
	AssetID        string `json:"asset_id"`
	TokenDecimals  uint8  `json:"token_decimals"`
	OracleFeedID   string `json:"oracle_feed_id"`
	PoRReserveID   string `json:"por_reserve_id"`
	MinFeedUsd8    uint64 `json:"min_feed_usd8"`
	FeeInBps       uint64 `json:"fee_in_bps"`
	FeeOutBps      uint64 `json:"fee_out_bps"`
	HardCapAusd    uint64 `json:"hard_cap_ausd"`
	MaxSupplyBps   uint64 `json:"max_supply_bps"`
	PausedIn       bool   `json:"paused_in"`
	PausedOut      bool   `json:"paused_out"`
	MintedAusd     uint64 `json:"minted_ausd"`
	CustodyBalance uint64 `json:"custody_balance"`
}

// PSMState mirrors psm.ExportPSMJSON().
type PSMState struct {
	Paused             bool           `json:"paused"`
	TotalMintedAusd    uint64         `json:"total_minted_ausd"`
	EffectiveSupplyAusd uint64        `json:"effective_supply_ausd,omitempty"`
	SupplyRefWindowSec int64          `json:"supply_ref_window_sec,omitempty"`
	AccruedFeesAusd    uint64         `json:"accrued_fees_ausd,omitempty"`
	Assets             []PSMAssetView `json:"assets"`
}

// PoRHealthView summarizes one reserve from por_v2.ExportPoRJSON() evaluated
// with AssertBridgeHealthy semantics.
type PoRHealthView struct {
	ReserveID         string `json:"reserve_id"`
	AssetSymbol       string `json:"asset_symbol"`
	AssetType         string `json:"asset_type"`
	Healthy           bool   `json:"healthy"`
	Reason            string `json:"reason"`
	BackingRatioBps   uint64 `json:"backing_ratio_bps"`
	MinBackingBps     uint64 `json:"min_backing_bps"`
	ReservesScaled    uint64 `json:"reserves_scaled"`
	LiabilitiesScaled uint64 `json:"liabilities_scaled"`
	ManualPaused      bool   `json:"manual_paused"`
	AutoPaused        bool   `json:"auto_paused"`
	HasAttestation    bool   `json:"has_attestation"`
	Timestamp         int64  `json:"timestamp"`
	AgeSec            int64  `json:"age_sec"`
	RoundID           uint64 `json:"round_id"`
	SignerCount       int    `json:"signer_count"`
}

// BranchSolvency captures per-branch TCR/SCR solvency and headroom.
type BranchSolvency struct {
	BranchID            string `json:"branch_id"`
	TotalCollateral     uint64 `json:"total_collateral"`
	CollateralValueUsd8 uint64 `json:"collateral_value_usd8"`
	TotalDebtAusd       uint64 `json:"total_debt_ausd"`
	TCRBps              uint64 `json:"tcr_bps"`
	MCRBps              uint64 `json:"mcr_bps"`
	CCRBps              uint64 `json:"ccr_bps"`
	SCRBps              uint64 `json:"scr_bps"`
	SCRHeadroomBps      int64  `json:"scr_headroom_bps"`
	Shutdown            bool   `json:"shutdown"`
}

// InvariantStatus captures CheckInvariants() verdicts across core realms.
type InvariantStatus struct {
	CDPEngineOK        bool   `json:"cdp_engine_ok"`
	CDPEngineError     string `json:"cdp_engine_error,omitempty"`
	StabilityPoolOK    bool   `json:"stability_pool_ok"`
	StabilityPoolError string `json:"stability_pool_error,omitempty"`
	PSMOK              bool   `json:"psm_ok"`
	PSMError           string `json:"psm_error,omitempty"`
	AllOK              bool   `json:"all_ok"`
}

// SolvencySnapshot captures a full protocol solvency + PoR + invariant check.
type SolvencySnapshot struct {
	ChainID               string           `json:"chain_id"`
	BlockHeight           int64            `json:"block_height"`
	BlockTime             int64            `json:"block_time"`
	Timestamp             int64            `json:"timestamp"`
	AusdTotalSupply       uint64           `json:"ausd_total_supply"`
	TotalCDPDebtAusd      uint64           `json:"total_cdp_debt_ausd"`
	TotalPSMMintedAusd    uint64           `json:"total_psm_minted_ausd"`
	TotalSPDepositsAusd   uint64           `json:"total_sp_deposits_ausd"`
	TotalSPUnclaimedYield uint64           `json:"total_sp_unclaimed_yield_ausd"`
	ProtocolReserveAusd   uint64           `json:"protocol_reserve_ausd"`
	BadDebtAusd           uint64           `json:"bad_debt_ausd"`
	TotalCollateralUsd8   uint64           `json:"total_collateral_usd8"`
	GlobalCRBps           uint64           `json:"global_cr_bps"`
	Branches              []BranchSolvency `json:"branches"`
	PoRHealth             []PoRHealthView  `json:"por_health"`
	Invariants            InvariantStatus  `json:"invariants"`
	AstroPoRV1Digest      string           `json:"astro_por_v1_digest,omitempty"`
	LowTCRBranches        []string         `json:"low_tcr_branches,omitempty"`
	UnhealthyBridges      []string         `json:"unhealthy_bridges,omitempty"`
	InvariantBreachRealms []string         `json:"invariant_breach_realms,omitempty"`
	Healthy               bool             `json:"healthy"`
}

// IndexedEvent is one verified Gno chain.Emit event from a successful tx.
type IndexedEvent struct {
	BlockHeight int64             `json:"block_height"`
	EventIndex  int               `json:"event_index"`
	Type        string            `json:"type"`
	PkgPath     string            `json:"pkg_path"`
	Attrs       map[string]string `json:"attrs"`
	Timestamp   int64             `json:"timestamp"`
}

// StateSnapshot is the full persisted snapshot for aUSD off-chain services.
type StateSnapshot struct {
	LastHeight     int64                            `json:"last_height"`
	UpdatedAt      int64                            `json:"updated_at"`
	Branches       []BranchOverview                 `json:"branches"`
	Vaults         []VaultView                      `json:"vaults"`
	RateCurve      map[string][]RedemptionQueueBand `json:"rate_curve"`
	StabilityPools []SPPoolView                     `json:"stability_pools"`
	PSM            PSMState                         `json:"psm"`
	PoRHealth      []PoRHealthView                  `json:"por_health"`
	Solvency       *SolvencySnapshot                `json:"solvency,omitempty"`
	Events         []IndexedEvent                   `json:"events"`
}
