import { test } from "node:test";
import assert from "node:assert/strict";
import { AUSDClient, buildGnokeyCli, executeManifest, GAS_PRESETS, toU64 } from "../client.js";
import { derivePkgAddress, encodeBase64 } from "../encoding.js";
import {
  GNODEV_PRESET,
  MAINNET_PRESET,
  ONYX_NAMESPACE,
  ONYX_PRESET,
  findNetworkByChainId,
  getNetworkPreset,
} from "../networks.js";
import type { AdenaProvider, TxManifest } from "../types.js";
import { POR_JSON } from "./fixtures.js";

const USER = "g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x";
const PACKED = "150000000,1799999995,aa,bb";

function goString(s: string): string {
  return `(${JSON.stringify(s)} string)`;
}

/** Fake ABCI RPC: maps `<pkg>.<expr>` → raw qeval text. */
function fakeRpc(table: Record<string, string>, seen: string[] = []) {
  return async (_url: string, init?: RequestInit): Promise<Response> => {
    const body = JSON.parse(String(init?.body)) as { params: { path: string; data: string } };
    assert.equal(body.params.path, "vm/qeval");
    const expr = Buffer.from(body.params.data, "base64").toString("utf8");
    seen.push(expr);
    const out = table[expr];
    if (out === undefined) {
      return new Response(
        JSON.stringify({ result: { response: { ResponseBase: { Error: { msg: "x" }, Log: `unknown: ${expr}` } } } })
      );
    }
    return new Response(
      JSON.stringify({ result: { response: { ResponseBase: { Data: Buffer.from(out).toString("base64") } } } })
    );
  };
}

test("network presets: onyx-1 namespace, live oracle_v2/por_v2, r/ausd/* realms", () => {
  assert.equal(ONYX_PRESET.chainId, "onyx-1");
  assert.equal(ONYX_PRESET.namespace, ONYX_NAMESPACE);
  assert.equal(ONYX_PRESET.oracleRealm, `gno.land/r/${ONYX_NAMESPACE}/astrooracle/oracle_v2`);
  assert.equal(ONYX_PRESET.porRealm, `gno.land/r/${ONYX_NAMESPACE}/astrooracle/por_v2`);
  assert.equal(ONYX_PRESET.realms.cdpEngine, `gno.land/r/${ONYX_NAMESPACE}/ausd_v3/cdp_engine`);
  assert.equal(ONYX_PRESET.realms.stabilityPool, `gno.land/r/${ONYX_NAMESPACE}/ausd_v3/stability_pool`);
  assert.equal(ONYX_PRESET.realms.psm, `gno.land/r/${ONYX_NAMESPACE}/ausd_v3/psm`);
  assert.equal(ONYX_PRESET.realms.ausd, `gno.land/r/${ONYX_NAMESPACE}/ausd_v3/ausd`);
  assert.equal(ONYX_PRESET.realms.porGuard, `gno.land/r/${ONYX_NAMESPACE}/ausd_v3/por_guard`);
  assert.equal(ONYX_PRESET.realms.mockWeth, `gno.land/r/${ONYX_NAMESPACE}/ausd_v3/mock_bridged/mock_weth`);
  assert.equal(ONYX_PRESET.realms.mockIbcUsdc, `gno.land/r/${ONYX_NAMESPACE}/ausd_v3/mock_bridged/mock_ibcusdc`);
  assert.equal(ONYX_PRESET.aggregatorUrl, "https://www.astroteam.site/api/pull");

  assert.equal(MAINNET_PRESET.chainId, "gnoland-1");
  assert.equal(MAINNET_PRESET.porRealm, "gno.land/r/nym-astro000/astrooracle/por_v2");
  assert.equal(MAINNET_PRESET.realms.cdpEngine, "gno.land/r/nym-astro000/astrousd_beta/cdp_engine");
  assert.equal(MAINNET_PRESET.realms.ausd, "gno.land/r/nym-astro000/astrousd_beta/ausd");
  assert.equal(MAINNET_PRESET.aggregatorUrl, "https://www.astroteam.site/api/mainnet/pull");
  assert.equal(MAINNET_PRESET.branches[0]!.minDebtAusd, 2_000_000n);
  assert.equal(MAINNET_PRESET.branches[0]!.liqGasReserveAusd, 500_000n);
  assert.equal(MAINNET_PRESET.realms.mockWeth, undefined);
  assert.equal(MAINNET_PRESET.branches[1]!.collateralDecimals, 8);

  assert.equal(GNODEV_PRESET.chainId, "dev");
  assert.equal(GNODEV_PRESET.oracleRealm, "gno.land/r/astrooracle/oracle_v2");
  assert.equal(GNODEV_PRESET.realms.cdpEngine, "gno.land/r/ausd/cdp_engine");

  // risk parameters from docs/RISK_AND_TOKENOMICS.md
  const [ugnot, weth] = ONYX_PRESET.branches;
  assert.equal(ugnot!.branchId, "ugnot");
  assert.equal(ugnot!.mcrBps, 15000);
  assert.equal(ugnot!.ccrBps, 18000);
  assert.equal(weth!.branchId, "weth");
  assert.equal(weth!.mcrBps, 12500);
  assert.equal(weth!.collateralDecimals, 8);
  assert.equal(weth!.porReserveId, "WETH_BRIDGE");
  assert.equal(weth!.tokenRegistryKey, `${ONYX_PRESET.realms.mockWeth}.wETH`);
  assert.equal(MAINNET_PRESET.branches[1]!.tokenRegistryKey, "");
  const psm = ONYX_PRESET.psmAssets[0]!;
  assert.equal(psm.minFeedUsd8, 98_500_000n);
  assert.equal(psm.maxSupplyBps, 2500);
  assert.equal(psm.porReserveId, "IBCUSDC_BRIDGE");
  assert.equal(psm.tokenRegistryKey, `${ONYX_PRESET.realms.mockIbcUsdc}.ibcUSDC`);
  assert.equal(MAINNET_PRESET.psmAssets[0]!.tokenRegistryKey, "");

  assert.equal(findNetworkByChainId("onyx-1")?.id, "onyx");
  const o = getNetworkPreset("onyx", { rpcUrl: "http://x" });
  assert.equal(o.rpcUrl, "http://x");
  assert.equal(ONYX_PRESET.rpcUrl, "https://rpc.onyx.testnets.gno.land:443");
  assert.throws(() => getNetworkPreset("nope" as never));
});

