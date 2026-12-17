# Risk Model, Peg Mechanics & Tokenomics — aUSD

This document defines the baseline risk parameters, two-way `$1.00` peg mechanisms, real-yield cashflow distribution, and system behavior across 4 quantitative stress-test scenarios for the **aUSD** protocol on `gnoland-1` and `onyx-1`.

---

## 1. Per-Branch Collateral Risk Parameters

### 1.1. Isolated Collateral Branches (`r/ausd/cdp_engine`)

| Parameter | Branch 1: Native `ugnot` *(Live)* | Branch 2: Bridged `wETH` *(Testnet / Union IBC)* | Branch 3: Bridged `wATOM` *(Phase 2)* | Branch 4: GnoSwap `GNOT/aUSD` LP NFT *(Phase 2)* |
| :--- | :---: | :---: | :---: | :---: |
| **Branch Kind (`BranchKind`)** | `NATIVE_UGNOT` | `BRIDGED_GRC20` | `BRIDGED_GRC20` | `LP_NFT_FUTURE` |
| **Oracle Feed (`oracle_v2`)** | `GNOT/USD` | `ETH/USD` | `ATOM/USD` | `GNOT/USD` *(Fair-Price)* |
| **PoR Guard (`por_v2`)** | None required *(Native L1)* | `WETH_BRIDGE` (`MinBacking >= 100%`) | `WATOM_BRIDGE` (`MinBacking >= 100%`) | Pair-asset reserve check |
| **MCR (Liquidation Threshold)** | `150%` (`15000 bps`) | `125%` (`12500 bps`) | `140%` (`14000 bps`) | `135%` (`13500 bps`) |
| **CCR (Recovery Threshold)** | `180%` (`18000 bps`) | `150%` (`15000 bps`) | `165%` (`16500 bps`) | `160%` (`16000 bps`) |
| **SCR (Branch Shutdown Threshold)** | `115%` (`11500 bps`) | `110%` (`11000 bps`) | `112%` (`11200 bps`) | `115%` (`11500 bps`) |
| **Minimum Debt (`MinDebtAusd`)** | `100 aUSD` *(Mainnet Beta: `2 aUSDb`)* | `100 aUSD` | `100 aUSD` | `250 aUSD` |
| **Liquidation Gas Reserve (`LiqGasReserve`)** | `10 aUSD` *(Mainnet Beta: `0.5 aUSDb`)* | `10 aUSD` | `10 aUSD` | `15 aUSD` |
| **Liquidation Bonus (SP / Keeper)** | `5.0%` / `0.5%` | `4.5%` / `0.5%` | `5.0%` / `0.5%` | `6.0%` / `1.0%` |
| **Annual Interest Rate Range** | `0.50% – 50.00%` | `0.50% – 50.00%` | `0.50% – 50.00%` | `0.50% – 50.00%` *(auto-repaid via swap fees)* |
| **Rate-Change Cooldown** | `7 days` (`604800s`) | `7 days` (`604800s`) | `7 days` (`604800s`) | `7 days` (`604800s`) |
| **Branch Debt Cap (`DebtCapAusd`)** | `500,000 aUSD` *(initial cap)* | `500,000 aUSD` | `300,000 aUSD` | `250,000 aUSD` |

> **Why `ugnot` launches with `MCR = 150%` and Beta minimums (`2 aUSDb` / `0.5 aUSDb`):** In the early stages of `gnoland-1`, `GNOT` has thinner secondary-market depth than global majors such as `ETH` or `BTC`. A `150%` MCR (and `180%` CCR) gives the `ugnot` Stability Pool a wide `50%` buffer to absorb liquidations before bad debt can form, while Mainnet Beta (`astrousd_beta`) sets `MinDebt = 2 aUSDb` and `LiqGasReserve = 0.5 aUSDb` to make community testing accessible before raising thresholds to steady-state values (`100 aUSD` / `10 aUSD`).

### 1.2. Capped PSM Parameters (`r/ausd/psm`)

