# @ausd/sdk

Zero-runtime-dependency TypeScript SDK for the **aUSD** stablecoin protocol on Gno.land
(`gnoland-1` Mainnet Beta `nym-astro000/astrousd_beta/*`, `onyx-1` Testnet `ausd_v3/*`, local `gnodev`). Spec: [`docs/TECHNICAL_SPEC.md`](../../docs/TECHNICAL_SPEC.md) §5.2.

```bash
npm install
npm test        # tsc build + node:test (36 tests)
npm run typecheck
```

## Modules

| Module | Purpose |
| :--- | :--- |
| `networks` | `MAINNET_PRESET` (`gnoland-1`, ns `nym-astro000`, prefix `astrousd_beta`), `ONYX_PRESET` (`onyx-1`, ns `g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x`, prefix `ausd_v3`), `GNODEV_PRESET` — realm paths for `oracle_v2`, `por_v2`, `r/ausd/*`, branch & PSM risk params |
| `oracle` | `AstroOracleFetcher` (Pull-API `GET {agg}/v1/prices[/feed]` or Mainnet `https://www.astroteam.site/api/mainnet/pull`, quorum + freshness + `decimals == 8` checks), `parsePoRExportJSON`, `evaluatePoRHealth` (client mirror of `por_v2.AssertMintAllowed(id, 0)`) |
| `client` | `AUSDClient` — `vm/qeval` decoders + Adena 1-popup multi-message builders, `executeManifest`, `buildGnokeyCli` |
| `math` | bigint mirrors of spec rounding (ICR, interest, cooldown fee, redemption risk/fee decay, PSM quotes & 4 gates, SP APR) |
| `encoding` | base64, SHA-256, bech32, `derivePkgAddress` (Gno `DerivePkgAddr`), qeval output parser |

## Quick start

```ts
import { AUSDClient, executeManifest, parseUnits } from "@ausd/sdk";

// Mainnet Beta (gnoland-1 / nym-astro000/astrousd_beta); or use AUSDClient.forOnyx() for onyx-1
const client = AUSDClient.forMainnet();
const manifest = await client.withFreshPrice("GNOT/USD", (packedObs) =>
  client.buildOpenVaultUgnot({
    caller,
    collateralUgnot: parseUnits("100", 6),
    mintAusd: parseUnits("2.5", 6),
    annualRateBps: 450,
    packedObs,
  })
);
await executeManifest(window.adena!, manifest, { expectedChainId: "gnoland-1", expectedCaller: caller });
```

### Transaction builders (each returns one `TxManifest` = one Adena popup)

| Builder | Messages |
| :--- | :--- |
| `buildOpenVaultUgnot` | `cdp_engine.OpenVaultUgnot(mintAusd, rateBps, packedObs)` + `send: <coll>ugnot` |
| `buildOpenVaultGRC20` | `token.Approve(cdp_engine, coll)` -> `cdp_engine.OpenVaultGRC20(branchID, coll, mint, rate, packedObs)` |
| `buildAdjustVault` | [`ausd.Approve` if repay] [`token.Approve` if GRC-20 add] -> `cdp_engine.AdjustVault(id, add, withdraw, mint, repay, newRate, isUgnot, packedObs)` |
| `buildCloseVault` | `ausd.Approve(cdp_engine, netDebt+buffer)` -> `cdp_engine.CloseVault(id, packedObs)` |
| `buildSetRateDelegate` | `cdp_engine.SetRateDelegate(id, delegate, minRate, maxRate, enabled)` |
| `buildDepositSP` | `ausd.Approve(stability_pool, amt)` -> `stability_pool.Deposit(branchID, amt)` |
| `buildWithdrawSP` / `buildClaimSPGains` / `buildCompoundSPYield` | `stability_pool.Withdraw / ClaimGains / CompoundYield` |
| `buildRedeem` | `ausd.Approve(cdp_engine, amt)` -> `cdp_engine.Redeem(branchID, amt, maxFeeBps, maxIter, packedObs)` |
| `buildSwapInToAUSD` | `token.Approve(psm, amt)` -> `psm.SwapInToAUSD(assetID, amt, minOut, packedFeedObs)` |
| `buildSwapOutFromAUSD` | `ausd.Approve(psm, amt)` -> `psm.SwapOutFromAUSD(assetID, ausdIn, minAssetOut)` |

Spender addresses are derived locally with `derivePkgAddress(realmPath)` (verified against the Gno
`DerivePkgAddr` integration-test vector).

## qeval read contract (expected realm exports)

The SDK decodes the following `vm/qeval` expressions. JSON is returned as a Gno `string`; integers may be
JSON numbers or numeric strings (uint64 is decoded losslessly). On-chain realms (`gno/r/{astrousd_beta,ausd_v3}/*`) expose:

| Realm | Expression | JSON shape (snake_case) |
| :--- | :--- | :--- |
| `cdp_engine` | `ExportBranchesJSON()` | `{"branches":[Branch]}` |
| `cdp_engine` | `ExportBranchJSON("ugnot")` | `Branch` = `branch_id, kind, symbol, collateral_decimals, oracle_feed_id, por_reserve_id, mcr_bps, ccr_bps, scr_bps, min_rate_bps, max_rate_bps, total_collateral, total_debt_ausd, debt_cap_ausd, price_usd8, tcr_bps, vault_count, avg_rate_bps, redeem_base_rate_bps, recovery_mode, mint_paused, shutdown` |
| `cdp_engine` | `ExportVaultJSON(7)` | `id, branch_id, owner, collateral, principal_debt, total_debt_ausd, liq_gas_reserve_ausd, annual_rate_bps, last_interest_time, last_rate_change_time, icr_bps, delegate{delegate,min_rate_bps,max_rate_bps,enabled}` |
| `cdp_engine` | `ExportVaultsByOwnerJSON("g1...")` | `{"vaults":[Vault]}` |
| `cdp_engine` | `ExportRateCurveJSON("ugnot", 50)` | `{"branch_id":"ugnot","bands":[{"rate_bps","debt_ausd","vault_count"}]}` |
| `stability_pool` | `ExportPoolJSON("ugnot")` | `branch_id, total_deposits, p, epoch, scale, total_collateral_held, total_yield_reserve, min_deposit_ausd, interest_apr_bps, liquidation_apr_bps` |
| `stability_pool` | `GetDepositorPositionJSON("ugnot", "g1...")` | `branch_id, depositor, initial_ausd, compounded_ausd, collateral_gain, yield_gain_ausd, epoch, scale, updated_at` |
| `psm` | `ExportPSMJSON()` | `paused, total_minted_ausd, assets[{asset_id, token_decimals, oracle_feed_id, por_reserve_id, min_feed_usd8, fee_in_bps, fee_out_bps, hard_cap_ausd, max_supply_bps, paused_in, paused_out, minted_ausd, custody_balance}]` |
| `ausd` | `TotalSupply()`, `BalanceOf("g1...")`, `Allowance(o, s)`, `GlobalDebtCap()`, `MintPaused()` | `(N int64)` / `(N uint64)` / `(bool)` |
| `por_guard` | `IsBridgeHealthy("WETH_BRIDGE")` | `(bool)` + `(string reason)` — non-panicking `AssertBridgeHealthy` |
| `cdp_engine`, `stability_pool`, `psm` | `CheckInvariants()` | `(nil error)` when healthy |
| `astrooracle/por_v2` | `ExportPoRJSON()` | live AstroOracle format |
