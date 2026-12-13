# DoraHacks BUIDL Submission — aUSD (Native Decentralized Stablecoin on Gno.land)

![aUSD — Native Decentralized Stablecoin Guarded by Proof-of-Reserve](./assets/ausd-hero.jpg)

> **Project Name:** aUSD (`Astro USD`)  
> **Track / Ecosystem:** Gno.land DeFi Infrastructure (`onyx-1` Testnet & `gnoland-1` Mainnet Ready)  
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

**aUSD solves all four simultaneously** with a clean 5-layer DAG architecture verified across GnoVM, pure-Go off-chain services, a zero-dependency TypeScript SDK, and an institutional White & Royal Blue React/Adena dApp.

---

## 2. Key Architectural Innovations

![aUSD 5-Layer DAG Architecture](./assets/ausd-architecture.jpg)

1. **Isolated Collateral Branches (`r/ausd/cdp_engine` & `r/ausd/stability_pool`):**
   - Branch `"ugnot"` (Native L1: `MCR = 150%`, `CCR = 180%`, `SCR = 115%`) and Branch `"weth"` (Bridged GRC-20: `MCR = 125%`, `CCR = 150%`, `SCR = 110%`) maintain completely independent Debt Caps, Stability Pools, and Shutdown states.
   - Pre-wired Phase 2 hook (`CollateralPositionAdapter`, `RegisterPositionAdapter`, `HarvestAndRepay`) ready for Self-Repaying GnoSwap CLMM LP NFT vaults using Fair-Price Oracle valuation.
2. **Real-Time Proof-of-Reserve Bridge Circuit Breaker (`r/ausd/por_guard` -> `r/astrooracle/por_v2`):**
   - Every debt-expanding action on a bridged branch executes `por_v2.AssertMintAllowed(reserveID, 0)` first. If custodian backing falls below `100%` (e.g., `92%` exploit), `por_v2` sets `AutoPaused = true` and blocks `"weth"` borrowing immediately while `"ugnot"` remains `100%` unaffected.
   - Permissionless `TriggerBranchShutdown` + proportional `RedeemFromShutdownBranch` safely wind down any compromised branch without systemic contagion.
3. **4-Gate Capped PSM with Asymmetric Exit (`r/ausd/psm`):**
   - `SwapInToAUSD` enforces 4 gates simultaneously: `!paused && !PausedIn`, `por_v2` `IBCUSDC_BRIDGE >= 100%`, `USDC/USD >= $0.985` Depeg Guard (`ErrStablecoinDepegged`), and `<= min(HardCap, 25% of aUSD Supply)`.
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
| **3. TypeScript SDK (`sdk/ts/`)** | `@ausd/sdk` (**`0` runtime deps**): `onyx-1` / `gnoland-1` / `gnodev` presets, `AstroOracle` `/api/pull` & `por_v2` decoders, `vm/qeval` decoders, `derivePkgAddress`, and **1-popup Adena multi-message builders** | `npm run typecheck` `EXIT=0`; **`36/36` unit tests PASS** (`EXIT=0`) |
| **4. Web dApp & Deploy Ops (`web/`, `scripts/`)** | Institutional **White & Royal Blue** React 19 + Vite + Tailwind + Adena dApp (6 tabs: Overview, Vaults + Redemption Risk Bar, Stability Pool, Redeem & Capped PSM, PoR & Solvency Monitor, Platform Docs) + interactive Sandbox Demo + `deploy-por-v2-onyx.ps1` / `deploy-onyx.ps1` / `run-local.ps1` / `test-all.ps1` | `tsc --noEmit` & `vite build` `EXIT=0`; AST `0` parse errors on all `4` PowerShell scripts; `deploy-por-v2-onyx.ps1 -StageOnly` & `deploy-onyx.ps1 -StageOnly` (`32` staged pkgs, **`0` import leaks**) `EXIT=0` |

### Hardened Security Audit Highlights

![aUSD Proof-of-Reserve Circuit Breaker Shield](./assets/ausd-por-shield.jpg)

During internal cross-agent security auditing and differential fuzzing, **4 real vulnerabilities** were caught and patched before submission (all locked with regression tests):
- **CRITICAL (`#43`):** Closed an infinite unbacked-minting vector where repeated in-cooldown rate toggles (`4999 <-> 5000 bps`) could mint cooldown fees into SP yield without checking `MCR`/`DebtCap`/`paused`/`por_guard`; blocked `UpdateDelegatedRate` inside cooldown.
- **HIGH (`#14`):** Differential Go fuzzer caught a deep-offset (`TD - 1`) Stability Pool collateral over-credit caused by `LastDebtError` refund; switched to strict `ceil(debt * 1e18 / TD)` no-refund formula (`4.45M+` fuzz execs, `0` violations).
- **MED (`#9`):** Hardened `BranchConfig.Validate` against `uint64` wrap-around in liquidation bonus/tip sums (`GNO-C1`).
- **MED (`#43`):** Fixed `RedeemFromShutdownBranch` to clamp `ausdToBurn` proportionally when remaining branch collateral is smaller than requested `ausdAmount`.

