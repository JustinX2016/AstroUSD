// Canonical TypeScript mirrors of the aUSD on-chain data model
// (docs/TECHNICAL_SPEC.md §2.2, §3, §5.2). All on-chain integer amounts are
// carried as `bigint` to stay exact above 2^53.

export type NetworkId = "onyx" | "mainnet" | "local";

export type BranchKind = "NATIVE_UGNOT" | "BRIDGED_GRC20" | "LP_NFT_FUTURE";

/** Realm paths of one aUSD deployment (namespace-specific). */
export interface AUSDRealms {
  ausd: string;
  oracleAdapter: string;
  porGuard: string;
  stabilityPool: string;
  cdpEngine: string;
  psm: string;
  /** Mock bridged GRC-20 tokens (onyx-1 / dev only). */
  mockWeth?: string;
  mockIbcUsdc?: string;
}

/** Static per-branch metadata used by SDK builders and UIs. */
export interface BranchPreset {
  branchId: string;
  kind: BranchKind;
  symbol: string;
  collateralDecimals: number;
  oracleFeedId: string;
  porReserveId: string;
  /** Realm path of the GRC-20 token (empty for native ugnot). Approve() is called on this realm. */
  tokenRealm: string;
  /** grc20reg key (empty for native ugnot). */
  tokenRegistryKey: string;
  mcrBps: number;
  ccrBps: number;
  scrBps: number;
  liqSpBonusBps: number;
  liqKeeperTipBps: number;
  minDebtAusd: bigint;
  liqGasReserveAusd: bigint;
  debtCapAusd: bigint;
  minRateBps: number;
  maxRateBps: number;
}

export interface PSMAssetPreset {
  assetId: string;
  symbol: string;
  tokenRealm: string;
  tokenRegistryKey: string;
  tokenDecimals: number;
  oracleFeedId: string;
  porReserveId: string;
  minFeedUsd8: bigint;
  feeInBps: number;
  feeOutBps: number;
  hardCapAusd: bigint;
  maxSupplyBps: number;
}

export interface AUSDNetworkConfig {
  id: NetworkId;
  label: string;
  chainId: string;
  rpcUrl: string;
  /** Extra RPC endpoints used for failover. */
  rpcUrls?: string[];
  gnowebUrl: string;
  faucetUrl?: string;
  explorerUrl?: string;
  /** Deployment namespace (`g1...`, `nym-astro000`, or empty for gnodev). */
  namespace: string;
  oracleRealm: string;
  porRealm: string;
  /** AstroOracle Aggregator Pull-API base URL (e.g. https://www.astroteam.site/api/pull). */
  aggregatorUrl: string;
  /** AstroOracle off-chain PoR API base URL. */
  porUrl?: string;
  realms: AUSDRealms;
  branches: BranchPreset[];
  psmAssets: PSMAssetPreset[];
  /** AstroPerp trading UI deep link ("Use aUSD on AstroPerp"). */
  astroPerpUrl?: string;
  requestTimeoutMs?: number;
}

// ---------- AstroOracle ----------

export interface SignedObservation {
  price: number;
  timestamp: number;
  pub_key_hex: string;
  signature_hex: string;
}

/** One M-of-N signed feed bundle from the AstroOracle Aggregator (`GET {aggregatorUrl}/v1/prices/{feed}`). */
export interface PriceBundle {
  feed_id: string;
  decimals: number;
  median_price: number;
  median_timestamp: number;
  signer_count: number;
  threshold: number;
  quorum_met: boolean;
  observations: SignedObservation[];
  packed_observations: string;
}

export interface AllPricesResponse {
  chain_id: string;
  realm_path: string;
  feeds: PriceBundle[];
}

export interface PullOptions {
  /** Appends `?fresh=1` to bypass the edge cache. */
  fresh?: boolean;
  /** Maximum bundle age in seconds (default 60). <= 0 disables the client-side age check. */
  maxAgeSec?: number;
  /** Minimum signer count (default: bundle.threshold). */
  minSigners?: number;
  /** Unix-seconds override (deterministic tests). */
  nowUnixSec?: number;
}

// ---------- por_v2 (ExportPoRJSON) ----------

export interface PoRReserve {
  reserveId: string;
  assetSymbol: string;
  custodian: string;
  assetType: string;
  decimals: number;
  minBackingBps: bigint;
  maxAgeSec: number;
  mintCapScaled: bigint;
  manualPaused: boolean;
  autoPaused: boolean;
  mintAllowed: boolean;
  hasAttestation: boolean;
  reservesScaled: bigint;
  liabilitiesScaled: bigint;
  navScaled: bigint;
  backingRatioBps: bigint;
  timestamp: number;
  blockHeight: number;
  roundId: bigint;
  signerCount: number;
}

export interface PoRSnapshot {
  chainId: string;
  blockHeight: number;
  blockTime: number;
  threshold: number;
  signerCount: number;
  reserves: PoRReserve[];
}