| Parameter | Baseline Value (`ibcUSDC`) | Protective Mechanism |
| :--- | :---: | :--- |
| **Oracle Feed & PoR Reserve** | `USDC/USD` + `IBCUSDC_BRIDGE` | Must satisfy both `oracle_v2` and `por_v2` simultaneously |
| **Depeg Guard (`MinFeedUsd8`)** | `98_500_000` (`` `$0.985` ``) | If `USDC/USD < $0.985`, locks `SwapInToAUSD` while keeping `SwapOutFromAUSD` open |
| **Swap In / Swap Out Fee** | `0.10%` (`10 bps`) / `0.10%` (`10 bps`) | Configurable outflow fee to manage buffer liquidity |
| **Absolute Hard Cap (`HardCapAusd`)** | `250,000 aUSD` *(Launch)* | Prevents centralized-custodian concentration |
| **Dynamic Supply Cap (`MaxSupplyBps`)** | `2500 bps` (`25%` of total `aUSD` supply) | Ensures `aUSD` stays at least `75%` backed by decentralized/overcollateralized assets |

---

## 2. Two-Way `$1.00` Peg Mechanisms

`aUSD` does not rely on unbacked algorithmic minting; instead, it combines **3 market-driven feedback loops**:

### 2.1. Lower-Bound Floor Defense (`` `aUSD < $1.00` ``)
When `aUSD` trades at `` `$0.988` `` on GnoSwap:
1. **Redemption Arbitrage (Hard Floor):** Arbitrageurs buy `aUSD` at `` `$0.988` ``, call `cdp_engine.Redeem()` with the `0.50%` minimum fee (effective cost `` `$0.993` ``), and receive `` `$1.00` `` worth of `GNOT` or `wETH` — capturing an immediate `~0.7%` profit while **burning excess `aUSD` supply**.
2. **PSM Outflow (When `ibcUSDC` custody is present):** Swap `` `1 aUSD -> 0.999 ibcUSDC` `` at zero slippage.
3. **Interest-Rate -> Stability Pool Flywheel:** `Redeem` retires debt from the lowest-interest vaults first, prompting borrowers to raise their rates to move back in the queue. Higher borrow rates immediately boost **Stability Pool APR**, attracting outside buyers to purchase `aUSD` on DEXs and deposit it into the pool — pushing `aUSD` back toward `` `$1.00` ``.

### 2.2. Upper-Bound Ceiling Defense (`` `aUSD > $1.00` ``)
When `aUSD` trades at `` `$1.012` `` on GnoSwap (for example, during high margin demand on `AstroPerp`):
1. **Borrow & Sell Arbitrage:** `GNOT` / `wETH` holders open vaults at low interest rates (e.g., `1%–2%`), mint `aUSD` at `` `$1.00` `` parity, and sell it on GnoSwap for `` `$1.012` ``.
2. **PSM Inflow (Within the `25%` Cap):** Users deposit `1 ibcUSDC`, mint `0.999 aUSD`, and sell into the premium — pinning the upper ceiling near `` `$1.001` `` whenever PSM mint room is available.

---

## 3. Real-Yield Cashflow Allocation & Sustainability

The protocol **never prints inflationary governance tokens** to subsidize liquidity:

```text
100% Borrow Interest (paid in aUSD by vault borrowers) + Early Rate-Change Cooldown Fees
  ├── 75% ──► Stability Pool Depositors (streamed O(1) via factor B)
  ├── 15% ──► Protocol Reserve / Bad-Debt Insurance Fund (1:1 emergency deficit buffer)
  └── 10% ──► Oracle & Ecosystem Treasury (funds AstroOracle fee_escrow + keeper operations)

100% Redemption Fee + 100% PSM Swap Fee
  └── 100% ─► Protocol Reserve (strengthens systemic bad-debt buffer)
```

- **Liquidation Keeper Incentives:** Keepers earn `LiqGasReserve` (`10 aUSD` steady-state; `0.5 aUSDb` in Mainnet Beta) plus `LiqKeeperTipBps` (`0.5%` of liquidated collateral), sustaining permissionless `ausd-keeper` bots even during network fee spikes.

---

## 4. Analysis of 4 Quantitative Stress-Test Scenarios