Full 7-invariant & audit mapping: [SECURITY_AUDIT_CHECKLIST.md](./SECURITY_AUDIT_CHECKLIST.md).

---

## 4. Live Gno.land Onyx Testnet (`onyx-1`) Integration

| Resource | Address / Endpoint | Status |
| :--- | :--- | :--- |
| **RPC & GnoWeb** | `https://rpc.onyx.testnets.gno.land:443` · `https://onyx.testnets.gno.land` | Live (`onyx-1`) |
| **AstroTeam Namespace** | `g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x` *(Mainnet: `nym-astro000`)* | Live |
| **AstroOracle `oracle_v2`** | `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/oracle_v2` | Live 24/7 (`GNOT/USD`, `ETH/USD`, `BTC/USD`, `ATOM/USD`, `USDC/USD`) |
| **AstroOracle `por_v2`** | `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/por_v2` | Automated Pre-Flight Step 0 via `scripts/deploy-por-v2-onyx.ps1` (live on `gnoland-1`) |
| **Canonical GRC-20 Registry** | `gno.land/r/nt/grc20reg/v0` | Live |
| **One-Command Reproducible Check** | `.\scripts\test-all.ps1` | Passes all 4 stacks end-to-end |

---

## 5. 2-Minute Judge Demo Script

1. **0:00–0:35 | Overview & 1-Popup Adena Vault Open (`ugnot`):**
   - Open the White & Royal Blue **Overview** page showing live KPIs (`aUSD Supply`, `GNOT TCR`, `wETH PoR 101.5%`, `7/7 Invariants OK`).
   - Switch to **Vaults**, deposit `GNOT`, drag the interactive **Redemption Risk Bar** to `4.5%` (visualizing % of branch debt ahead in the `avl.Tree` queue), toggle **Auto-Rate Delegate**, and preview/sign the **1-popup Adena atomic Pull + OpenVault** manifest.
2. **0:35–1:05 | Capped PSM & Stability Pool Real Yield:**
   - Mint `aUSD` through the 4-Gate Capped PSM (`<= 25%` supply), deposit into the isolated `ugnot` **Stability Pool**, trigger a simulated `-50%` GNOT liquidation via `ausd-keeper`, and watch SP depositors earn `+5%` discounted `GNOT` plus `75%` real borrow interest in O(1).
3. **1:05–1:40 | "Wow" Moment — Bridge Exploit (`92%`) & USDC Depeg (`$0.95`) Circuit Breakers:**
   - Open **PoR & Solvency Monitor** and click **Simulate `WETH_BRIDGE` Exploit (`92%`)**: `por_v2` trips `BLOCKED (undercollateralized_circuit_breaker)`, immediately blocking `"weth"` vault opening/minting while `"ugnot"` stays `100%` operational.
   - Click **Simulate `USDC` Depeg (`$0.95`)**: `PSM SwapInToAUSD` locks (`ErrStablecoinDepegged`), while `SwapOutFromAUSD` remains open for exits.
4. **1:40–2:00 | Full-Stack Ecosystem Flywheel:**
   - Show live `CheckInvariants() == nil` badge, on-chain GnoWeb `Render()` solvency table, and click **"Use aUSD on AstroPerp"** — demonstrating how `aUSD` completes the end-to-end Astro DeFi stack on Gno.land.

---

## 6. Repository Quick Links

- **[Platform Whitepaper & Design Guide (`docs/PLATFORM_WHITEPAPER.md`)](./PLATFORM_WHITEPAPER.md)**
- **[Technical Specification (`docs/TECHNICAL_SPEC.md`)](./TECHNICAL_SPEC.md)**
- **[Risk Model & Tokenomics (`docs/RISK_AND_TOKENOMICS.md`)](./RISK_AND_TOKENOMICS.md)**
- **[Security Audit Checklist (`docs/SECURITY_AUDIT_CHECKLIST.md`)](./SECURITY_AUDIT_CHECKLIST.md)**
- **[MVP Implementation Plan & Onyx Step 0 (`docs/MVP_IMPLEMENTATION_PLAN.md`)](./MVP_IMPLEMENTATION_PLAN.md)**
