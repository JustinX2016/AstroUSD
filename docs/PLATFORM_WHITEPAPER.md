# aUSD Platform Whitepaper & Design Guide — Native Decentralized Stablecoin on Gno.land

![aUSD — Native Decentralized Stablecoin Guarded by Proof-of-Reserve](./assets/ausd-hero.jpg)

> **Version:** v1.0-Verified-Production-Beta  
> **Live Networks:** Gno.land Mainnet (`gnoland-1` · `nym-astro000/astrousd_beta/*` as `aUSDb`) & Onyx Testnet (`onyx-1` · `ausd_v3/*` as `aUSD`)  
> **Live Web dApp:** [https://stable.astroteam.site/](https://stable.astroteam.site/)  
> **Core Architecture:** Native `ugnot` CDP + Isolated Bridged Branches + 4-Gate Capped PSM + `por_v2` Bridge Circuit Breaker  
> **Verification Baseline:** `11/11` Gno packages/realms (`53` unit tests + `4` multi-actor stress filetests, `57` total) · `7/7` Go off-chain packages (`88` tests, `13/13` fuzz targets, `0` external deps, `CGO_ENABLED=0`) · `36/36` `@ausd/sdk` tests (`0` runtime deps) · White & Royal Blue Web dApp (`tsc` + `vite build` 0 errors)

---

## Table of Contents

1. [Vision & Gno.land Ecosystem Context (`gnoland-1` & `onyx-1`)](#1-vision--gnoland-ecosystem-context-gnoland-1--onyx-1)
2. [5 Core Stablecoin & DeFi Failure Modes Solved by aUSD](#2-5-core-stablecoin--defi-failure-modes-solved-by-ausd)
3. [5-Layer Architecture & DAG Dependency Graph](#3-5-layer-architecture--dag-dependency-graph)
4. [Core Mechanics & Deterministic Integer Math](#4-core-mechanics--deterministic-integer-math)
5. [Security Architecture, `por_v2` Circuit Breaker & Fuzzing/Audit Log](#5-security-architecture-por_v2-circuit-breaker--fuzzingaudit-log)
6. [Full-Stack Off-Chain Go (`0-dep`), `@ausd/sdk` & White-Blue Web dApp](#6-full-stack-off-chain-go-0-dep-ausdsdk--white-blue-web-dapp)
7. [Competitive Comparison & Mainnet Roadmap (`gnoland-1`)](#7-competitive-comparison--mainnet-roadmap-gnoland-1)

---

## 1. Vision & Gno.land Ecosystem Context (`gnoland-1` & `onyx-1`)

Every mature Layer-1 ecosystem requires a **native, decentralized USD unit of account** before perpetual derivatives, concentrated-liquidity DEXs, DAO treasuries, and lending markets can scale safely. Without a transparent, on-chain overcollateralized stablecoin:

- **Perpetual DEXs (`AstroPerpetual`)** remain reliant on simulated testnet margin tokens (`aUSDC`) or opaque centralized custodial wrappers.
- **DEXs (`GnoSwap`)** lack deep, censorship-resistant USD quote pairs (`GNOT/aUSD`, `wETH/aUSD`) to anchor liquidity and minimize slippage.
- **DAOs & Contributors on Gno.land (`Memba` / `GovDAO` / `AstroLock`)** lack a `` `$1.00` ``-pegged asset for streaming salaries, token vesting, and treasury management without introducing centralized freeze risk.

**aUSD (`Astro USD`, 6-decimal GRC-20 registered via `gno.land/r/nt/grc20reg/v0`)** completes the **Astro DeFi Flywheel** on Gno.land (`Astro USD Beta / aUSDb` on Mainnet `gnoland-1`, `aUSD` on Onyx `onyx-1`):

```mermaid
flowchart LR
    Oracle["AstroOracle v2\n(oracle_v2 + por_v2)"] -->|"8-dec Ed25519 Prices\n& PoR Attestations"| AUSD["aUSD Protocol\n(cdp_engine + stability_pool + psm)"]
    AUSD -->|"Margin & ALP Vault\n(replaces mock aUSDC)"| Perp["AstroPerpetual\n(Perp DEX)"]
    AUSD -->|"GNOT/aUSD Pools\n& Phase 2 CLMM LP NFT"| Swap["GnoSwap\n(CLMM DEX)"]
    AUSD -->|"Vesting & Payroll\nvia PositionAdapter"| Lock["AstroLock\n& Memba DAO"]
    Perp -->|"Borrow Demand\n& Ecosystem Revenue"| AUSD
    Swap -->|"Arbitrage Depth\nAnchors 1.00 USD Peg"| AUSD
```

Rather than cloning legacy CDP designs vulnerable to L1 liquidity shocks or bridge exploits, **aUSD** synthesizes the hardest-won DeFi engineering lessons from 2022–2025: **strict collateral branch isolation**, **user-set interest markets with non-custodial delegation**, **precision-safe O(1) Stability Pool math**, **a `<= 25%` Capped PSM with a `` `$0.985` `` depeg guard**, and **autonomous `por_v2` Proof-of-Reserve circuit breakers**.

---

## 2. 5 Core Stablecoin & DeFi Failure Modes Solved by aUSD

| # | Historical DeFi Failure Mode | Root Cause | `aUSD` Architectural Solution | Verification & Code Evidence |
| :---: | :--- | :--- | :--- | :--- |
| **1** | **Single-L1 Reflexive Death Spirals** | Stablecoins backed exclusively by a thinly traded L1 token (`GNOT`) risk cascading liquidations during a `-50%` drawdown. | **Isolated Multi-Asset Collateral Branches:** `ugnot` launches with conservative safety buffers (`MCR = 150%`, `CCR = 180%`, `SCR = 115%`), completely isolated from `wETH` (`MCR = 125%`) and `ibcUSDC` PSM. | Per-branch `BranchConfig` & `BranchSPState` keyed by `branchID`; `ugnot_cdp_filetest.gno` stress-tests a `-50%` `GNOT` drop (`` `$2.00 -> $1.00` ``). |
| **2** | **Bridge Hack Contagion (Multichain / Fantom 2023)** | When a wrapped asset loses backing on its origin chain, attackers deposit devalued bridged tokens into a shared pool to mint stablecoins and drain healthy collateral. | **`por_v2` Circuit Breaker + Absolute Branch Isolation:** Every debt-expanding or collateral-withdrawing call on `BRIDGED_GRC20` invokes `por_guard.AssertBridgeHealthy(reserveID)` -> `por_v2.AssertMintAllowed(reserveID, 0)`. If bridge backing drops `< 100%`, `AutoPaused` immediately freezes the compromised branch while `TriggerBranchShutdown` unwinds it safely. | `r/ausd/por_guard/guard.gno`, `cdp_engine/operations.gno`, `por_bridge_guard_filetest.gno` (`WETH_BRIDGE = 92%` blocks `"weth"` immediately while `"ugnot"` continues `100%`). |
| **3** | **Centralized Stablecoin Depeg Spillover (USDC / SVB 2023)** | Uncapped PSM modules without oracle floor checks let arbitrageurs swap depegged `` `$0.90` `` `USDC` for `` `1.00` `` decentralized stablecoin, socializing custodial risk. | **4-Gate Capped PSM + Asymmetric Exit:** `SwapInToAUSD` enforces 4 simultaneous gates: `!paused`, `por_v2 >= 100%`, `` `USDC/USD >= $0.985` `` (`ErrStablecoinDepegged`), and dual cap `min(HardCapAusd, TotalSupply * 25%)`. Meanwhile, `SwapOutFromAUSD` remains **open** for user exits. | `r/ausd/psm/psm.gno`, `psm_depeg_guard_filetest.gno` (`` `USDC = $0.95` `` blocks `SwapIn`, `SwapOut` succeeds, `CheckInvariants() == nil`). |
| **4** | **Manual Rate Fatigue & Stability Pool Precision Collapse (Liquity V2 — Feb 2025)** | (a) Passive borrowers forget to adjust rates and face surprise redemptions; (b) deep liquidations cause `P` to underflow to `0`, or flawed `LastDebtError` refunds inflate claims beyond pool reserves. | **(a) Non-Custodial `Auto-Rate Delegate`:** Delegates bounded by `[minRateBps, maxRateBps]` can only invoke `UpdateDelegatedRate` outside the 7-day cooldown (never touching collateral or debt); **(b) 192-bit `P/S/B/Epoch/Scale` without debt-error refund:** Enforces `1e9 <= P <= 1e18`, `Scale++` up to `+2`/offset, `loss = ceil(debt * 1e18 / TD)` with zero refund. | `p/ausd/math/stability_pool.gno`, `r/ausd/stability_pool`, `offchain/pkg/mathfuzz` (`4.45M+` fuzz execs, `0` violations), `TestSPDeepOffsetNoRefundRegression`. |
| **5** | **Storage Deposit Bloat & Import Cycles on GnoVM** | GnoVM charges storage deposits for orphaned state nodes and requires strictly acyclic package imports (`addpkg` -> `inert` -> enable). | **5-Layer Strict DAG + Clean Node Pruning:** `CloseVault`, `LiquidateBatch`, and full `Redeem` delete nodes from all 3 AVL trees (`vaults`, `ownerVaults`, `SortedVaultIndex`); `LiqGasReserveAusd` funds keeper gas; `stability_pool` never imports `cdp_engine`. | `gno list ./...` (`32` pkgs, 0 cycles), `deploy-mainnet.ps1`/`deploy-onyx.ps1 -StageOnly` (`0` import leaks), `CheckInvariants()` audits all 3 AVL indexes. |

---

## 3. 5-Layer Architecture & DAG Dependency Graph

![5-Layer Architecture of the aUSD Protocol on Gno.land](./assets/ausd-architecture.jpg)

On GnoVM, each package and realm is submitted sequentially (`gnokey maketx addpkg`) and activated cleanly. Therefore, the entire **aUSD** on-chain codebase enforces a strict 5-level **Directed Acyclic Graph (DAG)**:

```mermaid
flowchart TB
    subgraph L0["Level 0 — External & Standard Gno Realms"]
        NT["p/nt/{avl,grc20,ownable,seqid,ufmt}/v0\nr/nt/grc20reg/v0"]
        AO_P["p/astrooracle/{types_v2,ringbuf_v2,verifier_v2,gnoswap_twap}"]
        AO_R["r/astrooracle/oracle_v2\nr/astrooracle/por_v2"]
        AO_P --> AO_R
    end

    subgraph L1["Level 1 — Pure Stateless Math & Types (gno/p/ausd/)"]
        FP["p/ausd/fp\n(128/192-bit Checked Fixed-Point)"]
        TYPES["p/ausd/types\n(Canonical Structs, Bounds, Errors)"]
        MATH["p/ausd/math\n(ICR/TCR, Interest, SP P/S/B, Redist, Decay)"]
        AO_P --> FP
        FP --> TYPES
        FP --> MATH
        TYPES --> MATH
    end

    subgraph L2["Level 2 — Core Token, Oracle & PoR Guards (gno/r/ausd/)"]
        AUSD["r/ausd/ausd\n(GRC-20 6-dec, Minter ACL, GlobalDebtCap)"]
        OA["r/ausd/oracle_adapter\n(Dec==8, RoundID==0 Guard, TWAP, Safe Mode)"]
        PG["r/ausd/por_guard\n(AssertMintAllowed(id,0) + USDC Depeg Guard)"]
        MB["r/ausd/mock_bridged/{mock_weth,mock_ibcusdc}\n(Onyx / Dev Testnet Only)"]
        NT --> AUSD
        NT --> MB
        TYPES --> AUSD
        AO_R --> OA
        TYPES --> OA
        AO_R --> PG
        OA --> PG
    end

    subgraph L3["Level 3 — Isolated Accounting Pool"]
        SP["r/ausd/stability_pool\n(Per-Branch O(1) P/S/B/Epoch/Scale + sweepEmptyPool)"]
        AUSD --> SP
        MATH --> SP
        NT --> SP
    end

    subgraph L4["Level 4 — Orchestration Realms"]
        CDP["r/ausd/cdp_engine\n(Vaults, AVL Rate Queue, LiquidateBatch, Redeem, Shutdown)"]
        PSM["r/ausd/psm\n(4-Gate Capped PSM + Asymmetric SwapOut)"]
        AUSD --> CDP
        OA --> CDP
        PG --> CDP
        SP --> CDP
        MATH --> CDP
        AUSD --> PSM
        OA --> PSM
        PG --> PSM
    end
```

### 3.1. Complete Inventory of All 11 Gno Packages & Realms

| Level | Base Module Path (`gno/`) | Primary Responsibility | Test Status |
| :---: | :--- | :--- | :---: |
| **L1** | `gno.land/p/ausd/fp` | `AddU64`, `SubU64`, `MulU64`, `MulDiv64Floor/Ceil`, 192-bit `MulDivU128x64Floor/Ceil`, `NormalizeToScale`, `Usd8ToAusd6Floor/Ceil`, `ParseU128`/`U128String` | `9/9` PASS |
| **L1** | `gno.land/p/ausd/types` | `BranchConfig`, `BranchState`, `Vault`, `RateDelegateConfig`, `SPDeposit`, `PSMConfig`, `SPPositionView`, bounded governance checks (`MCR >= 110%`, `Cooldown <= 14d`, `PSM MaxSupplyBps <= 50%`), sentinel errors | `7/7` PASS |
| **L1** | `gno.land/p/ausd/math` | `CollValueUsd8`, `ICRBps`/`TCRBps`, `MaxDebtForCollateral`, `MinCollateralForDebt`, `AccruedInterest`, `RateChangeFee`, `SplitFee` (`75/15/10`), `SPOffset`/`SPDistributeYield`/`SPCompoundedDeposit`/`SPGain`, `Redistribute`/`PendingRedist`, `ExpNegE18`/`DecayBaseRate`/`UpdateBaseRateOnRedeem` | `24/24` PASS |
| **L2** | `gno.land/r/ausd/ausd` | 6-dec GRC-20 stablecoin (`Astro USD Beta` / `aUSDb` on Mainnet, `Astro USD` / `aUSD` on Onyx), `grc20reg.Register`, `Minter` ACL (`cdp_engine`, `psm`), `GlobalDebtCap`, `Burn`/`BurnFrom`, `SetMintPaused`, 2-step Admin, `ExportTokenJSON`, `Render` | `1/1` PASS |
| **L2** | `gno.land/r/ausd/oracle_adapter` | Hardened `oracle_v2` wrapper: `VerifyLatestOrNewer`, `VerifyStateless`, `Decimals == 8` (`GNO-L6`), `RoundID == 0` deviation guard (`GNO-C4`), ring TWAP (`GNO-M8b`), `BindExternalTWAP`, Oracle Safe Mode (`SafeModeStatus`, `AssertDebtExpansionAllowed`, `LastGoodPrice`) | `5/5` PASS |
| **L2** | `gno.land/r/ausd/por_guard` | `IsBridgeHealthy` / `BridgeStatus` / `AssertBridgeHealthy` calling `por_v2.AssertMintAllowed(reserveID, 0)`; `CheckPSMCollateralPrice` rejecting `` `USDC < $0.985` `` (`ErrStablecoinDepegged` + `PSMDepegGuardTripped`) | `2/2` PASS |
| **L2** | `gno.land/r/ausd/mock_bridged/mock_weth` | Mock `wETH` (8 decimals on `grc20reg`) with cooldown faucet for Onyx Testnet / Local Devnet only *(excluded on Mainnet)* | `1/1` PASS |
| **L2** | `gno.land/r/ausd/mock_bridged/mock_ibcusdc` | Mock `ibcUSDC` (6 decimals on `grc20reg`) with cooldown faucet for Onyx Testnet / Local Devnet only *(excluded on Mainnet)* | `1/1` PASS |
| **L3** | `gno.land/r/ausd/stability_pool` | Isolated per-branch pools (`ugnot`, `weth`...), `MinDepositAusd = 10 aUSD`, `Deposit`/`Withdraw`/`ClaimGains`/`CompoundYield`, engine-only `OffsetDebt`/`DistributeInterest`, `sweepEmptyPool` (`GNO-H4`), `CheckInvariants` | `1/1` PASS |
| **L4** | `gno.land/r/ausd/cdp_engine` | `RegisterBranch`/`RegisterBranchParams`, `OpenVaultUgnot`/`OpenVaultGRC20`, `AdjustVault`, `CloseVault`, `SetRateDelegate`/`UpdateDelegatedRate`, `LiquidateBatch` (CSV + `[]uint64`), `Redeem`, `TriggerBranchShutdown`/`RedeemFromShutdownBranch`, Phase 2 `CollateralPositionAdapter` & `HarvestAndRepay`, JSON exports, `CheckInvariants` | `1` unit + `3` stress filetests PASS |
| **L4** | `gno.land/r/ausd/psm` | `ConfigureAsset`/`ConfigureAssetParams`, 4-gate `SwapInToAUSD`, asymmetric `SwapOutFromAUSD`, `SweepFees` (accrued `aUSD` fees only, zero custody access), `ExportPSMJSON`, `CheckInvariants` | `1` unit + `1` stress filetest PASS |

### 3.2. Network Deployments & 4-Layer ABI Parity

| Network | Chain ID | Namespace & Prefix | `oracle_v2` | `por_v2` | Deployment Record |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Mainnet** | `gnoland-1` | `nym-astro000` / `astrousd_beta` *(Active, `9/9` modules)* | `gno.land/r/nym-astro000/astrooracle/oracle_v2` | `gno.land/r/nym-astro000/astrooracle/por_v2` | [`MAINNET_DEPLOYMENT.md`](./MAINNET_DEPLOYMENT.md) |
| **Onyx Testnet** | `onyx-1` | `g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x` / `ausd_v3` *(Active, `11/11` modules)* | `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/oracle_v2` | `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/por_v2` | [`ONYX_DEPLOYMENT.md`](./ONYX_DEPLOYMENT.md) |
| **Local Devnet** | `dev` | *(root)* | `gno.land/r/astrooracle/oracle_v2` | `gno.land/r/astrooracle/por_v2` | `scripts/run-local.ps1` |

All 4 layers — **Gno Realms (`gno/r/ausd/*`)**, **Go Services (`offchain/cmd/*`)**, **TypeScript SDK (`sdk/ts`)**, and **Deploy Scripts (`scripts/`)** — maintain strict 1:1 ABI and JSON schema parity:
- Lowercase canonical `branchID`: `"ugnot"`, `"weth"`; PSM asset ID: `"ibcUSDC"`.
- Scalar CLI wrappers for `gnokey maketx call`: `cdp_engine.RegisterBranchParams` (`21` args), `psm.ConfigureAssetParams` (`10` args), `cdp_engine.LiquidateBatch(branchID, vaultIDsCSV, packedObs)`.
- Query JSON exports: `ExportBranchesJSON()`, `ExportBranchJSON(id)`, `ExportVaultJSON(vid)`, `ExportVaultsJSON(branchID, offset, limit)`, `ExportVaultsByOwnerJSON(owner)`, `ExportRateCurveJSON(branchID, bandBps)`, `ExportSolvencyStatelessJSON(packedFeeds)`, `ExportPoolJSON(branchID)`, `GetDepositorPositionJSON(branchID, user)`, `ExportPSMJSON()`, `ExportTokenJSON()`, `BridgeStatus(reserveID)`.

---

## 4. Core Mechanics & Deterministic Integer Math

![Two-Way Peg Mechanism and Real Yield Flywheel of aUSD](./assets/ausd-peg-flywheel.jpg)

Every calculation in `p/ausd/fp` and `p/ausd/math` uses **100% deterministic integer arithmetic (`uint64`, `types_v2.U128`, 192-bit intermediates via `math/bits`) — strictly ZERO `float32`/`float64` or `math.Pow`**. The golden rounding rule always favors protocol solvency: values credited to users round **Floor**; user debt, fees, and collateral checks round **Ceil**.

### 4.1. Collateral Valuation & Collateral Ratios (`ICR` / `TCR`)

For collateral `coll` (with arbitrary `collDec`: `6`, `8`, `18`...), `oracle_v2` price `priceUsd8` (`1e8`, enforced `Decimals == 8`), and total effective debt `totalDebtAusd` (`1e6`, including principal + redistributed debt + accrued interest + `LiqGasReserveAusd`):

```text
CollValueUsd8   = floor(coll * priceUsd8 / 10^collDec)
AccruedInterest = ceil(PrincipalDebt * AnnualRateBps * dt / (10_000 * 31_536_000))
ICR_bps         = floor(CollValueUsd8 * 100 / TotalDebtAusd)    // since BpsScale / UsdToAusdFactor = 10_000 / 100 = 100
```

| Risk Parameter | `"ugnot"` Branch (Native) | `"weth"` Branch (Bridged + PoR) | `"watom"` Branch (Phase 2) | Phase 2 CLMM LP NFT (`LP_NFT_FUTURE`) |
| :--- | :---: | :---: | :---: | :---: |
| **MCR / CCR / SCR** | `150% / 180% / 115%` | `125% / 150% / 110%` | `140% / 165% / 112%` | `135% / 160% / 115%` |
| **MinDebt / LiqGasReserve** | `100 / 10 aUSD` *(Mainnet Beta: `2 / 0.5 aUSDb`)* | `100 / 10 aUSD` | `100 / 10 aUSD` | `250 / 15 aUSD` |
| **Liquidation Bonus (SP / Keeper)** | `5.0% / 0.5%` | `4.5% / 0.5%` | `5.0% / 0.5%` | `6.0% / 1.0%` |
| **Rate Bounds & Cooldown** | `0.50%–50.00%` / `7 days` | `0.50%–50.00%` / `7 days` | `0.50%–50.00%` / `7 days` | `0.50%–50.00%` *(self-repaid via `HarvestAndRepay`)* |
| **PoR Guard (`por_v2`)** | None required (L1 Native) | `WETH_BRIDGE >= 100%` | `WATOM_BRIDGE >= 100%` | Underlying pair reserves |

**Phase 2 Extension (Self-Repaying GnoSwap CLMM LP NFT):** `cdp_engine` already exposes `CollateralPositionAdapter` (`ValueUsd8`, `HarvestFeesAusd`), `RegisterPositionAdapter`, and `HarvestAndRepay(cur, vaultID)` to accept GnoSwap CLMM LP NFTs priced with `AstroOracle` Fair-Price (immune to `Slot0` flash-loan attacks) so swap fees automatically pay down vault debt.

### 4.2. User-Set Interest Rates, AVL Redemption Queue & 7-Day Cooldown

- **Redemption Queue `O(log N + k)`:** Every open vault in a branch is indexed in `SortedVaultIndex` (`avl.Tree`) using fixed-width keys `"%06d:%020d"` (`AnnualRateBps:VaultID`). `Redeem` iterates strictly from lowest interest rate upward (bounded by `maxIterations`, default `50` vaults/tx), retiring debt and transferring corresponding collateral at live `oracle_v2` prices.
- **Anti-Spam 7-Day Upfront Cooldown Fee:** Changing interest rates before `604,800s` (7 days) elapses charges an upfront fee equal to 7 days of interest at the new rate (`ceil(debt * newRateBps * 604800 / (10000 * 31536000))`) and enforces full `MCR`, `CCR`, `DebtCap`, `por_guard`, and `Oracle Safe Mode` checks.
- **Non-Custodial `Auto-Rate Delegate`:** Vault owners can authorize `ausd-keeper` (or another address) within `[minRateBps, maxRateBps]` via `SetRateDelegate`. Delegates can **only** invoke `UpdateDelegatedRate` outside the 7-day cooldown and are hard-blocked from `AdjustVault`/`CloseVault` — never touching collateral or debt.
- **Pure-Integer Exponential Decay for `RedeemBaseRateBps` (12h Half-Life):**
  - With `k = dt / halfLife` (`halfLife = 43200s`) and remainder `r = dt % halfLife`:
    `y = floor(r * 693_147_180_559_945_309 / halfLife)`, compute `F = exp(-y / 1e18)` using an alternating integer Taylor series `term_n = floor(term_{n-1} * y / (1e18 * n))` until `term_n == 0`, then `decayed = floor(base * F / 1e18) >> k`.
  - On redeeming `redeemedAusd` against `branchDebt`: `delta = ceil(redeemedAusd * 5000 / branchDebt)`, `RedeemFeeBps = clamp(MinRedeemFeeBps + newBase, 50, 500)`. Redemption fees accrue `100%` to `ProtocolReserve`.

### 4.3. O(1) Stability Pool (`P/S/B/Epoch/Scale`), `75/15/10` Real Yield & Redistribution

- **Real Yield Distribution (Zero Inflationary Tokens):**
  - **`75%`** of accrued borrow interest (`aUSD`) -> Stability Pool depositors (credited O(1) via `B[epoch][scale]`, Floor-rounded).
  - **`15%`** -> `ProtocolReserve` (1:1 bad-debt reserve, absorbing rounding dust so `sp + reserve + eco == fee` holds strictly).
  - **`10%`** -> `EcosystemTreasury` (funds `AstroOracle fee_escrow` and keeper operations).
- **3-Tier Liquidation Waterfall in `LiquidateBatch`:**
  1. **Tier 1 — O(1) Stability Pool:** `cdp_engine` transfers collateral (`+5%` / `+4.5%` bonus) to `stability_pool` and calls `OffsetDebt`. The pool updates:
     - `SDelta = floor(floor((coll * 1e18 + LastCollError) / TD) * P / 1e18)`
     - `loss = ceil(debt * 1e18 / TD)` (**never refunds `LastDebtError`** so `sum(I * P / P_u) <= TD`), `npf = 1e18 - loss`.
     - **Scale Guard:** If `newP = floor(P * npf / 1e18) < 1e9`, multiplies by `1e9` and increments `Scale++` (up to twice per offset), preserving `1e9 <= P <= 1e18`. On `100%` pool depletion (`debt == TD` or `npf == 0`), increments `Epoch++` and resets `Scale = 0`, `P = 1e18`.
     - **`GNO-H4` Empty-Pool Dust Sweep (`sweepEmptyPool`):** Separates `CurrentEpochDepositors` (sweeping orphaned `aUSD` principal dust when the active epoch empties) from `ActiveDepositors` (sweeping collateral/yield dust only after every prior-epoch depositor has claimed — never forfeiting unclaimed gains from earlier epochs).
  2. **Tier 2 — Same-Branch Debt Redistribution (`L_Coll` / `L_Debt`):** Any debt/collateral remaining after Stability Pool exhaustion is redistributed O(1) across healthy vaults **in the same branch** (`Floor` collateral credited, `Ceil` debt assigned).
  3. **Tier 3 — Protocol Reserve & Branch Shutdown:** If no healthy vaults remain, `ProtocolReserve` covers shortfalls; if `BranchTCR < SCR` (`115%` / `110%`) or `por_v2` flags bridge undercollateralization, anyone may invoke `TriggerBranchShutdown` to freeze the price and unlock proportional `RedeemFromShutdownBranch` exits.

### 4.4. Two-Way Peg & 4-Gate Capped PSM (`r/ausd/psm`)

- **When `` `aUSD < $1.00` `` (e.g., `` `$0.988` ``):** Arbitrageurs buy `aUSD` and call `Redeem()` (`0.50%` min fee) or `PSM SwapOutFromAUSD` (`0.10%` fee) to profit immediately while burning supply; meanwhile, borrowers raise interest rates, driving Stability Pool APR higher and pulling DEX demand back to `` `$1.00` ``.
- **When `` `aUSD > $1.00` `` (e.g., `` `$1.012` ``):** `GNOT`/`wETH` holders mint `aUSD` at `` `$1.00` `` parity and sell on DEXs, or `ibcUSDC` holders execute `SwapInToAUSD` (within `<= 25%` supply cap) pinning the ceiling near `` `$1.001` ``.
- **4 Simultaneous Safety Gates in `SwapInToAUSD`:**
  1. `!paused && !cfg.PausedIn`
  2. `por_guard.AssertBridgeHealthy(cfg.PoRReserveID)` (`IBCUSDC_BRIDGE >= 100%`)
  3. `por_guard.CheckPSMCollateralPrice` verifies `` `USDC/USD >= $0.985` `` (else panics `ErrStablecoinDepegged` + emits `PSMDepegGuardTripped`) and `!OracleSafeMode`
  4. `MintedAusd + grossAusd <= min(HardCapAusd, floor(ausd.TotalSupply() * MaxSupplyBps / 10000))`

---

## 5. Security Architecture, `por_v2` Circuit Breaker & Fuzzing/Audit Log

![Proof-of-Reserve por_v2 Circuit Breaker Protecting aUSD Against Bridge Exploits](./assets/ausd-por-shield.jpg)

### 5.1. Automated Response Flow During a `wETH` Bridge Exploit (`92%` Backing)

```mermaid
sequenceDiagram
    participant Signers as "AstroOracle M-of-N Signers"
    participant PoR as "r/astrooracle/por_v2"
    participant Guard as "r/ausd/por_guard"
    participant Engine as "r/ausd/cdp_engine"
    participant Attacker as "Attacker (wETH Branch)"
    participant User as "User (ugnot Branch)"

    Signers->>PoR: UpdateReservePacked("WETH_BRIDGE", reserves=92%, liab=100%)
    Note over PoR: BackingRatioBps=9200 < MinBackingBps=10000\nAutoPaused = true + Emit PoRCircuitBreakerTripped
    Attacker->>Engine: OpenVaultGRC20("weth", ...) / AdjustVault(mint/rateSpam)
    Engine->>Guard: AssertBridgeHealthy("WETH_BRIDGE")
    Guard->>PoR: AssertMintAllowed("WETH_BRIDGE", 0)
    PoR-->>Guard: (false, "undercollateralized_circuit_breaker")
    Guard-->>Attacker: PANIC ErrBridgeUnhealthy (Immediately Blocked)
    User->>Engine: OpenVaultUgnot(...) / AdjustVault("ugnot", ...)
    Engine-->>User: Succeeds 100% (Absolute Branch Isolation)
    User->>Engine: TriggerBranchShutdown("weth") -> RedeemFromShutdownBranch
    Engine-->>User: Proportional wETH unwind, ugnot completely unaffected
```

> **Critical Semantic Rule for `por_v2`:** Because `cdp_engine` and `psm` only accept bridged tokens **already circulating on Gno.land** without minting new bridge supply, `por_guard` **always passes `mintAmountScaled = 0`** to `por_v2.AssertMintAllowed(reserveID, 0)`, verifying all 5 health gates (`configured`, `!ManualPaused`, `!AutoPaused`, `age <= MaxAgeSec`, and `BackingRatioBps >= MinBackingBps` + cap).

### 5.2. Seven Automatically Verified Protocol Invariants (`CheckInvariants()`)

`CheckInvariants()` (callable via `vm/qeval`, `ausd-solvency`, and every test/filetest) enforces:

1. **Supply-to-Debt Parity:** `ausd.TotalSupply()` reconciles strictly with CDP debt (`TotalPrincipalDebt` + `totalGasReserveAusd`), PSM mints (`psm.TotalMintedAusd`), unclaimed SP yield, and protocol reserves.
2. **Physical Bank & GRC-20 Custody Solvency:** Actual `banker` `ugnot` and `grc20reg` balances held by `cdp_engine`, `stability_pool`, and `psm` always equal or exceed total user collateral + reserves + fee accruals.
3. **Absolute Branch Isolation:** `stability_pool("ugnot")` can never cover `"weth"` shortfalls; `TriggerBranchShutdown("weth")` leaves `"ugnot"` untouched.
4. **O(1) Stability Pool Conservation:** `1e9 <= P <= 1e18`, `sum(CompoundedDeposit) <= TotalDeposits`, `sum(CollGain) <= TotalCollateralHeld`, `sum(YieldGain) <= TotalYieldReserve`, with synchronized `ActiveDepositors` and `CurrentEpochDepositors`.
5. **Oracle Hardening (`GNO-C4`, `GNO-M8b`, `GNO-L6`):** Hard `Decimals == 8`, `Price > 0`, replay protection, `RoundID == 0` deviation guard, TWAP guard, and Oracle Safe Mode (blocks debt expansion while keeping `Repay` / `AddCollateral` / `CloseVault` open).
6. **Cross-Realm `OriginSend` Anti-Spoofing:** All native `ugnot` entrypoints enforce `cur.Previous().IsUserCall()` before reading `unsafe.OriginSend()`.
7. **Zero Admin Backdoors:** Neither `Admin` nor `Guardian` can withdraw vault collateral, Stability Pool deposits, or PSM custody; `SweepFees` withdraws `accruedFeesAusd` only, and admin transfer requires 2-step `ProposeAdmin -> AcceptAdmin`.

### 5.3. Transparent Log of 4 Real Vulnerabilities Caught & Patched via Internal Fuzzing & Auditing

| Severity | Issue / Location | Vulnerability Discovered | Fix & Locked Regression Tests |
| :---: | :--- | :--- | :--- |
| **CRITICAL** | `#43` `cdp_engine/engine.gno` (`AdjustVault`, `UpdateDelegatedRate`) | In-cooldown rate-change fees were added to `v.PrincipalDebt` and **minted real `aUSD`** (`75%` into Stability Pool), while `expanding` initially only checked `mintAusd > 0 \|\| withdrawColl > 0`. An attacker could toggle rates (`4999 <-> 5000 bps`) repeatedly to mint unbacked `aUSD` beyond `MCR`/`DebtCap` even while paused or PoR-tripped. | Included `inCooldownFee` in `expanding` within `AdjustVault` (enforcing `paused`, `MintPaused`, `por_guard`, `oracle_adapter`, `DebtCap`, `MCR`/`CCR`) and banned `UpdateDelegatedRate` inside the 7-day cooldown. Verified in `cdp_engine_test.gno` & `por_bridge_guard_filetest.gno`. |
| **HIGH** | `#14` `p/ausd/math/stability_pool.gno` (`SPOffset`) | Go fuzzer (`FuzzStabilityPoolConservation`, corpus `76dd7d3b7c583311`) found that refunding `LastDebtError` during a deep offset (`TD - 1`) made `npf` slightly exceed `(TD - debt)/TD`, letting post-depletion collateral claims exceed pool reserves (`827.31e12 > 826.74e12`). | Removed `LastDebtError` refund; always compute `loss = ceil(debt * 1e18 / TD)` per spec §2.3.3. Passed `4.45M+` fuzz runs (`0` violations); locked in `TestSPDeepOffsetNoRefundRegression` (Gno) and `TestSPDebtErrorRefundOverDistributes` (Go). |
| **MED** | `#9` `p/ausd/types/types.gno` (`BranchConfig.Validate`) | Unchecked `uint64` additions (`LiqSPBonusBps + LiqKeeperTipBps` and `BpsScale + ...`) could wrap around when configuring extreme bonuses, bypassing `RISK_AND_TOKENOMICS §5` caps. | Bounded each field `<= MaxLiqBonusBps`, switched to `fp.AddU64`, and lowered `MaxCollateralDecimals` to `24`. Locked with wrap-around tests in `types_test.gno`. |
| **MED** | `#43` `cdp_engine/operations.gno` (`RedeemFromShutdownBranch`) | When `collOut` was clamped by remaining branch `TotalCollateral`, the realm still burned the full input `ausdAmount` instead of the proportional amount redeemed. | Recomputed `ausdToBurn = ceil(collOut * 1e18 / ratio)` (clamped `<= ausdAmount`). Locked with `600 -> 500 aUSD` regression test in `por_bridge_guard_filetest.gno`. |

> Full security audit reports and invariant mappings: [`SECURITY_AUDIT_CHECKLIST.md`](./SECURITY_AUDIT_CHECKLIST.md) and [`SECURITY_AUDIT_2026-12-12.md`](./SECURITY_AUDIT_2026-12-12.md).

---

## 6. Full-Stack Off-Chain Go (`0-dep`), `@ausd/sdk` & White-Blue Web dApp

### 6.1. Pure-Go Off-Chain Services (`offchain/` — `CGO_ENABLED=0`, 0 External Modules)

The entire `offchain/` suite depends strictly on the **Go standard library (`0` third-party modules)** and compiles into static binaries without CGO:

- **`pkg/mathfuzz`:** Bit-exact Go parity mirror of `gno/p/ausd/{fp,math}` with `13` fuzz targets (`FuzzMulDivU128x64`, `FuzzStabilityPoolConservation`, `FuzzRedistributionConservation`, `FuzzBaseRateDecay`, `FuzzICRRounding`, etc.).
- **`pkg/gno` & `pkg/oracle`:** ABCI RPC failover client (`vm/qeval`, filtering failed `DeliverTx` blocks), mutex-serialized `gnokey` broadcaster (`sendMu`, `30s` timeout, `-flag=value` + `--` flag-injection hardening, stdin/`0600` passphrase handling), and `/api/pull` + `/api/por` HTTP clients with `2 MB` caps and client-side `BackingRatioBps` verification.
- **`cmd/ausd-keeper` (`pkg/keeper`):** Paginated vault watcher (`ExportVaultsJSON`), zero-float ICR evaluator, lowest-ICR `LiquidateBatch(branchID, csvIDs, packedObs)` liquidator (default `-dry-run=true`), and **Auto-Rate Delegate** loop maintaining safe queue positioning above the lowest `15%` redemption band.
- **`cmd/ausd-indexer` (`pkg/indexer` + `pkg/store`):** Anti-spoof ABCI `BlockEvents` indexer (strict `ev.PkgPath` allowlist for `PoRCircuitBreakerTripped`, `PSMDepegGuardTripped`, etc.), atomic `0600`/`0700` JSON snapshots, and REST API (`/branches`, `/vaults`, `/rate-curve`, `/sp`, `/psm`, `/por`, `/solvency`, `/events`, `/health`, `/metrics`).
- **`cmd/ausd-solvency` (`pkg/solvency`):** Fetches fresh M-of-N oracle bundles, executes `ExportSolvencyStatelessJSON` + `CheckInvariants()` across `cdp_engine`, `stability_pool`, and `psm`, reports `scr_headroom_bps`, computes `ASTRO_POR_V1` digests, and exports Prometheus alerts (`deploy/alerts.yml`).

### 6.2. TypeScript SDK (`sdk/ts/` — `@ausd/sdk`, 0 Runtime Dependencies)

- Pre-configured for **Gno.land Mainnet (`gnoland-1`)**, **Onyx Testnet (`onyx-1`)**, and **Local `gnodev`**, with local `derivePkgAddress` matching `gnolang.DerivePkgCryptoAddr`.
- Strongly typed `vm/qeval` decoders for `cdp_engine`, `stability_pool`, `psm`, `ausd`, `por_guard`, and `por_v2`, plus bigint parity helpers (`decayBaseRateBps`, `evaluatePoRHealth`).
- **Adena 1-Popup Atomic Multi-Message Builders:** Composes `Approve` + `OpenVaultGRC20` / `AdjustVault` / `CloseVault` / `DepositSP` / `Redeem` / `SwapInToAUSD` / `SwapOutFromAUSD` with fresh `packedObs` in one signing popup.

### 6.3. Institutional White & Royal Blue Web dApp (`web/` — React 19 + Vite + Tailwind + Adena)

Hosted live at [https://stable.astroteam.site/](https://stable.astroteam.site/) in an institutional **White & Royal Blue** (`#FFFFFF` / `#F4F8FF` / `#0B63F6`) aesthetic, defaulting to **Gno.land Mainnet (`gnoland-1`)** with instant network switching to **Onyx Testnet (`onyx-1`)** and **Local `gnodev`**, full 4-language i18n (**English, Vietnamese, Chinese, Turkish**), and a **4-step illustrated User Guide** across 6 dedicated pages:

1. **Overview (Homepage):** Protocol vision, live Mainnet/Onyx KPIs, 4 security/economic pillars, and 4-step illustrated quick-start guide.
2. **Vaults (Borrow `aUSD` / `aUSDb`):** Collateral management (`GNOT`, plus `wETH` on Onyx/Phase 2), interactive **Redemption Risk Bar** showing live % of branch debt ahead in queue, **Auto-Rate Delegate** controls, and 1-popup Adena manifest preview.
3. **Stability Pool (Earn):** Real-yield APR metrics (`75%` borrow interest + liquidation discounts), `Deposit` / `Withdraw`, `Claim Gains`, and `Compound Yield`.
4. **Redeem & Capped PSM:** Side-by-side peg-arbitrage comparison (`Redeem` vs `PSM SwapOut`) and 4-gate safety indicators (`PoR >= 100%`, `` `USDC >= $0.985` ``, `<= 25% Supply`, `Hard Cap`).
5. **PoR & Solvency Monitor:** Live `por_v2` health telemetry, per-realm `CheckInvariants()` verification matrix, collateral composition, and ecosystem link to **AstroPerp**.
6. **Platform Docs:** Embedded protocol whitepaper reference, network realm explorer links, and parameter specifications.

---

## 7. Competitive Comparison & Mainnet Roadmap (`gnoland-1`)

### 7.1. Architectural Comparison

| Feature / Dimension | **aUSD (Gno.land)** | MakerDAO / Sky (DAI/USDS) | Liquity V1 (LUSD) | Liquity V2 (BOLD) | Naive L1-Only CDP |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Isolated Per-Asset Collateral Branches** | Yes (`ugnot`, `wETH`, `wATOM`, LP NFT) | No (shared balance sheet) | Single asset (`ETH` only) | Yes | Single L1 asset |
| **Autonomous On-Chain Bridge PoR Breaker** | **Yes (`por_v2` `AssertMintAllowed(id, 0)`)** | No (manual governance vote) | No bridged collateral | No bridge PoR | No |
| **Dynamic Capped PSM + Depeg Guard** | **Yes (`<= 25%`, blocks `< $0.985`, open SwapOut)** | Exceeded `> 50%` USDC (SVB 2023 impact) | No PSM | No PSM | No |
| **Market-Driven Rates + Non-Custodial Delegate** | **Yes (User-set + `Auto-Rate Delegate`)** | Manual governance rates | Fixed `0%` fee (hard to hold peg) | User-set + Delegate | Fixed / Admin-set |
| **Feb 2025 SP Precision-Loss Fix** | **192-bit `P/S/B/Epoch/Scale` no-refund (`4.45M+` fuzz)** | N/A | `Scale`/`Epoch` (V1) | Affected on secondary fork | Prone to dust lock |
| **100% Deterministic GnoVM (0 float, 0 C-deps)** | **Yes (100% integer + pure Go stdlib)** | EVM | EVM | EVM | Varies |

### 7.2. Phased Delivery & Mainnet Roadmap (`gnoland-1`)

- **Stage 1 — Hackathon MVP, Security Hardening & Live Onyx / Mainnet Beta (Completed):** Completed 4-stack implementation & verification (`11/11` Gno packages, `7/7` Go packages + `13` fuzz targets, `36/36` SDK tests), deployed `ausd_v3` on `onyx-1`, and deployed & bootstrapped **Gno.land Mainnet Beta (`gnoland-1` / `nym-astro000/astrousd_beta/*`, `aUSDb`)** live at [https://stable.astroteam.site/](https://stable.astroteam.site/).
- **Stage 2 — Phase 2 Expansion (Months 1–2):** Activate **Self-Repaying GnoSwap CLMM LP NFT** vaults via `CollateralPositionAdapter` & `HarvestAndRepay`, upgrade `oracle_adapter` to `oracle_v3` Merkle batch proofs (`34.4x` gas reduction for batch liquidations), and expand the `Auto-Rate Delegate` strategy marketplace.
- **Stage 3 — Full Mainnet Production & Interchain (Months 3–6):** Independent external security audit across `p/ausd/*` and `r/ausd/*`, connect canonical **Union ZK-IBC** bridged collateral (`wETH`, `wATOM`, `ibcUSDC`) gated by `por_v2`, transfer admin authority via `ProposeAdmin -> AcceptAdmin` to `GovDAO` / Multisig, raise steady-state debt minimums, and integrate `aUSD` directly as native margin collateral in `AstroPerp v3`.

---

### Related Technical Documentation

- [Technical Specification (`TECHNICAL_SPEC.md`)](./TECHNICAL_SPEC.md)
- [Risk Model & Tokenomics (`RISK_AND_TOKENOMICS.md`)](./RISK_AND_TOKENOMICS.md)
- [Mainnet Deployment Record (`MAINNET_DEPLOYMENT.md`)](./MAINNET_DEPLOYMENT.md)
- [Onyx Testnet Deployment Record (`ONYX_DEPLOYMENT.md`)](./ONYX_DEPLOYMENT.md)
- [MVP Implementation Plan (`MVP_IMPLEMENTATION_PLAN.md`)](./MVP_IMPLEMENTATION_PLAN.md)
- [Security Audit Checklist (`SECURITY_AUDIT_CHECKLIST.md`)](./SECURITY_AUDIT_CHECKLIST.md)
- [DoraHacks BUIDL Submission (`DORAHACKS_SUBMISSION.md`)](./DORAHACKS_SUBMISSION.md)