test("qeval decoders: cdp_engine / stability_pool / psm / ausd / por_guard / por_v2", async () => {
  const c = ONYX_PRESET.realms;
  const seen: string[] = [];
  const table: Record<string, string> = {
    [`${c.cdpEngine}.ExportBranchesJSON()`]: goString(
      JSON.stringify({
        branches: [
          {
            branch_id: "ugnot", kind: "NATIVE_UGNOT", symbol: "GNOT", collateral_decimals: 6, oracle_feed_id: "GNOT/USD",
            por_reserve_id: "", mcr_bps: 15000, ccr_bps: 18000, scr_bps: 11500, min_rate_bps: 50, max_rate_bps: 5000,
            total_collateral: 5000000000000, total_debt_ausd: 2000000000000, debt_cap_ausd: 500000000000,
            price_usd8: 150000000, tcr_bps: 37500, vault_count: 12, avg_rate_bps: 520, redeem_base_rate_bps: 0,
            recovery_mode: false, mint_paused: false, shutdown: false,
          },
        ],
      })
    ),
    [`${c.cdpEngine}.ExportVaultJSON(7)`]: goString(
      '{"id":7,"branch_id":"weth","owner":"' + USER + '","collateral":1000000000000000000,"principal_debt":1500000000,' +
        '"total_debt_ausd":1510000000,"liq_gas_reserve_ausd":10000000,"annual_rate_bps":450,"last_interest_time":1,' +
        '"last_rate_change_time":1,"icr_bps":19867,"delegate":{"delegate":"' + USER + '","min_rate_bps":100,"max_rate_bps":900,"enabled":true}}'
    ),
    [`${c.cdpEngine}.ExportVaultsByOwnerJSON("${USER}")`]: goString('{"vaults":[]}'),
    [`${c.cdpEngine}.ExportRateCurveJSON("ugnot", 50)`]: goString(
      '{"branch_id":"ugnot","bands":[{"rate_bps":450,"debt_ausd":5,"vault_count":1},{"rate_bps":100,"debt_ausd":3,"vault_count":2}]}'
    ),
    [`${c.cdpEngine}.CheckInvariants()`]: "(nil error)",
    [`${c.stabilityPool}.CheckInvariants()`]: "(undefined)\n",
    [`${c.psm}.CheckInvariants()`]: '(&errors.errorString{s:"psm custody mismatch"} *errors.errorString)',
    [`${c.stabilityPool}.ExportPoolJSON("ugnot")`]: goString(
      '{"branch_id":"ugnot","total_deposits":800000000000,"p":"1000000000000000000","epoch":0,"scale":1,' +
        '"total_collateral_held":0,"total_yield_reserve":5,"min_deposit_ausd":10000000,"withdraw_cooldown_sec":3600,"interest_apr_bps":910,"liquidation_apr_bps":240}'
    ),
    [`${c.stabilityPool}.GetDepositorPositionJSON("ugnot", "${USER}")`]: goString(
      '{"branch_id":"ugnot","depositor":"' + USER + '","initial_ausd":100,"compounded_ausd":98,"collateral_gain":3,"yield_gain_ausd":1,"epoch":0,"scale":0,"updated_at":9,"last_deposit_time":5}'
    ),
    [`${c.psm}.ExportPSMJSON()`]: goString(
      '{"paused":false,"total_minted_ausd":42,"effective_supply_ausd":2400000000000,"supply_ref_window_sec":86400,"assets":[{"asset_id":"ibcUSDC","token_decimals":6,"oracle_feed_id":"USDC/USD",' +
        '"por_reserve_id":"IBCUSDC_BRIDGE","min_feed_usd8":98500000,"fee_in_bps":10,"fee_out_bps":10,"hard_cap_ausd":250000000000,' +
        '"max_supply_bps":2500,"paused_in":false,"paused_out":false,"minted_ausd":42,"custody_balance":42}]}'
    ),
    [`${c.ausd}.TotalSupply()`]: "(2500000000000 int64)",
    [`${c.ausd}.BalanceOf("${USER}")`]: "(1234 int64)",
    [`${c.ausd}.GlobalDebtCap()`]: "(10000000000000 uint64)",
    [`${c.ausd}.MintPaused()`]: "(true bool)",
    [`${c.porGuard}.IsBridgeHealthy("WETH_BRIDGE")`]: '(false bool)\n("undercollateralized_circuit_breaker" string)',
    [`${ONYX_PRESET.porRealm}.ExportPoRJSON()`]: goString(POR_JSON),
  };
  const client = AUSDClient.forOnyx({ rpcUrls: [] }, { fetch: fakeRpc(table, seen) });

  const branches = await client.getBranches();
  assert.equal(branches[0]!.branchId, "ugnot");
  assert.equal(branches[0]!.totalCollateral, 5_000_000_000_000n);
  assert.equal(branches[0]!.tcrBps, 37500n);

  const v = await client.getVault(7);
  assert.equal(v.collateral, 10n ** 18n);
  assert.equal(v.delegate.enabled, true);
  assert.equal(v.annualRateBps, 450);
  assert.deepEqual(await client.getVaultsByOwner(USER), []);

  const q = await client.getRedemptionQueue("ugnot");
  assert.deepEqual(q.map((b) => b.rateBps), [100, 450]);

  const inv = await client.checkAllInvariants();
  assert.equal(inv.cdpEngine.ok, true);
  assert.equal(inv.stabilityPool.ok, true);
  assert.equal(inv.stabilityPool.error, "");
  assert.equal(inv.psm.ok, false);
  assert.equal(inv.psm.error, "psm custody mismatch");

  const pool = await client.getSPPool("ugnot");
  assert.equal(pool.totalDeposits, 800_000_000_000n);
  assert.equal(pool.scale, 1n);
  assert.equal(pool.withdrawCooldownSec, 3600);
  const pos = await client.getSPPosition("ugnot", USER);
  assert.equal(pos.compoundedAusd, 98n);
  assert.equal(pos.lastDepositTime, 5);

  const psm = await client.getPSMState();
  assert.equal(psm.assets[0]!.minFeedUsd8, 98_500_000n);
  assert.equal(psm.effectiveSupplyAusd, 2_400_000_000_000n);
  assert.equal(psm.supplyRefWindowSec, 86400);
  assert.equal(await client.totalSupply(), 2_500_000_000_000n);
  assert.equal(await client.balanceOf(USER), 1234n);
  assert.deepEqual(await client.getTokenState(), {
    totalSupply: 2_500_000_000_000n,
    globalDebtCap: 10_000_000_000_000n,
    mintPaused: true,
  });

  assert.deepEqual(await client.getBridgeStatus("WETH_BRIDGE"), {
    healthy: false,
    reason: "undercollateralized_circuit_breaker",
  });
  const h = await client.getPoRHealth("WETH_BRIDGE");
  assert.equal(h.backingRatioBps, 9200n);
  assert.equal(h.healthy, false);

  await assert.rejects(() => client.getVaultsByOwner("bogus"), /invalid owner/);
  await assert.rejects(() => client.getBranch('x") ; evil('), /invalid branchId/);
  await assert.rejects(() => client.getBranch("MISSING"), /unknown: /);
});

