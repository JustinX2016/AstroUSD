// AUSDClient — ABCI `vm/qeval` decoders + Adena 1-popup multi-message builders
// for the aUSD realms (cdp_engine, stability_pool, psm, ausd, por_guard).

import {
  derivePkgAddress,
  encodeBase64,
  decodeBase64,
  isGnoAddress,
  parseJSONLossless,
  qevalBigInt,
  qevalBool,
  qevalError,
  qevalString,
  parseQevalValues,
  unquoteGoString,
  toBig,
  toBool,
  toNum,
  toStr,
} from "./encoding.js";
import { AstroOracleFetcher, parsePoRExportJSON, porHealthFor, type FetchLike } from "./oracle.js";
import { getNetworkPreset } from "./networks.js";
import type {
  AdenaMessage,
  AdenaProvider,
  AUSDNetworkConfig,
  AUSDTokenState,
  BranchKind,
  BranchOverview,
  BranchPreset,
  InvariantResult,
  NetworkId,
  PoRHealthStatus,
  PoRSnapshot,
  PSMAssetPreset,
  PSMAssetView,
  PSMState,
  PullOptions,
  RedemptionQueueBand,
  SPPoolView,
  SPPositionView,
  TxManifest,
  VaultView,
} from "./types.js";
import { MAX_UINT64 } from "./math.js";

type Amount = bigint | number | string;
type JsonObj = Record<string, unknown>;

const VALID_COINS_RE = /^\d+[a-z][a-z0-9/]{1,63}(,\d+[a-z][a-z0-9/]{1,63})*$/;
const SAFE_ARG_RE = /^[0-9A-Za-z,;|:._\/+=\-]*$/;
const SAFE_ID_RE = /^[A-Za-z0-9_\-./]{1,64}$/;

/** Default gas budgets per action (oracle verification is the dominant cost). */
export const GAS_PRESETS = {
  openVault: 120_000_000,
  adjustVault: 110_000_000,
  closeVault: 90_000_000,
  setRateDelegate: 15_000_000,
  spDeposit: 30_000_000,
  spWithdraw: 30_000_000,
  spClaim: 25_000_000,
  redeem: 120_000_000,
  psmSwapIn: 100_000_000,
  psmSwapOut: 80_000_000,
  faucet: 10_000_000,
} as const;

// ---------------- validation helpers ----------------

export function toU64(value: Amount, name: string): bigint {
  let v: bigint;
  if (typeof value === "bigint") v = value;
  else if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new RangeError(`${name} must be a safe integer`);
    v = BigInt(value);
  } else {
    const s = value.trim();
    if (!/^\d+$/.test(s)) throw new RangeError(`${name} must be a non-negative integer string`);
    v = BigInt(s);
  }
  if (v < 0n || v > MAX_UINT64) throw new RangeError(`${name} out of uint64 range`);
  return v;
}

function assertSafeId(value: string, name: string): string {
  const v = value.trim();
  if (!SAFE_ID_RE.test(v)) throw new Error(`invalid ${name}: "${value}"`);
  return v;
}

function assertPackedObs(value: string | undefined, name = "packedObs"): string {
  const v = (value ?? "").trim();
  if (!SAFE_ARG_RE.test(v)) throw new Error(`invalid ${name}: unexpected characters`);
  return v;
}

function assertAddress(addr: string, name: string): string {
  const a = addr.trim();
  if (!isGnoAddress(a)) throw new Error(`invalid ${name} address: "${addr}"`);
  return a;
}

export function validateSendCoins(send: string | undefined): string {
  const clean = (send ?? "").trim();
  if (!clean) return "";
  if (!VALID_COINS_RE.test(clean)) throw new Error(`invalid coin send string: "${send}"`);
  return clean;
}

function quoteGno(v: string): string {
  return JSON.stringify(v);
}

// ---------------- JSON → typed decoders ----------------

export function decodeBranch(o: JsonObj): BranchOverview {
  return {
    branchId: toStr(o.branch_id),
    kind: (toStr(o.kind) || "NATIVE_UGNOT") as BranchKind,
    symbol: toStr(o.symbol),
    collateralDecimals: toNum(o.collateral_decimals),
    oracleFeedId: toStr(o.oracle_feed_id),
    porReserveId: toStr(o.por_reserve_id),
    mcrBps: toNum(o.mcr_bps),
    ccrBps: toNum(o.ccr_bps),
    scrBps: toNum(o.scr_bps),
    minRateBps: toNum(o.min_rate_bps),
    maxRateBps: toNum(o.max_rate_bps),
    totalCollateral: toBig(o.total_collateral),
    totalDebtAusd: toBig(o.total_debt_ausd),
    debtCapAusd: toBig(o.debt_cap_ausd),
    priceUsd8: toBig(o.price_usd8),
    tcrBps: toBig(o.tcr_bps),
    vaultCount: toNum(o.vault_count),
    avgRateBps: toNum(o.avg_rate_bps),
    redeemBaseRateBps: toNum(o.redeem_base_rate_bps),
    recoveryMode: toBool(o.recovery_mode),
    mintPaused: toBool(o.mint_paused),
    shutdown: toBool(o.shutdown),
  };
}

