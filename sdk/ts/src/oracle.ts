// AstroOracle Pull-API fetcher + por_v2 `ExportPoRJSON()` parser.

import { parseJSONLossless, toBig, toBool, toNum, toStr } from "./encoding.js";
import { BPS_SCALE, MAX_UINT64 } from "./math.js";
import type {
  AllPricesResponse,
  PoRGuardReason,
  PoRHealthStatus,
  PoRReserve,
  PoRSnapshot,
  PriceBundle,
  PullOptions,
} from "./types.js";

const DEFAULT_MAX_AGE_SEC = 60;
const SAFE_FEED_ID_RE = /^[A-Za-z0-9/_-]{1,64}$/;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface AstroOracleFetcherOptions {
  aggregatorUrl: string;
  timeoutMs?: number;
  fetch?: FetchLike;
}

export function assertSafeFeedId(feedId: string): string {
  const clean = feedId.trim();
  if (!SAFE_FEED_ID_RE.test(clean)) throw new Error(`invalid feedID: "${feedId}"`);
  return clean;
}

/** Validates quorum, feed_id, price/timestamp positivity, packed payload presence, decimals, and freshness/skew. Throws on failure. */
export function validatePriceBundle(bundle: PriceBundle, opts: PullOptions = {}, expectedFeedId?: string): void {
  if (!bundle.feed_id) {
    throw new Error("AstroOracle bundle is missing feed_id");
  }
  if (expectedFeedId && bundle.feed_id !== expectedFeedId) {
    throw new Error(`AstroOracle feed_id mismatch: got "${bundle.feed_id}", expected "${expectedFeedId}"`);
  }
  const minSigners = opts.minSigners ?? bundle.threshold ?? 1;
  if (!bundle.quorum_met || bundle.signer_count < minSigners) {
    throw new Error(`AstroOracle quorum not met for ${bundle.feed_id}: ${bundle.signer_count}/${minSigners}`);
  }
  if (!Number.isFinite(bundle.median_price) || bundle.median_price <= 0) {
    throw new Error(`AstroOracle bundle for ${bundle.feed_id} has invalid median_price=${bundle.median_price}`);
  }
  if (!Number.isFinite(bundle.median_timestamp) || bundle.median_timestamp <= 0) {
    throw new Error(`AstroOracle bundle for ${bundle.feed_id} has invalid median_timestamp=${bundle.median_timestamp}`);
  }
  if (!bundle.packed_observations) {
    throw new Error(`AstroOracle bundle for ${bundle.feed_id} is missing packed_observations`);
  }
  if (bundle.decimals !== 8) {
    // aUSD oracle_adapter hard-requires Decimals == 8 (GNO-L6); reject early client-side.
    throw new Error(`AstroOracle bundle for ${bundle.feed_id} has decimals=${bundle.decimals}, expected 8`);
  }
  const maxAge = opts.maxAgeSec ?? DEFAULT_MAX_AGE_SEC;
  if (maxAge > 0) {
    const now = opts.nowUnixSec ?? Math.floor(Date.now() / 1000);
    const age = now - bundle.median_timestamp;
    if (age < -30) throw new Error(`AstroOracle bundle timestamp too far in future for ${bundle.feed_id}: skew=${-age}s`);
    if (age > maxAge) throw new Error(`AstroOracle bundle stale for ${bundle.feed_id}: age=${age}s > ${maxAge}s`);
  }
}

/** Minimal AstroOracle Aggregator Pull-API client (`/api/pull`). */
export class AstroOracleFetcher {
  readonly aggregatorUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: FetchLike;

  constructor(opts: AstroOracleFetcherOptions) {
    if (!opts.aggregatorUrl) throw new Error("AstroOracleFetcher: aggregatorUrl is required");
    this.aggregatorUrl = opts.aggregatorUrl.trim().replace(/\/+$/, "");
    this.timeoutMs = opts.timeoutMs ?? 8000;
    this.fetchImpl = opts.fetch ?? ((input, init) => fetch(input, init));
  }

  private async getJSON<T>(url: string): Promise<T> {
    const res = await this.fetchImpl(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) throw new Error(`AstroOracle HTTP ${res.status} for ${url}`);
    return (await res.json()) as T;
  }

  /** `GET {agg}/v1/prices/{feed}` → validated M-of-N bundle. */
  async fetchPullBundle(feedId: string, opts: PullOptions = {}): Promise<PriceBundle> {
    const id = assertSafeFeedId(feedId);
    const qs = opts.fresh ? "?fresh=1" : "";
    const bundle = await this.getJSON<PriceBundle>(`${this.aggregatorUrl}/v1/prices/${encodeURIComponent(id)}${qs}`);
    validatePriceBundle(bundle, opts, id);
    return bundle;
  }

  /** `GET {agg}/v1/prices` → every bundle (only valid ones unless `filterValid === false`). */
  async fetchAllPullBundles(opts: PullOptions & { filterValid?: boolean } = {}): Promise<PriceBundle[]> {
    const qs = opts.fresh ? "?fresh=1" : "";
    const res = await this.getJSON<AllPricesResponse>(`${this.aggregatorUrl}/v1/prices${qs}`);
    const feeds = Array.isArray(res.feeds) ? res.feeds : [];
    if (opts.filterValid === false) return feeds;
    return feeds.filter((b) => {
      try {
        validatePriceBundle(b, opts);
        return true;
      } catch {
        return false;
      }
    });
  }

