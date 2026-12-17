# aUSD — Native Decentralized Stablecoin (CDP) on Gno.land

![aUSD — Native Decentralized Stablecoin Guarded by Proof-of-Reserve](./docs/assets/ausd-hero.jpg)

**aUSD (`Astro USD`)** is a native **Decentralized Overcollateralized Stablecoin (CDP)** protocol on **Gno.land** — live on **Mainnet (`gnoland-1`)** as `Astro USD Beta` (`aUSDb`) and on **Onyx Testnet (`onyx-1`)** as `aUSD` (`ausd_v3`). Its core architecture combines:

> **Native `ugnot` CDP + Isolated Bridged Collateral Branches + 4-Gate Capped PSM + `por_v2` Bridge Circuit Breaker**

**Live Web dApp:** [https://stable.astroteam.site/](https://stable.astroteam.site/) *(defaults to Gno.land Mainnet `gnoland-1`, switchable to `onyx-1` Testnet and local `gnodev`; supports `EN / VI / ZH / TR` with an interactive 4-step illustrated User Guide).*

aUSD completes the core DeFi monetary layer for the **Astro** ecosystem on Gno.land by integrating directly with **[AstroOracle](https://github.com/JustinX2016/AstroOracle)** (`oracle_v2` + `por_v2`), replacing mock margin assets in **AstroPerpetual** with transparent on-chain stablecoin liquidity, and pre-wiring **Phase 2 Self-Repaying GnoSwap CLMM LP NFT** vaults (`CollateralPositionAdapter` / `HarvestAndRepay`, derived from **AstroLock**).

---

## Verified 4-Stack Engineering Scorecard

| Stack Layer | Implementation Scope | Automated Verification (`.\scripts\test-all.ps1`) |
| :--- | :--- | :--- |
| **1. GnoVM On-Chain (`gno/`)** | `3` pure packages (`p/ausd/{fp,types,math}`) + `8` realms (`ausd`, `oracle_adapter`, `por_guard`, `mock_weth`, `mock_ibcusdc`, `stability_pool`, `cdp_engine`, `psm`) | **`11/11` packages PASS** (`53` unit tests + `4` multi-actor stress filetests, `57` total), `gno list ./...` (`32` pkgs), `gno lint` `EXIT=0`, **`0` floats**, **`0` BOMs**, `CheckInvariants() == nil` |
| **2. Go Off-Chain (`offchain/`)** | Pure Go stdlib (`CGO_ENABLED=0`, **`0` external deps**): `ausd-keeper` (Liquidation + Auto-Rate Delegate), `ausd-indexer` (anti-spoof REST API), `ausd-solvency` (PoR & invariant monitor), `pkg/mathfuzz` | **`7/7` packages PASS** (`88` unit tests), **`13/13` fuzz targets PASS** (`4.45M+` SP conservation execs), `gofmt` / `go vet` / `go build` (`3` static binaries) `EXIT=0` |
| **3. TypeScript SDK (`sdk/ts/`)** | `@ausd/sdk` (**`0` runtime deps**): `gnoland-1` / `onyx-1` / `gnodev` presets, `AstroOracle` `/api/pull` & `por_v2`, `vm/qeval` decoders, **Adena 1-popup multi-message builders** | `npm run typecheck` `EXIT=0`; **`36/36` tests PASS** (`EXIT=0`) |
| **4. Web dApp & Ops (`web/`, `scripts/`)** | Institutional **White & Royal Blue** React 19 + Vite + Tailwind + Adena dApp (6 pages, 4 locales, 4-step illustrated User Guide, live Mainnet & Onyx RPCs) + `deploy-mainnet.ps1`, `deploy-onyx.ps1`, `deploy-por-v2-onyx.ps1`, `run-local.ps1`, `test-all.ps1` | `tsc --noEmit` & `vite build` `EXIT=0`; `0` PowerShell AST errors; `-StageOnly` (`0` import leaks) `EXIT=0` |

---

## Architecture Overview

```text
[1. Price & PoR]    AstroOracle v2 (oracle_v2: Ed25519 M-of-N) + gnoswap_twap
                    AstroOracle PoR v2 (por_v2: AssetType="BRIDGED", AutoPaused Guard)
                                              │
                                              ▼
[2. Security Gates] r/ausd/oracle_adapter  (VerifyLatestOrNewer + Dec==8 + TWAP Guard + Safe Mode)
                    r/ausd/por_guard       (AssertMintAllowed(reserveID, 0) + USDC Depeg Guard)
                                              │
          ┌───────────────────────────────────┴───────────────────────────────────┐
          ▼                                                                       ▼
[3. Core CDP & Stability]                                            [4. Capped PSM]
  r/ausd/cdp_engine                                                    r/ausd/psm
  ├── Branch 1: Native ugnot (Fully Isolated)                          ├── ibcUSDC <-> aUSD (1:1)
  ├── Branch 2+: Bridged GRC-20 (wETH, wATOM - Isolated)               ├── Cap <= min(HardCap, 25% Supply)
  ├── User-Set Interest Rates + Auto-Rate Delegate                     └── Auto-locks SwapIn if USDC < $0.985
  ├── AVL Sorted Redemption Queue (O(log N + k))                           (SwapOut always open)
  └── r/ausd/stability_pool (O(1) P/S/B/Epoch/Scale)                              │
          │                                                                       │
          └───────────────────────────► r/ausd/ausd ◄─────────────────────────────┘
                                   GRC-20 ("Astro USD", 6 decimals)
                                   Registered via r/nt/grc20reg/v0
                                              │
                                              ▼
[5. Ecosystem]      AstroPerpetual (Margin & ALP Vault) · GnoSwap Pools · AstroLock · Memba / DAO Payroll
```

---

## Live Deployments (`gnoland-1` Mainnet & `onyx-1` Testnet)

### Gno.land Mainnet (`gnoland-1` — `nym-astro000/astrousd_beta/*`)

- **Web dApp (Mainnet Default):** [https://stable.astroteam.site/](https://stable.astroteam.site/)
- **RPC & Explorer:** `https://rpc.gno.land:443` · [https://gno.land](https://gno.land)
- **Token (`aUSDb`, 6 decimals):** Registry key `gno.land/r/nym-astro000/astrousd_beta/ausd.aUSDb`
- **Upstream Oracle & PoR:** [`oracle_v2`](https://gno.land/r/nym-astro000/astrooracle/oracle_v2) · [`por_v2`](https://gno.land/r/nym-astro000/astrooracle/por_v2)
- **Active `ugnot` Beta Branch:** `MCR = 150%`, `CCR = 180%`, `SCR = 115%`, `MinDebt = 2 aUSDb`, `LiqGasReserve = 0.5 aUSDb`, `HasInterestSyncer() == true`, `CheckInvariants() == nil`.

| Level | Package / Realm | Live GnoWeb Link | Height | Status |
| :---: | :--- | :--- | :---: | :---: |
| **L1** | `fp` | [`gno.land/p/nym-astro000/astrousd_beta/fp`](https://gno.land/p/nym-astro000/astrousd_beta/fp) | `2339663` | `ACTIVE` |
| **L1** | `types` | [`gno.land/p/nym-astro000/astrousd_beta/types`](https://gno.land/p/nym-astro000/astrousd_beta/types) | `2338476` | `ACTIVE` |
| **L1** | `math` | [`gno.land/p/nym-astro000/astrousd_beta/math`](https://gno.land/p/nym-astro000/astrousd_beta/math) | `2338480` | `ACTIVE` |
| **L2** | `ausd` | [`gno.land/r/nym-astro000/astrousd_beta/ausd`](https://gno.land/r/nym-astro000/astrousd_beta/ausd) | `2339667` | `ACTIVE` |
| **L2** | `oracle_adapter` | [`gno.land/r/nym-astro000/astrousd_beta/oracle_adapter`](https://gno.land/r/nym-astro000/astrousd_beta/oracle_adapter) | `2338488` | `ACTIVE` |
| **L2** | `por_guard` | [`gno.land/r/nym-astro000/astrousd_beta/por_guard`](https://gno.land/r/nym-astro000/astrousd_beta/por_guard) | `2338491` | `ACTIVE` |
| **L3** | `stability_pool` | [`gno.land/r/nym-astro000/astrousd_beta/stability_pool`](https://gno.land/r/nym-astro000/astrousd_beta/stability_pool) | `2338495` | `ACTIVE` |
| **L4** | `cdp_engine` | [`gno.land/r/nym-astro000/astrousd_beta/cdp_engine`](https://gno.land/r/nym-astro000/astrousd_beta/cdp_engine) | `2339671` | `ACTIVE` |
| **L4** | `psm` | [`gno.land/r/nym-astro000/astrousd_beta/psm`](https://gno.land/r/nym-astro000/astrousd_beta/psm) | `2338502` | `ACTIVE` |

> Full Mainnet addresses, tx hashes, gas metrics, and `vm/qeval` verification commands: [docs/MAINNET_DEPLOYMENT.md](docs/MAINNET_DEPLOYMENT.md) and [web/public/deployment-mainnet.json](web/public/deployment-mainnet.json).

### Gno.land Onyx Testnet (`onyx-1` — `ausd_v3/*`)

- **Namespace:** `g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x` (`ausd_v3`, all `11/11` packages & realms `ACTIVE` at heights `1850327–1850427`, including `mock_weth` & `mock_ibcusdc` for PoR circuit-breaker and Capped PSM testing).
- **RPC & Explorer:** `https://gnoland-testnet-rpc.itrocket.net:443` · [https://onyx.testnets.gno.land](https://onyx.testnets.gno.land)
- Full Onyx Testnet deployment manifest: [docs/ONYX_DEPLOYMENT.md](docs/ONYX_DEPLOYMENT.md) and [web/public/deployment-onyx.json](web/public/deployment-onyx.json).

> **GitHub-First Deployment Workflow:** All code, manifest, and documentation changes are committed and pushed to GitHub (`JustinX2016/AstroUSD`, `main` branch) before deploying to the VPS (`https://stable.astroteam.site`).

---

## Monorepo Layout

```text
AstroUSD/
├── README.md
├── docs/
│   ├── assets/                      # White & Royal Blue architecture, shield, flywheel & logo assets
│   ├── PLATFORM_WHITEPAPER.md       # Complete platform whitepaper & 7-section design guide
│   ├── TECHNICAL_SPEC.md            # On-chain, off-chain, SDK & UI technical specification
│   ├── RISK_AND_TOKENOMICS.md       # Per-branch risk params, peg mechanics & stress scenarios
│   ├── MAINNET_DEPLOYMENT.md        # Gno.land Mainnet (gnoland-1) active deployment record
│   ├── ONYX_DEPLOYMENT.md           # Gno.land Onyx Testnet (onyx-1) active deployment record
│   ├── MVP_IMPLEMENTATION_PLAN.md   # Architectural blueprint, Step 0 PoR guide & Phase 2/3 roadmap
│   ├── SECURITY_AUDIT_CHECKLIST.md  # 7 invariants, GNO-C/H/L defense matrix & fuzz/audit proofs
│   ├── SECURITY_AUDIT_2026-12-12.md # Pre-deploy security audit report & patch log
│   └── DORAHACKS_SUBMISSION.md      # DoraHacks BUIDL submission & walkthrough
├── gno/                             # Gno 0.9 pure packages (p/ausd/*) & realms (r/ausd/*)
├── offchain/                        # Pure Go stdlib (CGO_ENABLED=0): keeper, indexer, solvency, mathfuzz
├── sdk/ts/                          # @ausd/sdk (TypeScript, 0 runtime deps, Adena 1-popup atomic)
├── web/                             # White & Royal Blue React 19 + Vite + Adena dApp (6 pages, 4 locales)
└── scripts/                         # sync-deps.ps1, deploy-mainnet.ps1, deploy-onyx.ps1, deploy-por-v2-onyx.ps1, run-local.ps1, test-all.ps1
```

---

## Quick Start (Local Build & Test)

```powershell
# Run automated verification across all 4 stacks (Gno, Go + fuzz, @ausd/sdk, Web dApp)
powershell -ExecutionPolicy Bypass -File .\scripts\test-all.ps1

# Run Web dApp locally (defaults to Mainnet; switchable to Onyx or gnodev in top bar)
cd web
npm install
npm run dev
```

---

## Documentation Index

1. **[Platform Whitepaper & Design Guide (`docs/PLATFORM_WHITEPAPER.md`)](docs/PLATFORM_WHITEPAPER.md)** — Illustrated design guide: Astro DeFi Flywheel vision, 5 core stablecoin failure modes solved by aUSD, 5-layer DAG architecture, pure-integer O(1) math, `por_v2` circuit breaker, differential fuzzing/audit patch log, and competitive comparison.
2. **[Technical Specification (`docs/TECHNICAL_SPEC.md`)](docs/TECHNICAL_SPEC.md)** — Package/realm architecture, GnoVM function signatures, O(1) Stability Pool (`P/S/B/Epoch/Scale`) equations, `por_v2` & USDC Depeg guards, 7 protocol invariants, Go services, TypeScript SDK, and Web UI spec.
3. **[Risk Model & Tokenomics (`docs/RISK_AND_TOKENOMICS.md`)](docs/RISK_AND_TOKENOMICS.md)** — Risk parameters for `ugnot`, `wETH`, `wATOM`, and `ibcUSDC` PSM, two-way `$1.00` peg mechanisms, 4 quantitative stress tests, real yield split (`75% / 15% / 10%`), and bounded governance invariants.
4. **[Mainnet Deployment (`docs/MAINNET_DEPLOYMENT.md`)](docs/MAINNET_DEPLOYMENT.md)** — Gno.land Mainnet (`gnoland-1`, `nym-astro000/astrousd_beta/*`) active package/realm registry, heights, addresses, Beta parameters, and verification queries.
5. **[Onyx Testnet Deployment (`docs/ONYX_DEPLOYMENT.md`)](docs/ONYX_DEPLOYMENT.md)** — Gno.land Onyx Testnet (`onyx-1`, `ausd_v3/*`) active 11-module deployment record, addresses, and bootstrap commands.
6. **[Security Audit Checklist (`docs/SECURITY_AUDIT_CHECKLIST.md`)](docs/SECURITY_AUDIT_CHECKLIST.md)** — Mapping of all 7 invariants, carry-forward `GNO-C1..C5` / `GNO-H1..H6` / `GNO-L6` defenses, and regression test coverage.
7. **[Pre-Deploy Security Audit Report (`docs/SECURITY_AUDIT_2026-12-12.md`)](docs/SECURITY_AUDIT_2026-12-12.md)** — Pre-deployment audit findings and verified patches (`AUD-1` through `AUD-14` + fuzzing fixes).
8. **[MVP Implementation Plan (`docs/MVP_IMPLEMENTATION_PLAN.md`)](docs/MVP_IMPLEMENTATION_PLAN.md)** — Step 0 `por_v2` setup, cross-project code reuse map (`AstroOracle`, `AstroPerpetual`, `AstroLock`), milestone history, and Phase 2/3 roadmap.
9. **[DoraHacks BUIDL Submission (`docs/DORAHACKS_SUBMISSION.md`)](docs/DORAHACKS_SUBMISSION.md)** — Complete hackathon submission summary, verified 4-stack scorecard, live Mainnet & Onyx links, and protocol walkthrough.
10. **[Off-Chain Go Services (`offchain/README.md`)](offchain/README.md)** · **[TypeScript SDK (`sdk/ts/README.md`)](sdk/ts/README.md)** — Service flags, endpoints, and `@ausd/sdk` Adena 1-popup usage.