export function decodeVault(o: JsonObj): VaultView {
  const d = (o.delegate ?? {}) as JsonObj;
  return {
    id: toBig(o.id),
    branchId: toStr(o.branch_id),
    owner: toStr(o.owner),
    collateral: toBig(o.collateral),
    principalDebt: toBig(o.principal_debt),
    totalDebtAusd: toBig(o.total_debt_ausd),
    liqGasReserveAusd: toBig(o.liq_gas_reserve_ausd),
    annualRateBps: toNum(o.annual_rate_bps),
    lastInterestTime: toNum(o.last_interest_time),
    lastRateChangeTime: toNum(o.last_rate_change_time),
    icrBps: toBig(o.icr_bps),
    delegate: {
      delegate: toStr(d.delegate),
      minRateBps: toNum(d.min_rate_bps),
      maxRateBps: toNum(d.max_rate_bps),
      enabled: toBool(d.enabled),
    },
  };
}

export function decodeBand(o: JsonObj): RedemptionQueueBand {
  return { rateBps: toNum(o.rate_bps), debtAusd: toBig(o.debt_ausd), vaultCount: toNum(o.vault_count) };
}

export function decodeSPPool(o: JsonObj): SPPoolView {
  return {
    branchId: toStr(o.branch_id),
    totalDeposits: toBig(o.total_deposits),
    p: toStr(o.p),
    epoch: toBig(o.epoch),
    scale: toBig(o.scale),
    totalCollateralHeld: toBig(o.total_collateral_held),
    totalYieldReserve: toBig(o.total_yield_reserve),
    minDepositAusd: toBig(o.min_deposit_ausd),
    ...(o.withdraw_cooldown_sec !== undefined ? { withdrawCooldownSec: toNum(o.withdraw_cooldown_sec) } : {}),
    interestAprBps: toNum(o.interest_apr_bps),
    liquidationAprBps: toNum(o.liquidation_apr_bps),
  };
}

export function decodeSPPosition(o: JsonObj): SPPositionView {
  return {
    branchId: toStr(o.branch_id),
    depositor: toStr(o.depositor),
    initialAusd: toBig(o.initial_ausd),
    compoundedAusd: toBig(o.compounded_ausd),
    collateralGain: toBig(o.collateral_gain),
    yieldGainAusd: toBig(o.yield_gain_ausd),
    epoch: toBig(o.epoch),
    scale: toBig(o.scale),
    updatedAt: toNum(o.updated_at),
    ...(o.last_deposit_time !== undefined ? { lastDepositTime: toNum(o.last_deposit_time) } : {}),
  };
}

export function decodePSMAsset(o: JsonObj): PSMAssetView {
  return {
    assetId: toStr(o.asset_id),
    tokenDecimals: toNum(o.token_decimals),
    oracleFeedId: toStr(o.oracle_feed_id),
    porReserveId: toStr(o.por_reserve_id),
    minFeedUsd8: toBig(o.min_feed_usd8),
    feeInBps: toNum(o.fee_in_bps),
    feeOutBps: toNum(o.fee_out_bps),
    hardCapAusd: toBig(o.hard_cap_ausd),
    maxSupplyBps: toNum(o.max_supply_bps),
    pausedIn: toBool(o.paused_in),
    pausedOut: toBool(o.paused_out),
    mintedAusd: toBig(o.minted_ausd),
    custodyBalance: toBig(o.custody_balance),
  };
}

export function decodePSMState(o: JsonObj): PSMState {
  const assets = Array.isArray(o.assets) ? (o.assets as JsonObj[]) : [];
  return {
    paused: toBool(o.paused),
    totalMintedAusd: toBig(o.total_minted_ausd),
    ...(o.effective_supply_ausd !== undefined ? { effectiveSupplyAusd: toBig(o.effective_supply_ausd) } : {}),
    ...(o.supply_ref_window_sec !== undefined ? { supplyRefWindowSec: toNum(o.supply_ref_window_sec) } : {}),
    assets: assets.map(decodePSMAsset),
  };
}

// ---------------- client ----------------

export interface AUSDClientOptions {
  fetch?: FetchLike;
  maxRetries?: number;
}