test("qevalRaw fails over to the next RPC on transport errors only", async () => {
  const hits: string[] = [];
  const fetchImpl = async (url: string): Promise<Response> => {
    hits.push(url);
    if (url.includes("bad")) throw new Error("ECONNREFUSED");
    return new Response(
      JSON.stringify({ result: { response: { ResponseBase: { Data: encodeBase64("(7 uint64)") } } } })
    );
  };
  const client = AUSDClient.forOnyx({ rpcUrl: "https://bad.example", rpcUrls: ["https://good.example/"] }, { fetch: fetchImpl });
  assert.equal(await client.totalSupply(), 7n);
  assert.deepEqual(hits, ["https://bad.example", "https://good.example"]);
});

function funcs(m: TxManifest): string[] {
  return m.messages.map((x) => `${x.value.pkg_path.split("/").pop()}.${x.value.func}`);
}

test("Adena builders: vault lifecycle", () => {
  const client = AUSDClient.forOnyx();
  const r = ONYX_PRESET.realms;
  const engineAddr = derivePkgAddress(r.cdpEngine);

  const open = client.buildOpenVaultUgnot({
    caller: USER, collateralUgnot: 1_000_000_000n, mintAusd: 500_000_000n, annualRateBps: 450, packedObs: PACKED,
  });
  assert.equal(open.messages.length, 1);
  assert.equal(open.messages[0]!.value.send, "1000000000ugnot");
  assert.deepEqual(open.messages[0]!.value.args, ["500000000", "450", PACKED]);
  assert.equal(open.gasWanted, GAS_PRESETS.openVault);
  assert.equal(open.gasFee, GAS_PRESETS.openVault / 100);

  const openWeth = client.buildOpenVaultGRC20({
    caller: USER, branchId: "weth", collAmount: 10n ** 8n, mintAusd: 1_000_000_000n, annualRateBps: 300, packedObs: PACKED,
  });
  assert.deepEqual(funcs(openWeth), ["mock_weth.Approve", "cdp_engine.OpenVaultGRC20"]);
  assert.deepEqual(openWeth.messages[0]!.value.args, [engineAddr, "100000000"]);
  assert.deepEqual(openWeth.messages[1]!.value.args, ["weth", "100000000", "1000000000", "300", PACKED]);
  assert.throws(() => client.buildOpenVaultGRC20({ caller: USER, branchId: "ugnot", collAmount: 1, mintAusd: 1, annualRateBps: 1, packedObs: "" }));

  const adjUgnot = client.buildAdjustVault({
    caller: USER, vaultId: 3, branchId: "ugnot", addColl: 5_000_000n, repayAusd: 1_000_000n, newRateBps: 500, packedObs: PACKED,
  });
  assert.deepEqual(funcs(adjUgnot), ["ausd.Approve", "cdp_engine.AdjustVault"]);
  assert.equal(adjUgnot.messages[1]!.value.send, "5000000ugnot");
  assert.deepEqual(adjUgnot.messages[1]!.value.args, ["3", "5000000", "0", "0", "1000000", "500", "true", PACKED]);

  const adjWeth = client.buildAdjustVault({
    caller: USER, vaultId: 4, branchId: "weth", addColl: 7n, mintAusd: 9n, newRateBps: 300, packedObs: PACKED,
  });
  assert.deepEqual(funcs(adjWeth), ["mock_weth.Approve", "cdp_engine.AdjustVault"]);
  assert.equal(adjWeth.messages[1]!.value.send, "");
  assert.equal(adjWeth.messages[1]!.value.args[6], "false");
  assert.throws(() => client.buildAdjustVault({ caller: USER, vaultId: 1, branchId: "ugnot", addColl: 1, withdrawColl: 1, newRateBps: 1, packedObs: "" }));
  assert.throws(() => client.buildAdjustVault({ caller: USER, vaultId: 1, branchId: "ugnot", mintAusd: 1, repayAusd: 1, newRateBps: 1, packedObs: "" }));

  const close = client.buildCloseVault({ caller: USER, vaultId: 3, repayAllowanceAusd: 501_000_000n });
  assert.deepEqual(funcs(close), ["ausd.Approve", "cdp_engine.CloseVault"]);
  assert.deepEqual(close.messages[0]!.value.args, [engineAddr, "501000000"]);
  assert.deepEqual(close.messages[1]!.value.args, ["3", ""]);

  const del = client.buildSetRateDelegate({ caller: USER, vaultId: 3, delegate: USER, minRateBps: 100, maxRateBps: 900, enabled: true });
  assert.deepEqual(del.messages[0]!.value.args, ["3", USER, "100", "900", "true"]);
  assert.throws(() => client.buildSetRateDelegate({ caller: USER, vaultId: 3, delegate: USER, minRateBps: 900, maxRateBps: 100, enabled: true }));
});

