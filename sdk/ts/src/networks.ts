import type { AUSDNetworkConfig, AUSDRealms, BranchPreset, NetworkId, PSMAssetPreset } from "./types.js";

/** AstroTeam namespace on Gno.land Onyx testnet (onyx-1). */
export const ONYX_NAMESPACE = "g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x";
/** AstroTeam namespace on Gno.land mainnet (gnoland-1). */
export const MAINNET_NAMESPACE = "nym-astro000";

export const ASTROORACLE_AGGREGATOR_URL = "https://www.astroteam.site/api/pull";
export const ASTROORACLE_MAINNET_AGGREGATOR_URL = "https://www.astroteam.site/api/mainnet/pull";
export const ASTROORACLE_POR_URL = "https://www.astroteam.site/api/por";

/** Builds the `r/<prefix>/*` realm map for a namespace (empty namespace = gnodev local paths). */
export function ausdRealmsFor(namespace: string, withMocks: boolean, prefix = "ausd"): AUSDRealms {
  const base = namespace ? `gno.land/r/${namespace}/${prefix}` : `gno.land/r/${prefix}`;
  const realms: AUSDRealms = {
    ausd: `${base}/ausd`,
    oracleAdapter: `${base}/oracle_adapter`,
    porGuard: `${base}/por_guard`,
    stabilityPool: `${base}/stability_pool`,
    cdpEngine: `${base}/cdp_engine`,
    psm: `${base}/psm`,
  };
  if (withMocks) {
    realms.mockWeth = `${base}/mock_bridged/mock_weth`;
    realms.mockIbcUsdc = `${base}/mock_bridged/mock_ibcusdc`;
  }
  return realms;
}

function astroOracleRealm(namespace: string, name: string): string {
  return namespace ? `gno.land/r/${namespace}/astrooracle/${name}` : `gno.land/r/astrooracle/${name}`;
}

const AUSD = 1_000_000n;

/** Branch 1 — Native ugnot (docs/RISK_AND_TOKENOMICS.md §1.1). */
export function ugnotBranch(): BranchPreset {
  return {
    branchId: "ugnot",
    kind: "NATIVE_UGNOT",
    symbol: "GNOT",
    collateralDecimals: 6,
    oracleFeedId: "GNOT/USD",
    porReserveId: "",
    tokenRealm: "",
    tokenRegistryKey: "",
    mcrBps: 15000,
    ccrBps: 18000,
    scrBps: 11500,
    liqSpBonusBps: 500,
    liqKeeperTipBps: 50,
    minDebtAusd: 100n * AUSD,
    liqGasReserveAusd: 10n * AUSD,
    debtCapAusd: 500_000n * AUSD,
    minRateBps: 50,
    maxRateBps: 5000,
  };
}

/** Branch 2 — Bridged wETH guarded by por_v2 `WETH_BRIDGE` (8 dec across all networks to prevent uint64 overflow). */
export function wethBranch(tokenRealm: string, collateralDecimals = 8): BranchPreset {
  return {
    branchId: "weth",
    kind: "BRIDGED_GRC20",
    symbol: "wETH",
    collateralDecimals,
    oracleFeedId: "ETH/USD",
    porReserveId: "WETH_BRIDGE",
    tokenRealm,
    tokenRegistryKey: tokenRealm ? `${tokenRealm}.wETH` : "",
    mcrBps: 12500,
    ccrBps: 15000,
    scrBps: 11000,
    liqSpBonusBps: 450,
    liqKeeperTipBps: 50,
    minDebtAusd: 100n * AUSD,
    liqGasReserveAusd: 10n * AUSD,
    debtCapAusd: 500_000n * AUSD,
    minRateBps: 50,
    maxRateBps: 5000,
  };
}

/** Capped PSM asset — ibcUSDC guarded by `IBCUSDC_BRIDGE` + USDC depeg guard ($0.985). */
export function ibcUsdcPsmAsset(tokenRealm: string): PSMAssetPreset {
  return {
    assetId: "ibcUSDC",
    symbol: "ibcUSDC",
    tokenRealm,
    tokenRegistryKey: tokenRealm ? `${tokenRealm}.ibcUSDC` : "",
    tokenDecimals: 6,
    oracleFeedId: "USDC/USD",
    porReserveId: "IBCUSDC_BRIDGE",
    minFeedUsd8: 98_500_000n,
    feeInBps: 10,
    feeOutBps: 10,
    hardCapAusd: 250_000n * AUSD,
    maxSupplyBps: 2500,
  };
}