export class AUSDClient {
  readonly config: AUSDNetworkConfig;
  readonly oracle: AstroOracleFetcher;
  private readonly endpoints: string[];
  private readonly timeoutMs: number;
  private readonly fetchImpl: FetchLike;
  private readonly addrCache = new Map<string, string>();

  constructor(config: AUSDNetworkConfig, opts: AUSDClientOptions = {}) {
    if (!config.chainId || !config.rpcUrl) throw new Error("AUSDClient: chainId and rpcUrl are required");
    this.config = config;
    this.endpoints = Array.from(
      new Set([config.rpcUrl, ...(config.rpcUrls ?? [])].map((u) => u.trim().replace(/\/+$/, "")).filter(Boolean))
    );
    this.timeoutMs = config.requestTimeoutMs ?? 8000;
    this.fetchImpl = opts.fetch ?? ((input, init) => fetch(input, init));
    this.oracle = new AstroOracleFetcher({
      aggregatorUrl: config.aggregatorUrl,
      timeoutMs: this.timeoutMs,
      fetch: this.fetchImpl,
    });
  }

  static forNetwork(id: NetworkId, overrides: Partial<AUSDNetworkConfig> = {}, opts: AUSDClientOptions = {}): AUSDClient {
    return new AUSDClient(getNetworkPreset(id, overrides), opts);
  }
  static forOnyx(overrides: Partial<AUSDNetworkConfig> = {}, opts: AUSDClientOptions = {}): AUSDClient {
    return AUSDClient.forNetwork("onyx", overrides, opts);
  }
  static forMainnet(overrides: Partial<AUSDNetworkConfig> = {}, opts: AUSDClientOptions = {}): AUSDClient {
    return AUSDClient.forNetwork("mainnet", overrides, opts);
  }
  static forGnodev(overrides: Partial<AUSDNetworkConfig> = {}, opts: AUSDClientOptions = {}): AUSDClient {
    return AUSDClient.forNetwork("local", overrides, opts);
  }

  /** Realm address (bech32) of any pkg path, memoised. */
  realmAddress(pkgPath: string): string {
    let a = this.addrCache.get(pkgPath);
    if (!a) {
      a = derivePkgAddress(pkgPath);
      this.addrCache.set(pkgPath, a);
    }
    return a;
  }

  branch(branchId: string): BranchPreset {
    const b = this.config.branches.find((x) => x.branchId === branchId);
    if (!b) throw new Error(`unknown branch "${branchId}" on ${this.config.chainId}`);
    return b;
  }

  psmAsset(assetId: string): PSMAssetPreset {
    const a = this.config.psmAssets.find((x) => x.assetId === assetId);
    if (!a) throw new Error(`unknown PSM asset "${assetId}" on ${this.config.chainId}`);
    return a;
  }

  // ---------- ABCI ----------