/** Guard status mirroring por_v2.AssertMintAllowed(reserveID, 0) reasons. */
export type PoRGuardReason =
  | "ok"
  | "reserve_not_configured"
  | "manual_pause_active"
  | "undercollateralized_circuit_breaker"
  | "no_reserve_attestation"
  | "attestation_expired"
  | "backing_below_minimum_bps"
  | "mint_breaches_backing_ratio"
  | "exceeds_mint_cap";

export interface PoRHealthStatus {
  reserveId: string;
  healthy: boolean;
  reason: PoRGuardReason | string;
  backingRatioBps: bigint;
  minBackingBps: bigint;
  ageSec: number;
}

// ---------- cdp_engine ----------

export interface BranchOverview {
  branchId: string;
  kind: BranchKind;
  symbol: string;
  collateralDecimals: number;
  oracleFeedId: string;
  porReserveId: string;
  mcrBps: number;
  ccrBps: number;
  scrBps: number;
  minRateBps: number;
  maxRateBps: number;
  totalCollateral: bigint;
  totalDebtAusd: bigint;
  debtCapAusd: bigint;
  priceUsd8: bigint;
  tcrBps: bigint;
  vaultCount: number;
  avgRateBps: number;
  redeemBaseRateBps: number;
  recoveryMode: boolean;
  mintPaused: boolean;
  shutdown: boolean;
}

export interface RateDelegateView {
  delegate: string;
  minRateBps: number;
  maxRateBps: number;
  enabled: boolean;
}

export interface VaultView {
  id: bigint;
  branchId: string;
  owner: string;
  collateral: bigint;
  principalDebt: bigint;
  totalDebtAusd: bigint;
  liqGasReserveAusd: bigint;
  annualRateBps: number;
  lastInterestTime: number;
  lastRateChangeTime: number;
  icrBps: bigint;
  delegate: RateDelegateView;
}

/** One band of the sorted interest-rate redemption queue. */
export interface RedemptionQueueBand {
  /** Inclusive lower bound of the band (bps). */
  rateBps: number;
  /** Total debt sitting exactly in this band. */
  debtAusd: bigint;
  vaultCount: number;
}

// ---------- stability_pool ----------

export interface SPPoolView {
  branchId: string;
  totalDeposits: bigint;
  p: string;
  epoch: bigint;
  scale: bigint;
  totalCollateralHeld: bigint;
  totalYieldReserve: bigint;
  minDepositAusd: bigint;
  withdrawCooldownSec?: number;
  /** Trailing annualised yield from borrower interest share (bps). */
  interestAprBps: number;
  /** Trailing annualised yield from liquidation discount (bps). */
  liquidationAprBps: number;
}

export interface SPPositionView {
  branchId: string;
  depositor: string;
  initialAusd: bigint;
  compoundedAusd: bigint;
  collateralGain: bigint;
  yieldGainAusd: bigint;
  epoch: bigint;
  scale: bigint;
  updatedAt: number;
  lastDepositTime?: number;
}

// ---------- psm ----------

export interface PSMAssetView {
  assetId: string;
  tokenDecimals: number;
  oracleFeedId: string;
  porReserveId: string;
  minFeedUsd8: bigint;
  feeInBps: number;
  feeOutBps: number;
  hardCapAusd: bigint;
  maxSupplyBps: number;
  pausedIn: boolean;
  pausedOut: boolean;
  mintedAusd: bigint;
  custodyBalance: bigint;
}

export interface PSMState {
  paused: boolean;
  totalMintedAusd: bigint;
  effectiveSupplyAusd?: bigint;
  supplyRefWindowSec?: number;
  assets: PSMAssetView[];
}

export type PSMGateId = "por" | "depeg" | "supplyCap" | "hardCap";

export interface PSMGate {
  id: PSMGateId;
  label: string;
  ok: boolean;
  detail: string;
}

// ---------- solvency ----------

export interface InvariantResult {
  ok: boolean;
  /** Raw error string from CheckInvariants() when it is non-nil. */
  error: string;
}

export interface AUSDTokenState {
  totalSupply: bigint;
  globalDebtCap: bigint;
  mintPaused: boolean;
}

// ---------- Adena ----------

export interface AdenaMessage {
  type: "/vm.m_call";
  value: {
    caller: string;
    send: string;
    pkg_path: string;
    func: string;
    args: string[];
  };
}

/** A 1-popup Adena transaction manifest: ordered messages + human-readable summary. */
export interface TxManifest {
  title: string;
  messages: AdenaMessage[];
  gasWanted: number;
  gasFee: number;
  memo: string;
}

export interface AdenaResponse<T = unknown> {
  code: number;
  status: "success" | "failure";
  type: string;
  message: string;
  data: T;
}

export interface AdenaAccount {
  address: string;
  coins: string;
  chainId: string;
  accountNumber: string;
  sequence: string;
  status: string;
}

export interface AdenaProvider {
  AddEstablish: (siteName: string) => Promise<AdenaResponse>;
  GetAccount: () => Promise<AdenaResponse<AdenaAccount>>;
  SwitchNetwork?: (chainId: string) => Promise<AdenaResponse>;
  DoContract: (params: {
    messages: AdenaMessage[];
    gasFee?: number;
    gasWanted?: number;
    memo?: string;
  }) => Promise<AdenaResponse<{ hash?: string; height?: string }>>;
}
