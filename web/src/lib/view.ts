// Live on-chain protocol view loaded from onyx-1 or gnodev RPC + AstroOracle Pull-API + por_v2.

import {
  AUSDClient,
  decodeBase64,
  encodeBase64,
  evaluatePoRHealth,
  icrBps,
  collValueUsd8,
  stabilityPoolAprBps,
  type AUSDNetworkConfig,
  type BranchPreset,
  type PoRHealthStatus,
  type PoRReserve,
  type PSMAssetPreset,
  type RedemptionQueueBand,
} from "@ausd/sdk";

export interface InvariantCheck {
  id: number;
  title: string;
  ok: boolean;
  detail: string;
}

export interface BranchView {
  preset: BranchPreset;
  registered: boolean;
  priceUsd8: bigint;
  totalCollateral: bigint;
  totalDebt: bigint;
  tcrBps: bigint;
  vaultCount: number;
  avgRateBps: number;
  bands: RedemptionQueueBand[];
  baseRateBps: bigint;
  secSinceRedeem: number;
  sp: {
    totalDeposits: bigint;
    p: string;
    epoch: bigint;
    scale: bigint;
    collateralHeld: bigint;
    interestAprBps: bigint;
    liquidationAprBps: bigint;
  };
  position: { initial: bigint; compounded: bigint; collGain: bigint; yieldGain: bigint };
  porHealth: PoRHealthStatus | null;
  mintPaused: boolean;
  shutdown: boolean;
}

export interface UserVault {
  id: bigint;
  branchId: string;
  collateral: bigint;
  debt: bigint;
  gasReserve: bigint;
  rateBps: number;
  lastRateChange: number;
  icrBps: bigint;
  delegate: { enabled: boolean; minRateBps: number; maxRateBps: number };
}

export type ViewNotice = "oracle_offline" | "por_pending" | "awaiting_activation";

export interface ProtocolView {
  deployed: boolean;
  pricesLive: boolean;
  porLive: boolean;
  now: number;
  caller: string;
  prices: Record<string, bigint>;
  branches: BranchView[];
  vaults: UserVault[];
  psm: { minted: bigint; custody: bigint; paused: boolean; pausedIn: boolean; effectiveSupply: bigint; asset: PSMAssetPreset };
  supply: bigint;
  por: PoRReserve[];
  porMeta: { threshold: number; signerCount: number; blockHeight: number };
  invariants: InvariantCheck[];
  wallet: { ugnot: bigint; weth: bigint; ibcusdc: bigint; ausd: bigint };
  notices: ViewNotice[];
  notes: string[];
}

/** Empty skeleton view used while the initial RPC query is in flight. */
export function emptyView(net: AUSDNetworkConfig, caller = ""): ProtocolView {
  const now = Math.floor(Date.now() / 1000);
  return {
    deployed: false,
    pricesLive: false,
    porLive: false,
    now,
    caller,
    prices: {},
    branches: net.branches.map((preset) => ({
      preset,
      registered: preset.kind === "NATIVE_UGNOT" || Boolean(preset.tokenRealm),
      priceUsd8: 0n,
      totalCollateral: 0n,
      totalDebt: 0n,
      tcrBps: 0n,
      vaultCount: 0,
      avgRateBps: 0,
      bands: [],
      baseRateBps: 0n,
      secSinceRedeem: 0,
      sp: {
        totalDeposits: 0n,
        p: "1000000000000000000",
        epoch: 0n,
        scale: 0n,
        collateralHeld: 0n,
        interestAprBps: 0n,
        liquidationAprBps: 0n,
      },
      position: { initial: 0n, compounded: 0n, collGain: 0n, yieldGain: 0n },
      porHealth: null,
      mintPaused: false,
      shutdown: false,
    })),
    vaults: [],
    psm: { minted: 0n, custody: 0n, paused: false, pausedIn: false, effectiveSupply: 0n, asset: net.psmAssets[0]! },
    supply: 0n,
    por: [],
    porMeta: { threshold: 3, signerCount: 4, blockHeight: 0 },
    invariants: [],
    wallet: { ugnot: 0n, weth: 0n, ibcusdc: 0n, ausd: 0n },
    notices: [],
    notes: [],
  };
}

