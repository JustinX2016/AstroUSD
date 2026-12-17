# DoraHacks BUIDL Submission — aUSD (Native Decentralized Stablecoin on Gno.land)

![aUSD — Native Decentralized Stablecoin Guarded by Proof-of-Reserve](./assets/ausd-hero.jpg)

> **Project Name:** aUSD (`Astro USD` / Mainnet Beta: `Astro USD Beta` · `aUSDb`)  
> **Live Web dApp (Mainnet Default):** [https://stable.astroteam.site/](https://stable.astroteam.site/)  
> **GitHub Repository:** [https://github.com/JustinX2016/AstroUSD](https://github.com/JustinX2016/AstroUSD)  
> **Track / Ecosystem:** Gno.land DeFi Infrastructure (Live on **`gnoland-1` Mainnet** & **`onyx-1` Testnet**)  
> **Tagline:** Native `ugnot` Overcollateralized CDP + Isolated Bridged Collateral Branches + 4-Gate Capped PSM + `por_v2` Bridge Circuit Breaker  
> **Ecosystem Integration:** Direct live integration with `AstroOracle` (`oracle_v2` + `por_v2`), `grc20reg/v0`, `AstroPerpetual`, `AstroLock`, and `GnoSwap`

---

## 1. Executive Summary & Problem Statement

Gno.land is launching a deterministic, Go-native smart-contract L1 ecosystem (`GnoVM`), yet lacks a **native, decentralized USD unit of account** capable of powering perpetuals margin (`AstroPerpetual`), deep DEX pools (`GnoSwap`), and DAO treasury/payroll (`Memba`, `AstroLock`).

Building a naive stablecoin on an emerging L1 exposes users to four well-documented failure modes:
1. **Single-L1 Reflexivity:** A `GNOT`-only CDP can death-spiral if `GNOT` drops `-50%`.
2. **Bridge Hack Contagion (Multichain/Fantom 2023):** Adding wrapped assets in a shared collateral pool allows compromised bridged tokens to drain native collateral.
3. **Centralized Stablecoin Depeg Spillover (USDC/SVB 2023):** An uncapped Peg Stability Module transfers centralized depeg risk directly onto decentralized stablecoin holders.
4. **Liquity V2 Manual Rate UX & Feb 2025 SP Precision Bugs:** Borrowers suffer unexpected redemptions without non-custodial delegation, while naive O(1) Stability Pool error-refund math can cause deep-offset insolvency.

**aUSD solves all four simultaneously** with a clean 5-layer DAG architecture verified across GnoVM, pure-Go off-chain services, a zero-dependency TypeScript SDK, and an institutional White & Royal Blue React/Adena dApp live at [https://stable.astroteam.site/](https://stable.astroteam.site/).

---

## 2. Key Architectural Innovations

![aUSD 5-Layer DAG Architecture](./assets/ausd-architecture.jpg)

1. **Isolated Collateral Branches (`r/ausd/cdp_engine` & `r/ausd/stability_pool`):**
   - Branch `"ugnot"` (Native L1: `MCR = 150%`, `CCR = 180%`, `SCR = 115%`) and bridged branches (`"weth"` `MCR = 125%` on Onyx / Phase 2 Union ZK-IBC) maintain completely independent Debt Caps, Stability Pools, and Shutdown states.
   - Pre-wired Phase 2 hook (`CollateralPositionAdapter`, `RegisterPositionAdapter`, `HarvestAndRepay`) ready for Self-Repaying GnoSwap CLMM LP NFT vaults using Fair-Price Oracle valuation.
2. **Real-Time Proof-of-Reserve Bridge Circuit Breaker (`r/ausd/por_guard` -> `r/astrooracle/por_v2`):**
   - Every debt-expanding action on a bridged branch executes `por_v2.AssertMintAllowed(reserveID, 0)` first. If custodian backing falls below `100%` (e.g., `92%` exploit), `por_v2` sets `AutoPaused = true` and blocks `"weth"` borrowing immediately while `"ugnot"` remains `100%` unaffected.
   - Permissionless `TriggerBranchShutdown` + proportional `RedeemFromShutdownBranch` safely wind down any compromised branch without systemic contagion.
3. **4-Gate Capped PSM with Asymmetric Exit (`r/ausd/psm`):**
   - `SwapInToAUSD` enforces 4 gates simultaneously: `!paused && !PausedIn`, `por_v2` `IBCUSDC_BRIDGE >= 100%`, `` `USDC/USD >= $0.985` `` Depeg Guard (`ErrStablecoinDepegged`), and `<= min(HardCap, 25% of aUSD Supply)`.
   - `SwapOutFromAUSD` intentionally stays **open** during depeg or bridge circuit breakers so holders can always exit.
4. **User-Set Interest Market + Non-Custodial `Auto-Rate Delegate` + Pure-Integer O(1) Math:**
   - Ascending interest-rate redemption queue in `avl.Tree` (`"%06d:%020d"`, `O(log N + k)`), 7-day upfront anti-spam cooldown fee, pure-integer exponential BaseRate decay (`12h` half-life, **zero floats**), and 192-bit Liquity V2 O(1) Stability Pool (`P/S/B/Epoch/Scale`, `1e9 <= P <= 1e18`, `4.45M+` Go fuzz iterations).
   - Real yield flows directly to users without inflationary tokens: **`75%` Stability Pool / `15%` Protocol Reserve / `10%` Oracle & Ecosystem**.

![aUSD Two-Way Peg & Real Yield Flywheel](./assets/ausd-peg-flywheel.jpg)

---

## 3. Verified 4-Stack Engineering Scorecard

Every layer is built from scratch with strict determinism, zero floating-point arithmetic, zero third-party Go/SDK runtime dependencies, and automated cross-stack verification (`scripts/test-all.ps1`):

| Stack Layer | Scope & Deliverables | Automated Verification Results |
| :--- | :--- | :--- |
| **1. On-Chain Gno (`gno/`)** | `3` pure stateless packages (`p/ausd/{fp,types,math}`) + `8` realms (`ausd`, `oracle_adapter`, `por_guard`, `mock_weth`, `mock_ibcusdc`, `stability_pool`, `cdp_engine`, `psm`) | **`11/11` packages PASS** (`53` unit tests + `4` multi-actor stress filetests, `57` total), `gno list ./...` (`32` pkgs, `EXIT=0`), `gno lint` (`EXIT=0`), **`0` floats**, **`0` UTF-8 BOMs**, `CheckInvariants() == nil` everywhere |
| **2. Off-Chain Go (`offchain/`)** | Pure Go stdlib (`CGO_ENABLED=0`, **`0` external modules**): `ausd-keeper` (Liquidation + Auto-Rate Delegate), `ausd-indexer` (anti-spoof ABCI event indexer + REST API), `ausd-solvency` (stateless PoR/invariant monitor), `pkg/mathfuzz` (bit-exact parity fuzzer) + `Dockerfile`/`docker-compose.yml`/Prometheus alerts | **`7/7` packages PASS** (`88` unit tests), **`13/13` fuzz targets PASS** (incl. `4.45M+` SP conservation execs), `gofmt` / `go vet` / `go build` (`3` static binaries) all `EXIT=0` |
| **3. TypeScript SDK (`sdk/ts/`)** | `@ausd/sdk` (**`0` runtime deps**): `gnoland-1` / `onyx-1` / `gnodev` presets, `AstroOracle` `/api/pull` & `por_v2` decoders, `vm/qeval` decoders, `derivePkgAddress`, and **1-popup Adena multi-message builders** | `npm run typecheck` `EXIT=0`; **`36/36` unit tests PASS** (`EXIT=0`) |
| **4. Web dApp & Deploy Ops (`web/`, `scripts/`)** | Institutional **White & Royal Blue** React 19 + Vite + Tailwind + Adena dApp (6 pages: Overview, Vaults + Redemption Risk Bar, Stability Pool, Redeem & Capped PSM, PoR & Solvency Monitor, Platform Docs; 4 languages `EN/VI/ZH/TR`; 4-step illustrated User Guide) + `deploy-mainnet.ps1` / `deploy-onyx.ps1` / `deploy-por-v2-onyx.ps1` / `run-local.ps1` / `test-all.ps1` | `tsc --noEmit` & `vite build` `EXIT=0`; AST `0` parse errors on PowerShell deploy scripts; `-StageOnly` (`0` import leaks) `EXIT=0` |

### Hardened Security Audit Highlights

![aUSD Proof-of-Reserve Circuit Breaker Shield](./assets/ausd-por-shield.jpg)

During internal cross-agent security auditing (`P0`/`P1`) and differential fuzzing, **4 real vulnerabilities** were caught and patched before production deployment (all locked with regression tests):
- **CRITICAL (`#43`):** Closed an infinite unbacked-minting vector where repeated in-cooldown rate toggles (`4999 <-> 5000 bps`) could mint cooldown fees into SP yield without checking `MCR`/`DebtCap`/`paused`/`por_guard`; blocked `UpdateDelegatedRate` inside cooldown.
- **HIGH (`#14`):** Differential Go fuzzer caught a deep-offset (`TD - 1`) Stability Pool collateral over-credit caused by `LastDebtError` refund; switched to strict `ceil(debt * 1e18 / TD)` no-refund formula (`4.45M+` fuzz execs, `0` violations).
- **MED (`#9`):** Hardened `BranchConfig.Validate` against `uint64` wrap-around in liquidation bonus/tip sums (`GNO-C1`).
- **MED (`#43`):** Fixed `RedeemFromShutdownBranch` to clamp `ausdToBurn` proportionally when remaining branch collateral is smaller than requested `ausdAmount`.

Full 7-invariant & audit mapping: [SECURITY_AUDIT_CHECKLIST.md](./SECURITY_AUDIT_CHECKLIST.md).

---

## 4. Live Mainnet (`gnoland-1`) & Onyx Testnet (`onyx-1`) Deployments

### Gno.land Mainnet Beta (`gnoland-1` — `nym-astro000/astrousd_beta/*`)

- **Live Web dApp:** [https://stable.astroteam.site/](https://stable.astroteam.site/)
- **RPC & Explorer:** `https://rpc.gno.land:443` · [https://gno.land](https://gno.land)
- **Token:** `Astro USD Beta` (`aUSDb`, 6 decimals) · Registry Key `gno.land/r/nym-astro000/astrousd_beta/ausd.aUSDb`
- **Active `ugnot` Beta Branch:** `MCR = 150%`, `CCR = 180%`, `SCR = 115%`, `MinDebt = 2 aUSDb`, `LiqGasReserve = 0.5 aUSDb`, `HasInterestSyncer() == true`, `CheckInvariants() == nil`.

| Level | Module | Live Mainnet GnoWeb Link | Height |
| :---: | :--- | :--- | :---: |
| **L1** | `fp` | [`gno.land/p/nym-astro000/astrousd_beta/fp`](https://gno.land/p/nym-astro000/astrousd_beta/fp) | `2339663` |
| **L1** | `types` | [`gno.land/p/nym-astro000/astrousd_beta/types`](https://gno.land/p/nym-astro000/astrousd_beta/types) | `2338476` |
| **L1** | `math` | [`gno.land/p/nym-astro000/astrousd_beta/math`](https://gno.land/p/nym-astro000/astrousd_beta/math) | `2338480` |
| **L2** | `ausd` | [`gno.land/r/nym-astro000/astrousd_beta/ausd`](https://gno.land/r/nym-astro000/astrousd_beta/ausd) | `2339667` |
| **L2** | `oracle_adapter` | [`gno.land/r/nym-astro000/astrousd_beta/oracle_adapter`](https://gno.land/r/nym-astro000/astrousd_beta/oracle_adapter) | `2338488` |
| **L2** | `por_guard` | [`gno.land/r/nym-astro000/astrousd_beta/por_guard`](https://gno.land/r/nym-astro000/astrousd_beta/por_guard) | `2338491` |
| **L3** | `stability_pool` | [`gno.land/r/nym-astro000/astrousd_beta/stability_pool`](https://gno.land/r/nym-astro000/astrousd_beta/stability_pool) | `2338495` |
| **L4** | `cdp_engine` | [`gno.land/r/nym-astro000/astrousd_beta/cdp_engine`](https://gno.land/r/nym-astro000/astrousd_beta/cdp_engine) | `2339671` |
| **L4** | `psm` | [`gno.land/r/nym-astro000/astrousd_beta/psm`](https://gno.land/r/nym-astro000/astrousd_beta/psm) | `2338502` |

- **Upstream Mainnet Oracle & PoR:** [`oracle_v2`](https://gno.land/r/nym-astro000/astrooracle/oracle_v2) · [`por_v2`](https://gno.land/r/nym-astro000/astrooracle/por_v2)

### Gno.land Onyx Testnet (`onyx-1` — `ausd_v3/*`)

- **All `11/11` Modules `ACTIVE` (`1850327–1850427`):** `gno.land/{p,r}/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd_v3/*` (including `mock_weth` & `mock_ibcusdc` for bridged PoR circuit-breaker and 4-Gate Capped PSM testing).
- **RPC & Explorer:** `https://gnoland-testnet-rpc.itrocket.net:443` · [https://onyx.testnets.gno.land](https://onyx.testnets.gno.land)
- Full deployment records: [`MAINNET_DEPLOYMENT.md`](./MAINNET_DEPLOYMENT.md) and [`ONYX_DEPLOYMENT.md`](./ONYX_DEPLOYMENT.md).

---

## 5. 2-Minute Judge Demo Walkthrough

1. **0:00–0:35 | Overview, 4-Step Guide & 1-Popup Adena Vault Open (`gnoland-1` Mainnet):**
   - Open [https://stable.astroteam.site/](https://stable.astroteam.site/) (Mainnet default) showing live `AstroOracle` pricing, KPI telemetry cards, and the 4-step illustrated onboarding guide (`EN/VI/ZH/TR`).
   - Switch to **Vaults**, deposit `GNOT`, position your annual borrow rate on the **Redemption Risk Bar** (visualizing % of branch debt ahead in the `avl.Tree` queue), optionally toggle **Auto-Rate Delegate**, and sign **1 atomic Adena transaction** (`VerifyAndUpdateIfNewer` + `OpenVaultUgnot`) to mint `aUSDb`.
2. **0:35–1:05 | Stability Pool Real Yield & Liquidations:**
   - Deposit stablecoins into the isolated `ugnot` **Stability Pool** to earn `75%` of real borrow interest in O(1) (`Epoch`/`Scale`/`P`/`B`) plus `+5%` discounted liquidation collateral from `ausd-keeper` `LiquidateBatch`.
3. **1:05–1:40 | "Wow" Moment — Bridged PoR Circuit Breaker & USDC Depeg Guard (`onyx-1` / Filetests):**
   - Switch the network selector to **Onyx (`onyx-1`)** (or inspect `por_bridge_guard_filetest.gno` & `psm_depeg_guard_filetest.gno`): when `WETH_BRIDGE` falls to `92%`, `por_v2` trips `AutoPaused` and blocks `"weth"` borrowing immediately while `"ugnot"` stays `100%` operational; when `` `USDC < $0.985` ``, `PSM SwapInToAUSD` locks (`ErrStablecoinDepegged`) while `SwapOutFromAUSD` remains open for exits.
4. **1:40–2:00 | Full-Stack Ecosystem Flywheel:**
   - Inspect live GnoWeb `Render()` solvency tables, `CheckInvariants() == nil` status on **PoR & Solvency Monitor**, and follow the ecosystem link to **AstroPerp** — demonstrating how `aUSD` connects `AstroOracle` -> `aUSD` -> `AstroPerpetual` & `AstroLock` end-to-end on Gno.land.

---

## 6. Repository Quick Links

- **[Platform Whitepaper & Design Guide (`docs/PLATFORM_WHITEPAPER.md`)](./PLATFORM_WHITEPAPER.md)**
- **[Technical Specification (`docs/TECHNICAL_SPEC.md`)](./TECHNICAL_SPEC.md)**
- **[Risk Model & Tokenomics (`docs/RISK_AND_TOKENOMICS.md`)](./RISK_AND_TOKENOMICS.md)**
- **[Mainnet Deployment Record (`docs/MAINNET_DEPLOYMENT.md`)](./MAINNET_DEPLOYMENT.md)**
- **[Onyx Testnet Deployment Record (`docs/ONYX_DEPLOYMENT.md`)](./ONYX_DEPLOYMENT.md)**
- **[Security Audit Checklist (`docs/SECURITY_AUDIT_CHECKLIST.md`)](./SECURITY_AUDIT_CHECKLIST.md)**
- **[MVP Implementation Plan (`docs/MVP_IMPLEMENTATION_PLAN.md`)](./MVP_IMPLEMENTATION_PLAN.md)**