  /** Convenience: feed → median price (1e8) for every valid bundle. */
  async fetchPricesUsd8(opts: PullOptions = {}): Promise<Record<string, bigint>> {
    const out: Record<string, bigint> = {};
    for (const b of await this.fetchAllPullBundles(opts)) out[b.feed_id] = BigInt(Math.round(b.median_price));
    return out;
  }

  /** Fetches fresh packed observations for one feed (the `packedObs` arg of aUSD entrypoints). */
  async fetchPackedObs(feedId: string, opts: PullOptions = {}): Promise<string> {
    return (await this.fetchPullBundle(feedId, opts)).packed_observations;
  }
}

// ---------------- por_v2 ----------------

interface RawReserve {
  reserve_id?: unknown;
  asset_symbol?: unknown;
  custodian?: unknown;
  asset_type?: unknown;
  decimals?: unknown;
  min_backing_bps?: unknown;
  max_age_sec?: unknown;
  mint_cap_scaled?: unknown;
  manual_paused?: unknown;
  auto_paused?: unknown;
  mint_allowed?: unknown;
  has_attestation?: unknown;
  reserves_scaled?: unknown;
  liabilities_scaled?: unknown;
  nav_scaled?: unknown;
  backing_ratio_bps?: unknown;
  timestamp?: unknown;
  block_height?: unknown;
  round_id?: unknown;
  signer_count?: unknown;
}

interface RawPoR {
  chain_id?: unknown;
  block_height?: unknown;
  block_time?: unknown;
  threshold?: unknown;
  signer_count?: unknown;
  reserves?: RawReserve[];
}

/** Parses the JSON produced by `por_v2.ExportPoRJSON()` (lossless for uint64 fields). */
export function parsePoRExportJSON(jsonText: string): PoRSnapshot {
  const raw = parseJSONLossless<RawPoR>(jsonText);
  if (!raw || typeof raw !== "object") throw new Error("por_v2: invalid ExportPoRJSON payload");
  const reserves: PoRReserve[] = (Array.isArray(raw.reserves) ? raw.reserves : []).map((r) => ({
    reserveId: toStr(r.reserve_id),
    assetSymbol: toStr(r.asset_symbol),
    custodian: toStr(r.custodian),
    assetType: toStr(r.asset_type),
    decimals: toNum(r.decimals),
    minBackingBps: toBig(r.min_backing_bps),
    maxAgeSec: toNum(r.max_age_sec),
    mintCapScaled: toBig(r.mint_cap_scaled),
    manualPaused: toBool(r.manual_paused),
    autoPaused: toBool(r.auto_paused),
    mintAllowed: toBool(r.mint_allowed),
    hasAttestation: toBool(r.has_attestation),
    reservesScaled: toBig(r.reserves_scaled),
    liabilitiesScaled: toBig(r.liabilities_scaled),
    navScaled: toBig(r.nav_scaled),
    backingRatioBps: toBig(r.backing_ratio_bps),
    timestamp: toNum(r.timestamp),
    blockHeight: toNum(r.block_height),
    roundId: toBig(r.round_id),
    signerCount: toNum(r.signer_count),
  }));
  return {
    chainId: toStr(raw.chain_id),
    blockHeight: toNum(raw.block_height),
    blockTime: toNum(raw.block_time),
    threshold: toNum(raw.threshold),
    signerCount: toNum(raw.signer_count),
    reserves,
  };
}

/**
 * Re-evaluates `por_v2.AssertMintAllowed(reserveID, 0)` client-side — exactly
 * what `por_guard.AssertBridgeHealthy` enforces on-chain.
 */
export function evaluatePoRHealth(reserve: PoRReserve | undefined, nowUnixSec: number, reserveId = ""): PoRHealthStatus {
  const id = reserve?.reserveId ?? reserveId;
  const status = (healthy: boolean, reason: PoRGuardReason): PoRHealthStatus => ({
    reserveId: id,
    healthy,
    reason,
    backingRatioBps: reserve?.backingRatioBps ?? 0n,
    minBackingBps: reserve?.minBackingBps ?? 0n,
    ageSec: reserve?.hasAttestation ? Math.max(0, nowUnixSec - reserve.timestamp) : -1,
  });
  if (!reserve) return status(false, "reserve_not_configured");
  if (reserve.manualPaused) return status(false, "manual_pause_active");
  if (reserve.autoPaused) return status(false, "undercollateralized_circuit_breaker");
  if (!reserve.hasAttestation) return status(false, "no_reserve_attestation");
  if (nowUnixSec - reserve.timestamp > reserve.maxAgeSec) return status(false, "attestation_expired");
  if (reserve.backingRatioBps < reserve.minBackingBps) return status(false, "backing_below_minimum_bps");
  if (reserve.liabilitiesScaled > 0n) {
    const projectedBps = (reserve.reservesScaled * BPS_SCALE) / reserve.liabilitiesScaled;
    if (projectedBps > MAX_UINT64 || projectedBps < reserve.minBackingBps) {
      return status(false, "mint_breaches_backing_ratio");
    }
  }
  if (reserve.mintCapScaled > 0n && reserve.liabilitiesScaled > reserve.mintCapScaled) {
    return status(false, "exceeds_mint_cap");
  }
  return status(true, "ok");
}

/** Health for a named reserve inside a snapshot (uses snapshot block_time as "now" by default). */
export function porHealthFor(snapshot: PoRSnapshot, reserveId: string, nowUnixSec = snapshot.blockTime): PoRHealthStatus {
  return evaluatePoRHealth(
    snapshot.reserves.find((r) => r.reserveId === reserveId),
    nowUnixSec,
    reserveId
  );
}