### Scenario 1: `GNOT` Price Crashes `-50%` Within Hours
- **Tier 1 Response (Stability Pool):** Vaults falling below `ICR < 150%` are batched by `ausd-keeper` into `LiquidateBatch`. `stability_pool` burns `aUSD` to cancel debt and credits discounted `GNOT` (`+5%` bonus) to depositors in O(1) via `(P, S)`.
- **Tier 2 Response (Scale/Epoch Guard & Redistribution):** If large offsets drive `P < 1e9`, the `Scale` factor increments to prevent integer underflow; if the pool is `100%` depleted, `Epoch++` triggers and remaining debt shifts automatically via **Debt Redistribution** (`L_Coll`, `L_Debt`) to healthy vaults **within the `ugnot` branch only** (leaving `wETH` untouched).
- **Tier 3 Response (Branch Shutdown):** If `ugnot` branch `TCR` drops below `SCR = 115%`, anyone may invoke `TriggerBranchShutdown` to freeze the price and enable proportional `RedeemFromShutdownBranch` claims for `aUSD` holders.

### Scenario 2: `wETH` Bridge Hack on Source Chain (Reserves Drop to `92%`)
- **`por_v2` Response:** M-of-N Ed25519 signers submit `UpdateReservePacked("WETH_BRIDGE", ...)` reporting `BackingRatioBps = 9200 < MinBackingBps (10000)`. `por_v2` automatically trips `AutoPaused = true` and emits `PoRCircuitBreakerTripped`.
- **`aUSD` Protocol Response:**
  - `r/ausd/por_guard` immediately blocks any `OpenVaultGRC20` or debt-expanding/collateral-withdrawing `AdjustVault` on `"weth"` — stopping attackers from using underbacked `wETH` to mint `aUSD`.
  - **Zero Contagion:** The native `"ugnot"` branch and unaffected markets continue operating **100% normally**.
  - If bridge reserves are not restored after a grace period, governance can trigger isolated shutdown/unwind solely for `"weth"`.

### Scenario 3: `USDC` Depegs to `` `$0.95` `` (SVB 2023 Playbook)
- **`por_guard` + `psm` Response:**
  - Once `USDC/USD` on `AstroOracle` drops below `` `$0.985` `` (`MinFeedUsd8 = 98_500_000`), `CheckPSMCollateralPrice` panics `ErrStablecoinDepegged` and emits `PSMDepegGuardTripped` on any `SwapInToAUSD` attempt.
  - **Outcome:** Attackers cannot deposit `` `$0.95` `` `USDC` to extract `` `1.00 aUSD` ``. Meanwhile, `SwapOutFromAUSD` remains open for voluntary exits while `aUSD` remains overcollateralized by `ugnot` and `wETH`.

### Scenario 4: `aUSD` Drops to `` `$0.97` `` on GnoSwap During Local Selling
- **Protocol Response:**
  1. Arbitrageurs buy `aUSD` at `` `$0.97` `` and call `Redeem()` to receive `` `$0.995` `` of collateral (`+2.5%` instant profit), burning excess `aUSD`.
  2. `RedeemBaseRateBps` rises with redeemed volume to throttle panic exits, then decays purely in integers with a `12-hour` half-life once market pressure subsides.
  3. Low-rate borrowers near the front of the queue raise their annual interest rates (manually or via `ausd-keeper` `RateDelegate`), spiking Stability Pool APR and drawing fresh spot demand for `aUSD`.

---

## 5. Bounded Governance Invariants

To protect users against centralized governance capture, core limits are hardcoded in `p/ausd/types` (`BranchConfig.Validate` & `PSMConfig.Validate`):
- Even `Admin` (designed for 2-step handoff via `ProposeAdmin -> AcceptAdmin` to `GovDAO` / Multisig) **cannot**:
  - Set `MCR < 110%` or `SCR >= MCR`.
  - Set `RateCooldownSec > 14 days`.
  - Set `PSM MaxSupplyBps > 50%` (`5000 bps`).
  - Withdraw user collateral, Stability Pool deposits, or PSM custody balances (`SweepFees` only touches accrued PSM fees, never backing custody).