async function bankUgnot(client: AUSDClient, addr: string): Promise<bigint> {
  const endpoints = Array.from(
    new Set([client.config.rpcUrl, ...(client.config.rpcUrls ?? [])].map((u) => u.trim().replace(/\/+$/, "")).filter(Boolean))
  );
  for (const url of endpoints) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(6000),
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "bank",
          method: "abci_query",
          params: { path: `bank/balances/${addr}`, data: encodeBase64("") },
        }),
      });
      if (!res.ok) continue;
      const j = (await res.json()) as { result?: { response?: { ResponseBase?: { Data?: string } } } };
      const data = j.result?.response?.ResponseBase?.Data;
      if (!data) return 0n;
      const m = /(\d+)ugnot/.exec(decodeBase64(data));
      return m ? BigInt(m[1]!) : 0n;
    } catch {
      // failover to next RPC endpoint
    }
  }
  return 0n;
}

function settle<T>(p: Promise<T>): Promise<T | undefined> {
  return p.then(
    (v) => v,
    () => undefined
  );
}

/** Loads 100% live state from RPC (`onyx-1` / `gnodev`), AstroOracle Pull-API, and `por_v2`. */
export async function loadLiveView(client: AUSDClient, caller: string | null): Promise<ProtocolView> {
  const net = client.config;
  const view = emptyView(net, caller ?? "");
  const notices: ViewNotice[] = [];
  const notes: string[] = [];

  const [prices, por, branches, psm, supply] = await Promise.all([
    settle(client.oracle.fetchPricesUsd8({ maxAgeSec: 600 })),
    settle(client.getPoRSnapshot()),
    settle(client.getBranches()),
    settle(client.getPSMState()),
    settle(client.totalSupply()),
  ]);

  view.now = por?.blockTime || Math.floor(Date.now() / 1000);

  if (prices && Object.keys(prices).length > 0) {
    view.prices = prices;
    view.pricesLive = true;
  } else {
    notices.push("oracle_offline");
    notes.push(`AstroOracle Pull-API (${net.aggregatorUrl}) is currently unreachable.`);
  }

  if (por) {
    view.por = por.reserves;
    view.porMeta = { threshold: por.threshold, signerCount: por.signerCount, blockHeight: por.blockHeight };
    view.porLive = true;
  } else {
    notices.push("por_pending");
    notes.push(`por_v2 realm not yet active at ${net.porRealm} (Pre-Flight Step 0).`);
  }

  const porHealth = (id: string) =>
    id && view.porLive ? evaluatePoRHealth(view.por.find((r) => r.reserveId === id), view.now, id) : null;

  if (branches !== undefined) {
    view.deployed = true;
    const rows = await Promise.all(
      net.branches.map(async (preset) => {
        const ov = branches.find((x) => x.branchId === preset.branchId);
        const registered = Boolean(ov);
        const [bands, pool, pos] = registered
          ? await Promise.all([
              settle(client.getRedemptionQueue(preset.branchId, 25)),
              settle(client.getSPPool(preset.branchId)),
              caller ? settle(client.getSPPosition(preset.branchId, caller)) : Promise.resolve(undefined),
            ])
          : [undefined, undefined, undefined];
        const livePrice = view.prices[preset.oracleFeedId] ?? 0n;
        const price =
          ov?.shutdown && ov.priceUsd8 > 0n
            ? ov.priceUsd8
            : livePrice > 0n
              ? livePrice
              : ov?.priceUsd8 ?? 0n;
        const debt = ov?.totalDebtAusd ?? 0n;
        const deposits = pool?.totalDeposits ?? 0n;
        const apr = stabilityPoolAprBps({ branchDebtAusd: debt, avgRateBps: ov?.avgRateBps ?? 0, depositsAusd: deposits });
        const tcr =
          debt > 0n && price > 0n
            ? icrBps(collValueUsd8(ov?.totalCollateral ?? 0n, price, preset.collateralDecimals), debt)
            : ov?.tcrBps ?? 0n;
        return {
          preset,
          registered,
          priceUsd8: price,
          totalCollateral: ov?.totalCollateral ?? 0n,
          totalDebt: debt,
          tcrBps: tcr,
          vaultCount: ov?.vaultCount ?? 0,
          avgRateBps: ov?.avgRateBps ?? 0,
          bands: bands ?? [],
          baseRateBps: BigInt(ov?.redeemBaseRateBps ?? 0),
          secSinceRedeem: 0,
          sp: {
            totalDeposits: deposits,
            p: pool?.p ?? "1000000000000000000",
            epoch: pool?.epoch ?? 0n,
            scale: pool?.scale ?? 0n,
            collateralHeld: pool?.totalCollateralHeld ?? 0n,
            interestAprBps: pool && pool.interestAprBps > 0 ? BigInt(pool.interestAprBps) : apr.interestAprBps,
            liquidationAprBps: BigInt(pool?.liquidationAprBps ?? 0),
          },
          position: {
            initial: pos?.initialAusd ?? 0n,
            compounded: pos?.compoundedAusd ?? 0n,
            collGain: pos?.collateralGain ?? 0n,
            yieldGain: pos?.yieldGainAusd ?? 0n,
          },
          porHealth: registered || preset.tokenRealm ? porHealth(preset.porReserveId) : null,
          mintPaused: ov?.mintPaused ?? false,
          shutdown: ov?.shutdown ?? false,
        } satisfies BranchView;
      })
    );
    view.branches = rows;

    if (psm) {
      const a = psm.assets.find((x) => x.assetId === net.psmAssets[0]!.assetId);
      view.psm = {
        minted: a?.mintedAusd ?? psm.totalMintedAusd,
        custody: a?.custodyBalance ?? 0n,
        paused: psm.paused,
        pausedIn: a?.pausedIn ?? false,
        effectiveSupply: psm.effectiveSupplyAusd ?? supply ?? 0n,
        asset: net.psmAssets[0]!,
      };
    }
    if (supply !== undefined) view.supply = supply;

    if (caller) {
      const vs = (await settle(client.getVaultsByOwner(caller))) ?? [];
      view.vaults = vs.map((v) => ({
        id: v.id,
        branchId: v.branchId,
        collateral: v.collateral,
        debt: v.totalDebtAusd,
        gasReserve: v.liqGasReserveAusd,
        rateBps: v.annualRateBps,
        lastRateChange: v.lastRateChangeTime,
        icrBps: v.icrBps,
        delegate: { enabled: v.delegate.enabled, minRateBps: v.delegate.minRateBps, maxRateBps: v.delegate.maxRateBps },
      }));
    }

    const inv = await settle(client.checkAllInvariants());
    if (inv) {
      view.invariants = [
        { id: 1, title: "cdp_engine.CheckInvariants()", ok: inv.cdpEngine.ok, detail: inv.cdpEngine.error || "nil" },
        { id: 2, title: "stability_pool.CheckInvariants()", ok: inv.stabilityPool.ok, detail: inv.stabilityPool.error || "nil" },
        { id: 3, title: "psm.CheckInvariants()", ok: inv.psm.ok, detail: inv.psm.error || "nil" },
      ];
    }
  } else {
    view.deployed = false;
    notices.push("awaiting_activation");
    notes.push(`Awaiting aUSD realm deployment on ${net.chainId} (${net.realms.cdpEngine}). Connect Adena once deployed to transact.`);
    view.branches = view.branches.map((b) => ({
      ...b,
      priceUsd8: view.prices[b.preset.oracleFeedId] ?? 0n,
      porHealth: porHealth(b.preset.porReserveId),
    }));
  }

  if (caller) {
    const [ugnot, ausd, weth, usdc] = await Promise.all([
      settle(bankUgnot(client, caller)),
      view.deployed ? settle(client.balanceOf(caller)) : Promise.resolve(undefined),
      net.realms.mockWeth ? settle(client.tokenBalanceOf(net.realms.mockWeth, caller)) : Promise.resolve(undefined),
      net.realms.mockIbcUsdc ? settle(client.tokenBalanceOf(net.realms.mockIbcUsdc, caller)) : Promise.resolve(undefined),
    ]);
    view.wallet = { ugnot: ugnot ?? 0n, ausd: ausd ?? 0n, weth: weth ?? 0n, ibcusdc: usdc ?? 0n };
  }

  view.notices = notices;
  view.notes = notes;
  return view;
}
