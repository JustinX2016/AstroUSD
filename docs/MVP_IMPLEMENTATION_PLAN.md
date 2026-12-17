# MVP Implementation & Onyx Step 0 Plan — aUSD

> **Current Status (Live Verified):** All 4 MVP milestones, pre-deploy audit & differential fuzzing (`P0`/`P1`) hardening, **Onyx Testnet (`onyx-1` / `ausd_v3`)**, and **Gno.land Mainnet (`gnoland-1` / `nym-astro000/astrousd_beta`)** Beta deployments are **complete and live** at [https://stable.astroteam.site/](https://stable.astroteam.site/). See [`MAINNET_DEPLOYMENT.md`](./MAINNET_DEPLOYMENT.md) and [`ONYX_DEPLOYMENT.md`](./ONYX_DEPLOYMENT.md) for current on-chain records; this document preserves the 14-day implementation blueprint, cross-project reuse map, and Phase 2/3 roadmap.

This plan outlines the architecture, pre-flight requirements, component reuse across `AstroOracle`, `AstroPerpetual`, and `AstroLock`, and phased execution roadmap for **aUSD** on Gno.land (`onyx-1` & `gnoland-1`).

---

## 1. Pre-Flight Step 0 (Required on `onyx-1` Before Deploying `r/ausd/*`)

Network configuration inspection in `AstroOracle/web/public/network-config.json` established:
- On **Mainnet (`gnoland-1`)**, `por_v2` was already live at `gno.land/r/nym-astro000/astrooracle/por_v2`.
- On **Onyx Testnet (`onyx-1`)**, `oracle_v2` ran 24/7 (`gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/oracle_v2` with 4 signers / 3 quorum and 5 feeds: `ATOM/USD`, `BTC/USD`, `ETH/USD`, `GNOT/USD`, `USDC/USD`), while `por_v2` (`AstroOracle/gno/r/astrooracle/por_v2/por.gno`) needed to be deployed first.

### Onyx Step 0 Checklist:
1. **Deploy & activate `por_v2` on `onyx-1`:**
   - Rewrite namespace `gno.land/r/astrooracle/por_v2` -> `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/por_v2` (referencing `types_v2` & `oracle_v2` in the same namespace).
   - Broadcast via `scripts/deploy-por-v2-onyx.ps1` and verify activation via `vm/qfile`.
2. **Configure 2 Bridge Reserve Feeds (`ConfigureReserveFeed`):**
   - `WETH_BRIDGE`: `assetSymbol="wETH"`, `custodian="Union-ZK-IBC-Demo"`, `assetType="BRIDGED"`, `decimals=6`, `minBackingBps=10000` (`100%`), `maxAgeSec=300`, `mintCapScaled=0`.
   - `IBCUSDC_BRIDGE`: `assetSymbol="ibcUSDC"`, `custodian="Union-ZK-IBC-Demo"`, `assetType="BRIDGED"`, `decimals=6`, `minBackingBps=10000` (`100%`), `maxAgeSec=300`, `mintCapScaled=0`.
3. **Push Initial PoR Attestations (`UpdateReservePacked`):**
   - Sign `ASTRO_POR_V1` payloads with >= 3/4 `oracle_v2` signers (e.g., `reserves=1000000000000`, `liabilities=1000000000000` -> `BackingRatioBps = 10000`) and verify `AssertMintAllowed("WETH_BRIDGE", 0) == (true, "ok")`.
4. **Confirm Live Price Feeds on `oracle_v2`:**
   - Verify continuous updates for `GNOT/USD`, `ETH/USD`, `USDC/USD`, `ATOM/USD` via Pull API and `oracle_v2`.

---

## 2. Code Reuse Map Across the Astro Ecosystem (~65–70% Reused Infrastructure)

| New `aUSD` Component | Direct Reuse Source | New Implementation / Hardening |
| :--- | :--- | :--- |
| `gno/p/ausd/fp` | `AstroPerpetual/gno/p/astroperp/fp/fp.gno` | Added `NormalizeToScale` for multi-decimal collateral (`6`, `8`, `18`...) |
| `gno/r/ausd/ausd` & `mock_bridged` | `AstroLock` `astro_token.gno` (`grc20reg` Gno 0.9 pattern) | Added `Minter` ACL (`cdp_engine`, `psm`) + `GlobalDebtCap` + 2-step Admin |
| `gno/r/ausd/oracle_adapter` | `AstroPerpetual/gno/r/astroperp/oracle_adapter/adapter.gno` | Added hard `pd.Decimals == 8` enforcement (closes `GNO-L6`) + Oracle Safe Mode |
| `gno/r/ausd/por_guard` | `AstroOracle/gno/r/astrooracle/por_v2/por.gno` | Wrapper calling `AssertMintAllowed(id, 0)` + `CheckPSMCollateralPrice` (`>= $0.985`) |
| `gno/p/ausd/math` & `stability_pool` | `fp` + `GNO-H4` rules from `AstroPerpetual/docs/SECURITY_AUDIT_2026-12-11.md` | Pure-integer O(1) `P/S/B/Epoch/Scale` accounting + `sweepEmptyPool` + no-refund `loss` |
| `gno/r/ausd/cdp_engine` & `psm` | `OriginSend` + `cross(cur)` from `AstroLock`; `ExportSolvencyStatelessJSON` from `AstroPerpetual` | Vault lifecycle, AVL rate queue, `LiquidateBatch`, `Redeem`, `TriggerBranchShutdown`, 4-Gate PSM |
| `offchain/` (`keeper`, `indexer`, `solvency`, `mathfuzz`) | `AstroPerpetual/offchain` | Adapted event/RPC stack to `cdp_engine`/`stability_pool`/`psm` + Auto-Rate Delegate loop + 13 fuzz targets |
| `sdk/ts/` & `web/` | `@astrooracle/sdk` + White/Royal-Blue dApp design | Built 0-dep `@ausd/sdk` (Adena 1-popup) + 6-page Web dApp (4 locales + illustrated User Guide) |
| `scripts/deploy-onyx.ps1` & `deploy-mainnet.ps1` | `AstroPerpetual/scripts/deploy-onyx.ps1` | Added `p/ausd/*` & `r/ausd/*` DAG sequencing, `vm/qfile` polling & idempotent bootstrap |

---

## 3. 14-Day Execution Roadmap (4 MVP Milestones — All Completed)

### Milestone 1 (Days 1–4): Pure Math, Types & Go Parity Fuzzing
- **Tasks:**
  1. Set up `gno/gnowork.toml`, syncing `p/nt/{avl,grc20,ownable,seqid,ufmt}/v0` and `p/astrooracle/*`.
  2. Implement `gno/p/ausd/fp`, `gno/p/ausd/types`, and `gno/p/ausd/math` (ICR/TCR, interest accrual, 7-day rate-change fee, Stability Pool `P/S/B/Epoch/Scale`, Debt Redistribution `L_Coll/L_Debt`, pure-integer exponential BaseRate decay).
  3. Build `offchain/pkg/mathfuzz` with bit-exact Go parity and fuzz targets.
- **Acceptance Criteria:** `gno test -v ./p/ausd/...` and `go test ./pkg/mathfuzz -fuzz=.` pass with 0 precision violations.

### Milestone 2 (Days 5–8): On-Chain Realms & Multi-Actor Security Filetests
- **Tasks:**
  1. Implement `r/ausd/ausd`, `r/ausd/oracle_adapter`, `r/ausd/por_guard`, `r/ausd/mock_bridged`.
  2. Implement `r/ausd/stability_pool`, `r/ausd/cdp_engine`, `r/ausd/psm` with GnoWeb `Render(path)` and `CheckInvariants()`.
  3. Build 4 multi-actor `_filetest.gno` stress suites:
     - `ugnot_cdp_filetest.gno`: Open -> Adjust -> Interest Accrual -> SP Liquidation -> Close (verifying clean AVL removal).
     - `redemption_queue_filetest.gno`: 5 vaults across distinct rates -> ascending `Redeem` -> `RedeemBaseRateBps` bump/decay -> 7-day cooldown anti-spam fee.
     - `por_bridge_guard_filetest.gno`: Drop `por_v2` `WETH_BRIDGE` to `92%` -> `"weth"` `OpenVaultGRC20`/`AdjustVault` panics immediately while `"ugnot"` stays `100%` operational.
     - `psm_depeg_guard_filetest.gno`: Set `USDC/USD = $0.95` -> `SwapInToAUSD` blocked by `ErrStablecoinDepegged` while `SwapOutFromAUSD` remains open; verify `HardCap` and `<= 25%` supply cap.
- **Acceptance Criteria:** `11/11` Gno packages (`57` tests/filetests) pass with `CheckInvariants() == nil`.

### Milestone 3 (Days 9–11): Off-Chain Go Services, `@ausd/sdk` & React/Adena Frontend
- **Tasks:**
  1. Build `ausd-keeper`, `ausd-indexer`, and `ausd-solvency` (`CGO_ENABLED=0`, 0 external deps).
  2. Build `@ausd/sdk` (0 runtime deps, 1-popup Adena multi-message builders).
  3. Build White & Royal Blue React 19 + Vite dApp (`Overview`, `Vaults` with **Redemption Risk Bar**, `Stability Pool`, `Redeem & PSM`, `PoR & Solvency Monitor`, `Platform Docs`).
- **Acceptance Criteria:** Zero Go/TypeScript build errors; `36/36` SDK tests and `88` Go tests pass.

### Milestone 4 (Days 12–14): Testnet & Mainnet Deployment + Live Verification
- **Tasks:**
  1. Execute Pre-Flight Step 0 (`por_v2`) and deploy `ausd_v3` on `onyx-1`, plus Mainnet Beta (`astrousd_beta`) on `gnoland-1`.
  2. Run live `ausd-keeper`, `ausd-indexer`, `ausd-solvency`, and host the Web dApp at [https://stable.astroteam.site/](https://stable.astroteam.site/).
  3. Complete [`PLATFORM_WHITEPAPER.md`](./PLATFORM_WHITEPAPER.md), [`SECURITY_AUDIT_CHECKLIST.md`](./SECURITY_AUDIT_CHECKLIST.md), and [`DORAHACKS_SUBMISSION.md`](./DORAHACKS_SUBMISSION.md).

---

## 4. End-to-End Protocol Walkthrough (2-Minute Live Demo Flow)

1. **0:00–0:35 | Open a `ugnot` Vault with 1-Popup Adena + `AstroOracle`:**
   - Deposit `GNOT`, position your borrow rate using the **Redemption Risk Bar** to inspect how much branch debt sits ahead of your vault in the `avl.Tree` queue, optionally enable **Auto-Rate Delegate**, and sign **one atomic Adena transaction** (`VerifyAndUpdateIfNewer` + `OpenVaultUgnot`) to mint `aUSD` / `aUSDb`.
2. **0:35–1:05 | Stability Pool Real Yield & Liquidations:**
   - Deposit minted stablecoins into the isolated `ugnot` **Stability Pool** to earn `75%` of real borrow interest in O(1) plus `+5%` collateral liquidation discounts whenever `ausd-keeper` executes `LiquidateBatch`.
3. **1:05–1:40 | Bridged PoR Isolation & Capped PSM Protection:**
   - Demonstrated on Onyx (`ausd_v3` + `mock_weth`/`mock_ibcusdc`) and verified in automated filetests: when `WETH_BRIDGE` drops to `92%`, `por_v2` trips `AutoPaused` and blocks `"weth"` borrowing while `"ugnot"` continues uninterrupted; when `` `USDC < $0.985` ``, `PSM SwapInToAUSD` locks while `SwapOutFromAUSD` remains open.
4. **1:40–2:00 | Astro Ecosystem Flywheel & Transparency:**
   - Inspect live GnoWeb `Render()` tables, `CheckInvariants() == nil` solvency status on-chain, and click **"Use aUSD on AstroPerp"** — demonstrating `AstroOracle -> aUSD -> AstroPerpetual & AstroLock`.

---

## 5. Post-Hackathon Roadmap (Phase 2 & Phase 3)

- **Phase 2 (Months 1–2 — Expansion & Gas Optimization):**
  - Activate **Branch 4: Self-Repaying GnoSwap CLMM LP NFT Collateral**, connecting `CollateralPositionAdapter` / `HarvestAndRepay` using Fair-Price valuation from `AstroOracle` (immune to `Slot0` flash-loan manipulation).
  - Upgrade `oracle_adapter` to `oracle_v3` Merkle batch proofs (`34.4x` lower gas on multi-branch batch liquidations).
  - Expand `RateDelegate` into an open marketplace of automated rate-optimization strategies.
- **Phase 3 (Months 3–6 — Full `gnoland-1` Mainnet Production & Interchain):**
  - Complete independent third-party audit across `p/ausd/*` and `r/ausd/*` and raise Mainnet Beta limits (`2 aUSDb` -> steady-state `100 aUSD`).
  - Connect canonical bridged assets via **Union ZK-IBC (`onbloc/gno-ibc`)** (`wETH`, `wATOM`, `ibcUSDC`) guarded by `por_v2`.
  - Transition admin authority via 2-step `ProposeAdmin -> AcceptAdmin` to `GovDAO` / Multisig, and integrate `aUSD` as native margin collateral across `AstroPerp v3`.