test("Adena builders: stability pool, redeem, PSM", () => {
  const client = AUSDClient.forOnyx();
  const r = ONYX_PRESET.realms;

  const dep = client.buildDepositSP({ caller: USER, branchId: "ugnot", amountAusd: 100_000_000n });
  assert.deepEqual(funcs(dep), ["ausd.Approve", "stability_pool.Deposit"]);
  assert.equal(dep.messages[0]!.value.args[0], derivePkgAddress(r.stabilityPool));
  assert.deepEqual(dep.messages[1]!.value.args, ["ugnot", "100000000"]);

  assert.deepEqual(funcs(client.buildWithdrawSP({ caller: USER, branchId: "weth", amountAusd: 1 })), ["stability_pool.Withdraw"]);
  assert.deepEqual(funcs(client.buildClaimSPGains({ caller: USER, branchId: "weth" })), ["stability_pool.ClaimGains"]);
  assert.deepEqual(funcs(client.buildCompoundSPYield({ caller: USER, branchId: "weth" })), ["stability_pool.CompoundYield"]);

  const red = client.buildRedeem({ caller: USER, branchId: "ugnot", ausdAmount: 1000n, maxFeeBps: 100, packedObs: PACKED });
  assert.deepEqual(funcs(red), ["ausd.Approve", "cdp_engine.Redeem"]);
  assert.deepEqual(red.messages[1]!.value.args, ["ugnot", "1000", "100", "50", PACKED]);
  assert.throws(() => client.buildRedeem({ caller: USER, branchId: "ugnot", ausdAmount: 1, maxFeeBps: 1, maxIterations: 0, packedObs: "" }));

  const sin = client.buildSwapInToAUSD({ caller: USER, assetId: "ibcUSDC", amountIn: 1_000_000n, minAusdOut: 999_000n, packedFeedObs: PACKED });
  assert.deepEqual(funcs(sin), ["mock_ibcusdc.Approve", "psm.SwapInToAUSD"]);
  assert.equal(sin.messages[0]!.value.args[0], derivePkgAddress(r.psm));
  assert.deepEqual(sin.messages[1]!.value.args, ["ibcUSDC", "1000000", "999000", PACKED]);

  const sout = client.buildSwapOutFromAUSD({ caller: USER, assetId: "ibcUSDC", ausdIn: 1_000_000n, minAssetOut: 999_000n });
  assert.deepEqual(funcs(sout), ["ausd.Approve", "psm.SwapOutFromAUSD"]);
  assert.deepEqual(sout.messages[1]!.value.args, ["ibcUSDC", "1000000", "999000"]);

  // every message is signed by the caller → one Adena popup
  for (const m of [...dep.messages, ...red.messages, ...sin.messages, ...sout.messages]) {
    assert.equal(m.value.caller, USER);
    assert.equal(m.type, "/vm.m_call");
  }
});