  /** Raw `vm/qeval` of `<pkgPath>.<expr>` with RPC failover. Returns decoded text output. */
  async qevalRaw(pkgPath: string, expr: string): Promise<string> {
    const data = encodeBase64(`${pkgPath}.${expr}`);
    let lastErr: unknown;
    for (const url of this.endpoints) {
      try {
        const res = await this.fetchImpl(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(this.timeoutMs),
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: "ausd",
            method: "abci_query",
            params: { path: "vm/qeval", data },
          }),
        });
        if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
        const payload = (await res.json()) as {
          result?: { response?: { ResponseBase?: { Data?: string | null; Error?: unknown; Log?: string } } };
          error?: { message?: string; data?: string };
        };
        if (payload.error) throw new Error(payload.error.data || payload.error.message || "RPC error");
        const rb = payload.result?.response?.ResponseBase;
        if (rb?.Error) {
          // Application errors are deterministic — do not fail over.
          const msg = rb.Log || JSON.stringify(rb.Error);
          throw Object.assign(new Error(`qeval ${pkgPath}.${expr.split("(")[0]}: ${msg}`), { abci: true });
        }
        if (!rb?.Data) throw new Error("empty qeval response");
        return decodeBase64(rb.Data);
      } catch (err) {
        lastErr = err;
        if ((err as { abci?: boolean }).abci) throw err;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }

  async qevalJSON<T = JsonObj>(pkgPath: string, expr: string): Promise<T> {
    const raw = await this.qevalRaw(pkgPath, expr);
    return parseJSONLossless<T>(qevalString(raw));
  }

  // ---------- cdp_engine ----------

  async getBranches(): Promise<BranchOverview[]> {
    const r = await this.qevalJSON<{ branches?: JsonObj[] }>(this.config.realms.cdpEngine, "ExportBranchesJSON()");
    return (r.branches ?? []).map(decodeBranch);
  }

  async getBranch(branchId: string): Promise<BranchOverview> {
    const id = assertSafeId(branchId, "branchId");
    return decodeBranch(await this.qevalJSON(this.config.realms.cdpEngine, `ExportBranchJSON(${quoteGno(id)})`));
  }

  async getVault(vaultId: Amount): Promise<VaultView> {
    const id = toU64(vaultId, "vaultId");
    return decodeVault(await this.qevalJSON(this.config.realms.cdpEngine, `ExportVaultJSON(${id})`));
  }

  async getVaultsByOwner(owner: string): Promise<VaultView[]> {
    const a = assertAddress(owner, "owner");
    const r = await this.qevalJSON<{ vaults?: JsonObj[] }>(
      this.config.realms.cdpEngine,
      `ExportVaultsByOwnerJSON(${quoteGno(a)})`
    );
    return (r.vaults ?? []).map(decodeVault);
  }

  /** Sorted-rate redemption queue aggregated into `bandBps`-wide bands. */
  async getRedemptionQueue(branchId: string, bandBps = 50): Promise<RedemptionQueueBand[]> {
    const id = assertSafeId(branchId, "branchId");
    const w = toU64(bandBps, "bandBps");
    const r = await this.qevalJSON<{ bands?: JsonObj[] }>(
      this.config.realms.cdpEngine,
      `ExportRateCurveJSON(${quoteGno(id)}, ${w})`
    );
    return (r.bands ?? []).map(decodeBand).sort((a, b) => a.rateBps - b.rateBps);
  }

  async checkEngineInvariants(): Promise<InvariantResult> {
    return this.checkInvariantsOf(this.config.realms.cdpEngine);
  }

  // ---------- stability_pool ----------

  async getSPPool(branchId: string): Promise<SPPoolView> {
    const id = assertSafeId(branchId, "branchId");
    return decodeSPPool(await this.qevalJSON(this.config.realms.stabilityPool, `ExportPoolJSON(${quoteGno(id)})`));
  }

  async getSPPosition(branchId: string, depositor: string): Promise<SPPositionView> {
    const id = assertSafeId(branchId, "branchId");
    const a = assertAddress(depositor, "depositor");
    return decodeSPPosition(
      await this.qevalJSON(this.config.realms.stabilityPool, `GetDepositorPositionJSON(${quoteGno(id)}, ${quoteGno(a)})`)
    );
  }

  async checkSPInvariants(): Promise<InvariantResult> {
    return this.checkInvariantsOf(this.config.realms.stabilityPool);
  }

  // ---------- psm ----------

  async getPSMState(): Promise<PSMState> {
    return decodePSMState(await this.qevalJSON(this.config.realms.psm, "ExportPSMJSON()"));
  }

  // ---------- ausd ----------

  async totalSupply(): Promise<bigint> {
    return qevalBigInt(await this.qevalRaw(this.config.realms.ausd, "TotalSupply()"));
  }

  async balanceOf(owner: string): Promise<bigint> {
    const a = assertAddress(owner, "owner");
    return qevalBigInt(await this.qevalRaw(this.config.realms.ausd, `BalanceOf(${quoteGno(a)})`));
  }

  async allowance(owner: string, spender: string): Promise<bigint> {
    const o = assertAddress(owner, "owner");
    const s = assertAddress(spender, "spender");
    return qevalBigInt(await this.qevalRaw(this.config.realms.ausd, `Allowance(${quoteGno(o)}, ${quoteGno(s)})`));
  }

  async getTokenState(): Promise<AUSDTokenState> {
    const [supplyRaw, capRaw, pausedRaw] = await Promise.all([
      this.qevalRaw(this.config.realms.ausd, "TotalSupply()"),
      this.qevalRaw(this.config.realms.ausd, "GlobalDebtCap()"),
      this.qevalRaw(this.config.realms.ausd, "MintPaused()"),
    ]);
    return {
      totalSupply: qevalBigInt(supplyRaw),
      globalDebtCap: qevalBigInt(capRaw),
      mintPaused: qevalBool(pausedRaw),
    };
  }

  /** Balance of any GRC-20 realm exposing `BalanceOf(address)`. */
  async tokenBalanceOf(tokenRealm: string, owner: string): Promise<bigint> {
    const a = assertAddress(owner, "owner");
    return qevalBigInt(await this.qevalRaw(tokenRealm, `BalanceOf(${quoteGno(a)})`));
  }

  // ---------- por_guard / por_v2 ----------

  /** `por_guard.IsBridgeHealthy(reserveID) (bool, string)` — non-panicking mirror of AssertBridgeHealthy. */
  async getBridgeStatus(reserveId: string): Promise<{ healthy: boolean; reason: string }> {
    const id = assertSafeId(reserveId, "reserveId");
    const raw = await this.qevalRaw(this.config.realms.porGuard, `IsBridgeHealthy(${quoteGno(id)})`);
    const vals = parseQevalValues(raw);
    const r = vals[1]?.raw ?? "";
    return { healthy: qevalBool(raw, 0), reason: r.startsWith('"') ? unquoteGoString(r) : r };
  }

  /** Live `por_v2.ExportPoRJSON()` snapshot. */
  async getPoRSnapshot(): Promise<PoRSnapshot> {
    const raw = await this.qevalRaw(this.config.porRealm, "ExportPoRJSON()");
    return parsePoRExportJSON(qevalString(raw));
  }

  async getPoRHealth(reserveId: string, nowUnixSec?: number): Promise<PoRHealthStatus> {
    const snap = await this.getPoRSnapshot();
    return porHealthFor(snap, reserveId, nowUnixSec ?? snap.blockTime);
  }

  async checkInvariantsOf(pkgPath: string): Promise<InvariantResult> {
    const err = qevalError(await this.qevalRaw(pkgPath, "CheckInvariants()"));
    return { ok: err === null, error: err ?? "" };
  }

  /** Runs CheckInvariants() on cdp_engine, stability_pool and psm. */
  async checkAllInvariants(): Promise<Record<"cdpEngine" | "stabilityPool" | "psm", InvariantResult>> {
    const [cdpEngine, stabilityPool, psm] = await Promise.all([
      this.checkInvariantsOf(this.config.realms.cdpEngine),
      this.checkInvariantsOf(this.config.realms.stabilityPool),
      this.checkInvariantsOf(this.config.realms.psm),
    ]);
    return { cdpEngine, stabilityPool, psm };
  }

  // ---------- oracle helpers ----------

  /** Fresh packed observations for a branch's oracle feed. */
  async fetchBranchPackedObs(branchId: string, opts: PullOptions = {}): Promise<string> {
    return this.oracle.fetchPackedObs(this.branch(branchId).oracleFeedId, opts);
  }

  // =====================================================================
  // Adena 1-popup multi-message transaction builders
  // =====================================================================

  private call(caller: string, pkgPath: string, func: string, args: string[], send = ""): AdenaMessage {
    return {
      type: "/vm.m_call",
      value: { caller, send: validateSendCoins(send), pkg_path: pkgPath, func, args },
    };
  }

  private approve(caller: string, tokenRealm: string, spenderRealm: string, amount: bigint): AdenaMessage {
    if (!tokenRealm) throw new Error("token realm is not configured on this network");
    return this.call(caller, tokenRealm, "Approve", [this.realmAddress(spenderRealm), amount.toString()]);
  }

  private manifest(title: string, messages: AdenaMessage[], gasWanted: number): TxManifest {
    return { title, messages, gasWanted, gasFee: Math.ceil(gasWanted / 100), memo: `aUSD: ${title}` };
  }

  /** OpenVaultUgnot — sends ugnot collateral and mints aUSD in one call. */
  buildOpenVaultUgnot(p: {
    caller: string;
    collateralUgnot: Amount;
    mintAusd: Amount;
    annualRateBps: Amount;
    packedObs: string;
  }): TxManifest {
    const caller = assertAddress(p.caller, "caller");
    const coll = toU64(p.collateralUgnot, "collateralUgnot");
    if (coll === 0n) throw new RangeError("collateralUgnot must be > 0");
    const msg = this.call(
      caller,
      this.config.realms.cdpEngine,
      "OpenVaultUgnot",
      [toU64(p.mintAusd, "mintAusd").toString(), toU64(p.annualRateBps, "annualRateBps").toString(), assertPackedObs(p.packedObs)],
      `${coll}ugnot`
    );
    return this.manifest("Open GNOT vault", [msg], GAS_PRESETS.openVault);
  }

  /** Approve(collateral token → cdp_engine) + OpenVaultGRC20. */
  buildOpenVaultGRC20(p: {
    caller: string;
    branchId: string;
    collAmount: Amount;
    mintAusd: Amount;
    annualRateBps: Amount;
    packedObs: string;
  }): TxManifest {
    const caller = assertAddress(p.caller, "caller");
    const br = this.branch(assertSafeId(p.branchId, "branchId"));
    if (br.kind !== "BRIDGED_GRC20") throw new Error(`branch ${br.branchId} is not a GRC-20 branch`);
    const coll = toU64(p.collAmount, "collAmount");
    if (coll === 0n) throw new RangeError("collAmount must be > 0");
    const msgs = [
      this.approve(caller, br.tokenRealm, this.config.realms.cdpEngine, coll),
      this.call(caller, this.config.realms.cdpEngine, "OpenVaultGRC20", [
        br.branchId,
        coll.toString(),
        toU64(p.mintAusd, "mintAusd").toString(),
        toU64(p.annualRateBps, "annualRateBps").toString(),
        assertPackedObs(p.packedObs),
      ]),
    ];
    return this.manifest(`Open ${br.symbol} vault`, msgs, GAS_PRESETS.openVault);
  }

  /**
   * AdjustVault — optional Approve(aUSD) for repay and Approve(token) for GRC-20
   * collateral top-ups are bundled ahead of the call; ugnot top-ups ride `send`.
   */
  buildAdjustVault(p: {
    caller: string;
    vaultId: Amount;
    branchId: string;
    addColl?: Amount;
    withdrawColl?: Amount;
    mintAusd?: Amount;
    repayAusd?: Amount;
    newRateBps: Amount;
    packedObs: string;
  }): TxManifest {
    const caller = assertAddress(p.caller, "caller");
    const br = this.branch(assertSafeId(p.branchId, "branchId"));
    const isUgnot = br.kind === "NATIVE_UGNOT";
    const add = toU64(p.addColl ?? 0n, "addColl");
    const withdraw = toU64(p.withdrawColl ?? 0n, "withdrawColl");
    const mint = toU64(p.mintAusd ?? 0n, "mintAusd");
    const repay = toU64(p.repayAusd ?? 0n, "repayAusd");
    if (add > 0n && withdraw > 0n) throw new Error("cannot add and withdraw collateral in the same adjustment");
    if (mint > 0n && repay > 0n) throw new Error("cannot mint and repay in the same adjustment");
    const msgs: AdenaMessage[] = [];
    if (repay > 0n) msgs.push(this.approve(caller, this.config.realms.ausd, this.config.realms.cdpEngine, repay));
    if (!isUgnot && add > 0n) msgs.push(this.approve(caller, br.tokenRealm, this.config.realms.cdpEngine, add));
    msgs.push(
      this.call(
        caller,
        this.config.realms.cdpEngine,
        "AdjustVault",
        [
          toU64(p.vaultId, "vaultId").toString(),
          add.toString(),
          withdraw.toString(),
          mint.toString(),
          repay.toString(),
          toU64(p.newRateBps, "newRateBps").toString(),
          String(isUgnot),
          assertPackedObs(p.packedObs),
        ],
        isUgnot && add > 0n ? `${add}ugnot` : ""
      )
    );
    return this.manifest(`Adjust vault #${toU64(p.vaultId, "vaultId")}`, msgs, GAS_PRESETS.adjustVault);
  }

  /**
   * Approve(aUSD → cdp_engine, repayAllowance) + CloseVault. `repayAllowanceAusd`
   * should be the net debt (total − gas reserve) plus a small accrual buffer.
   */
  buildCloseVault(p: { caller: string; vaultId: Amount; repayAllowanceAusd: Amount; packedObs?: string }): TxManifest {
    const caller = assertAddress(p.caller, "caller");
    const id = toU64(p.vaultId, "vaultId");
    const allowance = toU64(p.repayAllowanceAusd, "repayAllowanceAusd");
    const msgs: AdenaMessage[] = [];
    if (allowance > 0n) msgs.push(this.approve(caller, this.config.realms.ausd, this.config.realms.cdpEngine, allowance));
    msgs.push(this.call(caller, this.config.realms.cdpEngine, "CloseVault", [id.toString(), assertPackedObs(p.packedObs)]));
    return this.manifest(`Close vault #${id}`, msgs, GAS_PRESETS.closeVault);
  }

  /** SetRateDelegate — delegate may only call UpdateDelegatedRate within [min,max]. */
  buildSetRateDelegate(p: {
    caller: string;
    vaultId: Amount;
    delegate: string;
    minRateBps: Amount;
    maxRateBps: Amount;
    enabled: boolean;
  }): TxManifest {
    const caller = assertAddress(p.caller, "caller");
    const min = toU64(p.minRateBps, "minRateBps");
    const max = toU64(p.maxRateBps, "maxRateBps");
    if (min > max) throw new RangeError("minRateBps must be <= maxRateBps");
    const msg = this.call(caller, this.config.realms.cdpEngine, "SetRateDelegate", [
      toU64(p.vaultId, "vaultId").toString(),
      assertAddress(p.delegate, "delegate"),
      min.toString(),
      max.toString(),
      String(p.enabled),
    ]);
    return this.manifest(p.enabled ? "Enable Auto-Rate Delegate" : "Disable Auto-Rate Delegate", [msg], GAS_PRESETS.setRateDelegate);
  }

  /** Approve(aUSD → stability_pool) + Deposit. */
  buildDepositSP(p: { caller: string; branchId: string; amountAusd: Amount }): TxManifest {
    const caller = assertAddress(p.caller, "caller");
    const id = assertSafeId(p.branchId, "branchId");
    const amt = toU64(p.amountAusd, "amountAusd");
    if (amt === 0n) throw new RangeError("amountAusd must be > 0");
    const msgs = [
      this.approve(caller, this.config.realms.ausd, this.config.realms.stabilityPool, amt),
      this.call(caller, this.config.realms.stabilityPool, "Deposit", [id, amt.toString()]),
    ];
    return this.manifest(`Deposit to ${id} Stability Pool`, msgs, GAS_PRESETS.spDeposit);
  }

  /** stability_pool.Withdraw (also pays out collateral + yield gains). */
  buildWithdrawSP(p: { caller: string; branchId: string; amountAusd: Amount }): TxManifest {
    const caller = assertAddress(p.caller, "caller");
    const id = assertSafeId(p.branchId, "branchId");
    const msg = this.call(caller, this.config.realms.stabilityPool, "Withdraw", [id, toU64(p.amountAusd, "amountAusd").toString()]);
    return this.manifest(`Withdraw from ${id} Stability Pool`, [msg], GAS_PRESETS.spWithdraw);
  }

  /** stability_pool.ClaimGains — collateral + aUSD yield, principal stays deposited. */
  buildClaimSPGains(p: { caller: string; branchId: string }): TxManifest {
    const caller = assertAddress(p.caller, "caller");
    const id = assertSafeId(p.branchId, "branchId");
    return this.manifest(
      `Claim ${id} SP gains`,
      [this.call(caller, this.config.realms.stabilityPool, "ClaimGains", [id])],
      GAS_PRESETS.spClaim
    );
  }

  /** stability_pool.CompoundYield — folds aUSD yield into principal. */
  buildCompoundSPYield(p: { caller: string; branchId: string }): TxManifest {
    const caller = assertAddress(p.caller, "caller");
    const id = assertSafeId(p.branchId, "branchId");
    return this.manifest(
      `Compound ${id} SP yield`,
      [this.call(caller, this.config.realms.stabilityPool, "CompoundYield", [id])],
      GAS_PRESETS.spClaim
    );
  }

  /** Approve(aUSD → cdp_engine) + Redeem against the lowest-rate vaults. */
  buildRedeem(p: {
    caller: string;
    branchId: string;
    ausdAmount: Amount;
    maxFeeBps: Amount;
    maxIterations?: number;
    packedObs: string;
  }): TxManifest {
    const caller = assertAddress(p.caller, "caller");
    const br = this.branch(assertSafeId(p.branchId, "branchId"));
    const amt = toU64(p.ausdAmount, "ausdAmount");
    if (amt === 0n) throw new RangeError("ausdAmount must be > 0");
    const iters = p.maxIterations ?? 50;
    if (!Number.isSafeInteger(iters) || iters < 1 || iters > 200) throw new RangeError("maxIterations must be 1..200");
    const msgs = [
      this.approve(caller, this.config.realms.ausd, this.config.realms.cdpEngine, amt),
      this.call(caller, this.config.realms.cdpEngine, "Redeem", [
        br.branchId,
        amt.toString(),
        toU64(p.maxFeeBps, "maxFeeBps").toString(),
        String(iters),
        assertPackedObs(p.packedObs),
      ]),
    ];
    return this.manifest(`Redeem aUSD for ${br.symbol}`, msgs, GAS_PRESETS.redeem);
  }

  /** Approve(asset → psm) + SwapInToAUSD (4-gate checked on-chain). */
  buildSwapInToAUSD(p: { caller: string; assetId: string; amountIn: Amount; minAusdOut: Amount; packedFeedObs: string }): TxManifest {
    const caller = assertAddress(p.caller, "caller");
    const asset = this.psmAsset(assertSafeId(p.assetId, "assetId"));
    const amt = toU64(p.amountIn, "amountIn");
    if (amt === 0n) throw new RangeError("amountIn must be > 0");
    const msgs = [
      this.approve(caller, asset.tokenRealm, this.config.realms.psm, amt),
      this.call(caller, this.config.realms.psm, "SwapInToAUSD", [
        asset.assetId,
        amt.toString(),
        toU64(p.minAusdOut, "minAusdOut").toString(),
        assertPackedObs(p.packedFeedObs, "packedFeedObs"),
      ]),
    ];
    return this.manifest(`PSM swap ${asset.symbol} → aUSD`, msgs, GAS_PRESETS.psmSwapIn);
  }

  /** Approve(aUSD → psm) + SwapOutFromAUSD (always open unless global pause). */
  buildSwapOutFromAUSD(p: { caller: string; assetId: string; ausdIn: Amount; minAssetOut: Amount }): TxManifest {
    const caller = assertAddress(p.caller, "caller");
    const asset = this.psmAsset(assertSafeId(p.assetId, "assetId"));
    const amt = toU64(p.ausdIn, "ausdIn");
    if (amt === 0n) throw new RangeError("ausdIn must be > 0");
    const msgs = [
      this.approve(caller, this.config.realms.ausd, this.config.realms.psm, amt),
      this.call(caller, this.config.realms.psm, "SwapOutFromAUSD", [
        asset.assetId,
        amt.toString(),
        toU64(p.minAssetOut, "minAssetOut").toString(),
      ]),
    ];
    return this.manifest(`PSM swap aUSD → ${asset.symbol}`, msgs, GAS_PRESETS.psmSwapOut);
  }

  /** Mock token faucet (onyx-1 / gnodev only). */
  buildFaucet(p: { caller: string; tokenRealm: string }): TxManifest {
    const caller = assertAddress(p.caller, "caller");
    if (!p.tokenRealm) throw new Error("token realm is not configured");
    return this.manifest("Mock token faucet", [this.call(caller, p.tokenRealm, "Faucet", [])], GAS_PRESETS.faucet);
  }

  /** Fetches a fresh oracle bundle for `feedId` and builds a manifest with it (atomic pull + action). */
  async withFreshPrice(feedId: string, build: (packedObs: string) => TxManifest, opts: PullOptions = {}): Promise<TxManifest> {
    const packed = await this.oracle.fetchPackedObs(feedId, opts);
    return build(packed);
  }
}