function buildPreset(params: {
  id: NetworkId;
  label: string;
  chainId: string;
  rpcUrl: string;
  rpcUrls?: string[];
  gnowebUrl: string;
  faucetUrl?: string;
  explorerUrl?: string;
  namespace: string;
  prefix?: string;
  withMocks: boolean;
  aggregatorUrl: string;
  porUrl?: string;
  wethToken?: string;
  ibcUsdcToken?: string;
  ugnotOverrides?: Partial<BranchPreset>;
}): AUSDNetworkConfig {
  const realms = ausdRealmsFor(params.namespace, params.withMocks, params.prefix ?? "ausd");
  const wethToken = params.wethToken ?? realms.mockWeth ?? "";
  const usdcToken = params.ibcUsdcToken ?? realms.mockIbcUsdc ?? "";
  return {
    id: params.id,
    label: params.label,
    chainId: params.chainId,
    rpcUrl: params.rpcUrl,
    rpcUrls: params.rpcUrls,
    gnowebUrl: params.gnowebUrl,
    faucetUrl: params.faucetUrl,
    explorerUrl: params.explorerUrl,
    namespace: params.namespace,
    oracleRealm: astroOracleRealm(params.namespace, "oracle_v2"),
    porRealm: astroOracleRealm(params.namespace, "por_v2"),
    aggregatorUrl: params.aggregatorUrl,
    porUrl: params.porUrl,
    realms,
    branches: [{ ...ugnotBranch(), ...(params.ugnotOverrides ?? {}) }, wethBranch(wethToken, 8)],
    psmAssets: [ibcUsdcPsmAsset(usdcToken)],
    astroPerpUrl: `${params.gnowebUrl}/r/${params.namespace || "astroperp"}${params.namespace ? "/astroperp_v2/engine" : "/engine"}`,
    requestTimeoutMs: 8000,
  };
}

/** Gno.land Onyx testnet — live `oracle_v2` + `por_v2` + `r/<ns>/ausd_v3/*` (with mock bridged tokens). */
export const ONYX_PRESET: AUSDNetworkConfig = buildPreset({
  id: "onyx",
  label: "Gno.land Onyx Testnet",
  chainId: "onyx-1",
  rpcUrl: "https://rpc.onyx.testnets.gno.land:443",
  rpcUrls: [
    "https://gnoland-testnet-rpc.itrocket.net",
    "https://gno.rpc.testnet.cumulo.me:443",
  ],
  gnowebUrl: "https://onyx.testnets.gno.land",
  faucetUrl: "https://onyx.testnets.gno.land/faucet",
  explorerUrl: "https://gnoscan.io",
  namespace: ONYX_NAMESPACE,
  prefix: "ausd_v3",
  withMocks: true,
  aggregatorUrl: ASTROORACLE_AGGREGATOR_URL,
  porUrl: ASTROORACLE_POR_URL,
});

/**
 * Gno.land mainnet — `oracle_v2` and `por_v2` live under `nym-astro000`,
 * and beta aUSD realms live under `nym-astro000/astrousd_beta/*` (token aUSDb).
 * Canonical bridged token realms (Union ZK-IBC) activate in Phase 2; until
 * then the wETH branch / PSM token realms are empty and builders refuse them.
 */
export const MAINNET_PRESET: AUSDNetworkConfig = buildPreset({
  id: "mainnet",
  label: "Gno.land Mainnet",
  chainId: "gnoland-1",
  rpcUrl: "https://rpc.gno.land:443",
  gnowebUrl: "https://gno.land",
  explorerUrl: "https://gnoscan.io",
  namespace: MAINNET_NAMESPACE,
  prefix: "astrousd_beta",
  withMocks: false,
  aggregatorUrl: ASTROORACLE_MAINNET_AGGREGATOR_URL,
  porUrl: ASTROORACLE_POR_URL,
  wethToken: "",
  ibcUsdcToken: "",
  ugnotOverrides: {
    minDebtAusd: 2n * AUSD,
    liqGasReserveAusd: 500_000n,
  },
});

/** Local `gnodev` devnet — un-namespaced workspace paths (`gno.land/r/ausd/*`, `gno.land/r/astrooracle/*`). */
export const GNODEV_PRESET: AUSDNetworkConfig = buildPreset({
  id: "local",
  label: "Local Devnet (gnodev)",
  chainId: "dev",
  rpcUrl: "http://127.0.0.1:26657",
  gnowebUrl: "http://127.0.0.1:8888",
  namespace: "",
  withMocks: true,
  aggregatorUrl: "http://127.0.0.1:8080",
});

export const NETWORK_PRESETS: Record<NetworkId, AUSDNetworkConfig> = {
  onyx: ONYX_PRESET,
  mainnet: MAINNET_PRESET,
  local: GNODEV_PRESET,
};

/** Returns a deep-ish copy of a preset with optional overrides applied. */
export function getNetworkPreset(id: NetworkId, overrides: Partial<AUSDNetworkConfig> = {}): AUSDNetworkConfig {
  const base = NETWORK_PRESETS[id];
  if (!base) throw new Error(`unknown aUSD network: ${String(id)}`);
  return {
    ...base,
    realms: { ...base.realms, ...(overrides.realms ?? {}) },
    branches: (overrides.branches ?? base.branches).map((b) => ({ ...b })),
    psmAssets: (overrides.psmAssets ?? base.psmAssets).map((a) => ({ ...a })),
    ...Object.fromEntries(
      Object.entries(overrides).filter(([k]) => k !== "realms" && k !== "branches" && k !== "psmAssets")
    ),
  } as AUSDNetworkConfig;
}

export function findNetworkByChainId(chainId: string): AUSDNetworkConfig | undefined {
  return Object.values(NETWORK_PRESETS).find((n) => n.chainId === chainId);
}