test("builders reject malformed input", () => {
  const client = AUSDClient.forOnyx();
  assert.throws(() => client.buildDepositSP({ caller: "g1bad", branchId: "ugnot", amountAusd: 1 }), /invalid caller/);
  assert.throws(() => client.buildDepositSP({ caller: USER, branchId: "ugnot", amountAusd: 0 }), /> 0/);
  assert.throws(() => client.buildDepositSP({ caller: USER, branchId: "ugnot", amountAusd: -1 }), /safe integer|uint64/);
  assert.throws(() => client.buildRedeem({ caller: USER, branchId: "NOPE", ausdAmount: 1, maxFeeBps: 1, packedObs: "" }), /unknown branch/);
  assert.throws(
    () => client.buildOpenVaultUgnot({ caller: USER, collateralUgnot: 1, mintAusd: 1, annualRateBps: 1, packedObs: "a\nb" }),
    /packedObs/
  );
  assert.throws(() => toU64("1.5", "x"));
  assert.throws(() => toU64(2n ** 64n, "x"), /uint64/);
  assert.equal(toU64("18446744073709551615", "x"), 2n ** 64n - 1n);
  // mainnet has no bridged token realm yet
  const main = AUSDClient.forMainnet();
  assert.throws(
    () => main.buildSwapInToAUSD({ caller: USER, assetId: "ibcUSDC", amountIn: 1, minAusdOut: 1, packedFeedObs: "" }),
    /not configured/
  );
  assert.equal(AUSDClient.forGnodev().config.chainId, "dev");
});

