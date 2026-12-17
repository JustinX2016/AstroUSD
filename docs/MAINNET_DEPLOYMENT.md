# aUSD Deployment on Gno.land Mainnet (`gnoland-1`)

This document records the live Gno.land Mainnet (`gnoland-1`) Beta deployment of the **aUSD** protocol (`Astro USD Beta` / `aUSDb`) under the `nym-astro000` namespace, including all 9 active Level 1–4 packages and realms, derived addresses, upstream AstroOracle integrations, and verification commands.

---

## 1. Network & Runtime Summary

| Parameter | Verified Value |
| :--- | :--- |
| **Chain ID** | `gnoland-1` |
| **Live Web dApp (Default: Mainnet)** | [https://stable.astroteam.site/](https://stable.astroteam.site/) |
| **Primary RPC Endpoint** | `https://rpc.gno.land:443` |
| **GnoWeb Explorer** | `https://gno.land` |
| **AstroOracle Pull API** | `https://www.astroteam.site/api/mainnet/pull` |
| **Namespace / Prefix** | `nym-astro000` / `astrousd_beta` |
| **Token Name / Symbol / Decimals** | `Astro USD Beta` / `aUSDb` / `6` |
| **GRC-20 Registry Key** | `gno.land/r/nym-astro000/astrousd_beta/ausd.aUSDb` |
| **Deployment Status** | `ACTIVE` (Deployed `2026-12-17T03:39:43Z` · Bootstrapped `2026-12-17T09:00:10Z`) |
| **Web Runtime Manifest** | [web/public/deployment-mainnet.json](../web/public/deployment-mainnet.json) |
| **Upstream `oracle_v2`** | [`gno.land/r/nym-astro000/astrooracle/oracle_v2`](https://gno.land/r/nym-astro000/astrooracle/oracle_v2) |
| **Upstream `por_v2`** | [`gno.land/r/nym-astro000/astrooracle/por_v2`](https://gno.land/r/nym-astro000/astrooracle/por_v2) |

> **Mainnet Scope Note:** Testnet mock tokens (`mock_weth`, `mock_ibcusdc`) are intentionally excluded from `gnoland-1`. Only real native `ugnot` CDP collateral is active during Mainnet Beta. Bridged collateral branches and Capped PSM pairs will be enabled in Phase 2 once canonical IBC/bridged tokens launch on Gno.land.

---

## 2. Deployed Packages & Realms (9 Active Modules, DAG Levels 1–4)

| Level | Module | On-Chain Path & GnoWeb URL | Height | Gas Used | Gas Fee | TX Hash | Status |
| :---: | :--- | :--- | :---: | :---: | :---: | :--- | :---: |
| **L1** | `fp` | [`gno.land/p/nym-astro000/astrousd_beta/fp`](https://gno.land/p/nym-astro000/astrousd_beta/fp) | `2339663` | `20,751,177` | `200000ugnot` | `ONmVdi/LCINEDbCT86l4wCs78tUZlgwUXVFB7a1q+bs=` | `ACTIVE` |
| **L1** | `types` | [`gno.land/p/nym-astro000/astrousd_beta/types`](https://gno.land/p/nym-astro000/astrousd_beta/types) | `2338476` | `30,481,653` | `200000ugnot` | `tnogwoSWAWzCA3lwVpAtM5Vi+bnyumA/fSLqXvNmIAE=` | `ACTIVE` |
| **L1** | `math` | [`gno.land/p/nym-astro000/astrousd_beta/math`](https://gno.land/p/nym-astro000/astrousd_beta/math) | `2338480` | `40,411,589` | `200000ugnot` | `vFjG95KBt6NiO9J+5inxoLmKY3aC7/5ZccIwhRzTcQ8=` | `ACTIVE` |
| **L2** | `ausd` | [`gno.land/r/nym-astro000/astrousd_beta/ausd`](https://gno.land/r/nym-astro000/astrousd_beta/ausd) | `2339667` | `23,302,338` | `200000ugnot` | `F/H01GFm8wtQPtf2y1XZafYuR/pu3dWYHEuStAskwp8=` | `ACTIVE` |
| **L2** | `oracle_adapter` | [`gno.land/r/nym-astro000/astrousd_beta/oracle_adapter`](https://gno.land/r/nym-astro000/astrousd_beta/oracle_adapter) | `2338488` | `32,285,317` | `200000ugnot` | `MJ4ZFygGP6cRBOgUr7HefAp+aahcJhGie7z10Cj02a4=` | `ACTIVE` |
| **L2** | `por_guard` | [`gno.land/r/nym-astro000/astrousd_beta/por_guard`](https://gno.land/r/nym-astro000/astrousd_beta/por_guard) | `2338491` | `16,782,129` | `200000ugnot` | `wUQuXwNki4oastLuRDlR9FRNlcr3vUG3PSYGqMfJwFs=` | `ACTIVE` |
| **L3** | `stability_pool` | [`gno.land/r/nym-astro000/astrousd_beta/stability_pool`](https://gno.land/r/nym-astro000/astrousd_beta/stability_pool) | `2338495` | `55,237,037` | `300000ugnot` | `kmY5M3HoNB8g8fbzK4d+sLt6wg+Yw+Kxaa1YLXhIsH4=` | `ACTIVE` |
| **L4** | `cdp_engine` | [`gno.land/r/nym-astro000/astrousd_beta/cdp_engine`](https://gno.land/r/nym-astro000/astrousd_beta/cdp_engine) | `2339671` | `127,819,705` | `500000ugnot` | `qrCpd5rOuANKsE2VbVaQlyw95e8no8LMsiDN/cQ+1cQ=` | `ACTIVE` |
| **L4** | `psm` | [`gno.land/r/nym-astro000/astrousd_beta/psm`](https://gno.land/r/nym-astro000/astrousd_beta/psm) | `2338502` | `42,482,747` | `300000ugnot` | `KvvjHxqmJCM5st/4YGDap6e6sGjkHv9ichrc9U3b1UI=` | `ACTIVE` |

---

## 3. Derived Realm Addresses & Active Beta Parameters

### Derived Realm Addresses (`DerivePkgCryptoAddr`)

| Realm | Address (`g1...`) |
| :--- | :--- |
| `ausd` | `g1lrrm0mpnc7q0s8vzmr0qere6j65c5u5nr00mcq` |
| `stability_pool` | `g1e8zwzyjd7p89csua72ksr62yhhh00laqh5nnsa` |
| `cdp_engine` | `g1z2c66w8sjnrvl9j8ufva3t0evkta8vpe0uk3h7` |
| `psm` | `g1qjxunqrp6g9u4nv48s5am2cgvj0e9l7v4cjmlk` |

### Active `ugnot` Mainnet Beta Risk Parameters

| Parameter | Live Mainnet Beta Value | Notes |
| :--- | :--- | :--- |
| **Collateral Branch** | `ugnot` (`NATIVE_UGNOT`, `GNOT/USD`) | Connected directly to `oracle_adapter` + `oracle_v2` |
| **MCR / CCR / SCR** | `150%` / `180%` / `115%` | Liquidation threshold / Recovery / Shutdown thresholds |
| **Minimum Debt (`MinDebtAusd`)** | `2 aUSDb` (`2_000_000`) | Beta entry threshold (steady-state target: `100 aUSD`) |
| **Liquidation Gas Reserve** | `0.5 aUSDb` (`500_000`) | Refunded automatically on `CloseVault` |
| **InterestSyncer Hook** | `HasInterestSyncer() == true` | Wired between `cdp_engine` and `stability_pool` for live interest APR |

---

## 4. Verification & Reproducible Bootstrap Commands

### Verify On-Chain State via `vm/qeval`

```powershell
# Verify CheckInvariants() == nil on all three core realms
gnokey query -remote="https://rpc.gno.land:443" -data="gno.land/r/nym-astro000/astrousd_beta/stability_pool.CheckInvariants()" vm/qeval
gnokey query -remote="https://rpc.gno.land:443" -data="gno.land/r/nym-astro000/astrousd_beta/cdp_engine.CheckInvariants()" vm/qeval
gnokey query -remote="https://rpc.gno.land:443" -data="gno.land/r/nym-astro000/astrousd_beta/psm.CheckInvariants()" vm/qeval

# Verify live Stability Pool interest sync hook & ugnot branch config
gnokey query -remote="https://rpc.gno.land:443" -data="gno.land/r/nym-astro000/astrousd_beta/cdp_engine.HasInterestSyncer()" vm/qeval
gnokey query -remote="https://rpc.gno.land:443" -data='gno.land/r/nym-astro000/astrousd_beta/cdp_engine.ExportBranchJSON("ugnot")' vm/qeval
```

### Stage or Bootstrap via `scripts/deploy-mainnet.ps1`

```powershell
# Dry-run staging & zero import-leak check
powershell -ExecutionPolicy Bypass -File .\scripts\deploy-mainnet.ps1 -StageOnly

# Idempotent bootstrap / verify existing deployment
powershell -ExecutionPolicy Bypass -File .\scripts\deploy-mainnet.ps1 `
  -Remote "https://rpc.gno.land:443" `
  -HomeDir "<your-gnokey-home>" `
  -KeyName "<your-key>" `
  -Bootstrap
```

For Onyx Testnet (`onyx-1`, `ausd_v3/*`, including `mock_weth` & `mock_ibcusdc` for bridged PoR and PSM demos), see [`ONYX_DEPLOYMENT.md`](./ONYX_DEPLOYMENT.md).