// ---------------- Adena execution helpers ----------------

export interface ExecuteOptions {
  expectedChainId?: string;
  expectedCaller?: string;
}

/** Signs a manifest in ONE Adena popup after verifying the active chain & account. */
export async function executeManifest(
  adena: AdenaProvider,
  manifest: TxManifest,
  opts: ExecuteOptions = {}
): Promise<{ hash?: string; height?: string }> {
  if (opts.expectedChainId || opts.expectedCaller) {
    const acc = await adena.GetAccount();
    if (!acc.data?.address) throw new Error(acc.message || "unable to read active Adena account");
    if (opts.expectedChainId && (!acc.data.chainId || acc.data.chainId !== opts.expectedChainId)) {
      throw new Error(`Adena is on "${acc.data.chainId || "unknown"}" but the dApp targets "${opts.expectedChainId}"`);
    }
    if (opts.expectedCaller && acc.data.address !== opts.expectedCaller) {
      throw new Error(`active Adena account changed to ${acc.data.address}; reconnect before signing`);
    }
  }
  for (const m of manifest.messages) {
    if (opts.expectedCaller && m.value.caller !== opts.expectedCaller) {
      throw new Error("manifest caller does not match the connected account");
    }
  }
  const res = await adena.DoContract({
    messages: manifest.messages,
    gasFee: manifest.gasFee,
    gasWanted: manifest.gasWanted,
    memo: manifest.memo,
  });
  if (res.status !== "success" || (typeof res.code === "number" && res.code !== 0)) {
    throw new Error(res.message || "transaction rejected or failed");
  }
  return res.data ?? {};
}

function posixQuote(s: string): string {
  return `'${s.replace(/[\x00-\x1f\x7f]/g, " ").replace(/'/g, `'\\''`)}'`;
}

/** Shell-safe `gnokey maketx call` equivalents (one per message — not atomic). */
export function buildGnokeyCli(manifest: TxManifest, chainId: string, remote: string, keyName = "mykey"): string {
  const key = /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(keyName) ? keyName : posixQuote(keyName);
  return manifest.messages
    .map((m) => {
      const args = m.value.args.map((a) => ` -args=${posixQuote(a)}`).join("");
      const send = m.value.send ? ` -send=${posixQuote(m.value.send)}` : "";
      return (
        `gnokey maketx call -pkgpath=${posixQuote(m.value.pkg_path)} -func=${posixQuote(m.value.func)}${args}${send}` +
        ` -gas-fee=${manifest.gasFee}ugnot -gas-wanted=${manifest.gasWanted} -chainid=${posixQuote(chainId)}` +
        ` -remote=${posixQuote(remote)} -broadcast -- ${key}`
      );
    })
    .join("\n");
}