test("executeManifest verifies chain/account then signs in ONE DoContract popup", async () => {
  const client = AUSDClient.forOnyx();
  const m = client.buildDepositSP({ caller: USER, branchId: "ugnot", amountAusd: 100_000_000n });
  let doContractCalls = 0;
  const adena: AdenaProvider = {
    AddEstablish: async () => ({ code: 0, status: "success", type: "", message: "", data: {} }),
    GetAccount: async () => ({
      code: 0, status: "success", type: "", message: "",
      data: { address: USER, coins: "", chainId: "onyx-1", accountNumber: "1", sequence: "1", status: "ACTIVE" },
    }),
    DoContract: async (p) => {
      doContractCalls++;
      assert.equal(p.messages.length, 2);
      assert.equal(p.gasWanted, m.gasWanted);
      return { code: 0, status: "success", type: "", message: "", data: { hash: "ABC" } };
    },
  };
  assert.deepEqual(await executeManifest(adena, m, { expectedChainId: "onyx-1", expectedCaller: USER }), { hash: "ABC" });
  assert.equal(doContractCalls, 1);
  await assert.rejects(() => executeManifest(adena, m, { expectedChainId: "gnoland-1" }), /targets "gnoland-1"/);
  const emptyChain: AdenaProvider = {
    ...adena,
    GetAccount: async () => ({
      code: 0, status: "success", type: "", message: "",
      data: { address: USER, coins: "", chainId: "", accountNumber: "1", sequence: "1", status: "ACTIVE" },
    }),
  };
  await assert.rejects(() => executeManifest(emptyChain, m, { expectedChainId: "onyx-1" }), /targets "onyx-1"/);
  const rejecting: AdenaProvider = {
    ...adena,
    DoContract: async () => ({ code: 4000, status: "failure", type: "", message: "User rejected", data: {} }),
  };
  await assert.rejects(() => executeManifest(rejecting, m), /User rejected/);
});

test("buildGnokeyCli emits shell-safe commands with -flag=val and --", () => {
  const client = AUSDClient.forOnyx();
  const m = client.buildOpenVaultUgnot({ caller: USER, collateralUgnot: 5, mintAusd: 1, annualRateBps: 1, packedObs: "a;b" });
  const cli = buildGnokeyCli(m, "onyx-1", ONYX_PRESET.rpcUrl, "-my key");
  assert.match(cli, /^gnokey maketx call -pkgpath='.*cdp_engine' -func='OpenVaultUgnot'/);
  assert.match(cli, /-args='a;b'/);
  assert.match(cli, /-send='5ugnot'/);
  assert.match(cli, /-- '-my key'$/);
});
