import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AstroOracleFetcher,
  evaluatePoRHealth,
  parsePoRExportJSON,
  porHealthFor,
  validatePriceBundle,
} from "../oracle.js";
import { NOW, POR_JSON, bundle } from "./fixtures.js";


test("validatePriceBundle enforces quorum, payload, decimals==8 and freshness", () => {
  validatePriceBundle(bundle(), { nowUnixSec: NOW });
  assert.throws(() => validatePriceBundle(bundle({ quorum_met: false }), { nowUnixSec: NOW }), /quorum/);
  assert.throws(() => validatePriceBundle(bundle({ signer_count: 2 }), { nowUnixSec: NOW }), /quorum/);
  assert.throws(() => validatePriceBundle(bundle({ packed_observations: "" }), { nowUnixSec: NOW }), /packed/);
  assert.throws(() => validatePriceBundle(bundle({ decimals: 6 }), { nowUnixSec: NOW }), /decimals/);
  assert.throws(() => validatePriceBundle(bundle({ median_timestamp: NOW - 120 }), { nowUnixSec: NOW }), /stale/);
  assert.throws(() => validatePriceBundle(bundle({ median_timestamp: NOW + 60 }), { nowUnixSec: NOW }), /future/);
  assert.throws(() => validatePriceBundle(bundle({ median_price: 0 }), { nowUnixSec: NOW }), /median_price/);
  assert.throws(() => validatePriceBundle(bundle({ median_timestamp: 0 }), { nowUnixSec: NOW }), /median_timestamp/);
  assert.throws(() => validatePriceBundle(bundle({ feed_id: "ETH/USD" }), { nowUnixSec: NOW }, "GNOT/USD"), /feed_id mismatch/);
  validatePriceBundle(bundle({ median_timestamp: NOW - 120 }), { nowUnixSec: NOW, maxAgeSec: 0 });
});

test("AstroOracleFetcher hits /v1/prices/{feed} and filters invalid bundles", async () => {
  const calls: string[] = [];
  const fake = async (url: string): Promise<Response> => {
    calls.push(url);
    if (url.endsWith("/v1/prices")) {
      return new Response(
        JSON.stringify({
          chain_id: "onyx-1",
          realm_path: "x",
          feeds: [
            bundle(),
            bundle({ feed_id: "ETH/USD", median_price: 300_000_000_000 }),
            bundle({ feed_id: "BAD/USD", quorum_met: false }),
          ],
        })
      );
    }
    return new Response(JSON.stringify(bundle({ feed_id: "USDC/USD", median_price: 99_990_000 })));
  };
  const f = new AstroOracleFetcher({ aggregatorUrl: "https://agg.example/api/pull/", fetch: fake });
  const b = await f.fetchPullBundle("USDC/USD", { nowUnixSec: NOW, fresh: true });
  assert.equal(b.feed_id, "USDC/USD");
  assert.equal(calls[0], "https://agg.example/api/pull/v1/prices/USDC%2FUSD?fresh=1");
  const prices = await f.fetchPricesUsd8({ nowUnixSec: NOW });
  assert.deepEqual(prices, { "GNOT/USD": 150_000_000n, "ETH/USD": 300_000_000_000n });
  await assert.rejects(() => f.fetchPullBundle("bad feed!"), /invalid feedID/);
});

test("AstroOracleFetcher surfaces HTTP errors", async () => {
  const f = new AstroOracleFetcher({
    aggregatorUrl: "https://agg.example",
    fetch: async () => new Response("nope", { status: 503 }),
  });
  await assert.rejects(() => f.fetchPullBundle("GNOT/USD"), /HTTP 503/);
});

test("parsePoRExportJSON decodes por_v2 export losslessly", () => {
  const snap = parsePoRExportJSON(POR_JSON);
  assert.equal(snap.chainId, "onyx-1");
  assert.equal(snap.threshold, 3);
  assert.equal(snap.reserves.length, 2);
  const weth = snap.reserves.find((r) => r.reserveId === "WETH_BRIDGE")!;
  assert.equal(weth.backingRatioBps, 9200n);
  assert.equal(weth.autoPaused, true);
  assert.equal(weth.mintAllowed, false);
  assert.equal(weth.mintCapScaled, 18446744073709551615n);
  assert.equal(weth.roundId, 8n);
});

test("evaluatePoRHealth mirrors AssertMintAllowed(id, 0) reasons", () => {
  const snap = parsePoRExportJSON(POR_JSON);
  const usdc = porHealthFor(snap, "IBCUSDC_BRIDGE");
  assert.equal(usdc.healthy, true);
  assert.equal(usdc.reason, "ok");
  assert.equal(usdc.ageSec, 100);
  const weth = porHealthFor(snap, "WETH_BRIDGE");
  assert.equal(weth.healthy, false);
  assert.equal(weth.reason, "undercollateralized_circuit_breaker");
  assert.equal(porHealthFor(snap, "WATOM_BRIDGE").reason, "reserve_not_configured");

  const base = snap.reserves[0]!;
  assert.equal(evaluatePoRHealth({ ...base, manualPaused: true }, NOW).reason, "manual_pause_active");
  assert.equal(evaluatePoRHealth({ ...base, hasAttestation: false }, NOW).reason, "no_reserve_attestation");
  assert.equal(evaluatePoRHealth(base, NOW + 1000).reason, "attestation_expired");
  assert.equal(evaluatePoRHealth({ ...base, backingRatioBps: 9999n }, NOW).reason, "backing_below_minimum_bps");
  // Recomputed ratio below min even if reported backingRatioBps looks ok (por.gno:467-472)
  assert.equal(
    evaluatePoRHealth({ ...base, reservesScaled: 950_000n, liabilitiesScaled: 1_000_000n, backingRatioBps: 10000n }, NOW).reason,
    "mint_breaches_backing_ratio"
  );
  // Liabilities exceed configured mintCapScaled (por.gno:473-475)
  assert.equal(
    evaluatePoRHealth({ ...base, mintCapScaled: 500_000_000_000n, liabilitiesScaled: 1_000_000_000_000n }, NOW).reason,
    "exceeds_mint_cap"
  );
});
