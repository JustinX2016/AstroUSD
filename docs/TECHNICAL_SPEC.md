# Technical Specification — aUSD Stablecoin Protocol

> **Version:** v1.0-MVP-Spec  
> **Target Networks:** Gno.land Mainnet (`gnoland-1` · `nym-astro000/astrousd_beta/*`) & Onyx Testnet (`onyx-1` · `ausd_v3/*`)  
> **Scope:** Native `ugnot` CDP + Isolated Bridged Branches + Capped PSM + `por_v2` Bridge Circuit Breaker

---

## 1. Architecture Overview & Trust Model

### 1.1. GnoVM Design Principles
1. **Isolated Collateral Branches:** Each collateral type (`ugnot`, `wETH`, `wATOM`, and Phase 2 GnoSwap LP NFTs) maintains an independent `BranchConfig`, `BranchState`, `StabilityPool`, and `DebtCapAusd`. If a bridged asset experiences a custody shortfall, only that branch freezes or enters `TriggerBranchShutdown`, with **zero contagion to native `ugnot`**.
2. **User-Set Interest Rate Market (Liquity V2 Hybrid + Auto-Rate Delegate):** Borrowers choose their own `annualRateBps` when opening or adjusting vaults. `Redeem` processes vaults in **strictly ascending order of interest rate**. Passive users may delegate rate adjustments inside `[minRateBps, maxRateBps]` to a `RateDelegate` without granting withdrawal or borrowing authority.
3. **Zero Custom Bridge — Canonical Bridged Assets + `por_v2` Guard:** `aUSD` accepts standard `r/nt/grc20reg/v0` tokens from canonical bridges (such as Union ZK-IBC / `onbloc/gno-ibc`) and queries `r/astrooracle/por_v2` (`AssetType = "BRIDGED"`) as an automatic circuit breaker before bridged debt expansion or PSM minting.
4. **Immutable Custody & Minimized Governance:** No admin function can withdraw user vault collateral, Stability Pool funds, or PSM custody reserves. Admin transfers require two steps (`ProposeAdmin` -> `AcceptAdmin`), while a separate `Guardian` role is restricted to emergency pauses (`EmergencyPause`).
5. **GnoVM Storage Deposit Efficiency:** `CloseVault`, `LiquidateBatch`, and full `Redeem` purge all vault entries across `vaults`, `ownerVaults`, and `SortedVaultIndex` (`avl.Tree`) to minimize storage footprint and reclaim deposit costs.

### 1.2. Acyclic Package & Realm Dependency Graph (DAG)

Because GnoVM deployments (`gnokey maketx addpkg` -> `inert` activation) resolve imports sequentially, all on-chain code forms a strict one-way DAG:

```text
Level 0 (External Live Realms):
  gno.land/p/nt/{avl/v0, grc20/v0, ownable/v0, seqid/v0, ufmt/v0}
  gno.land/r/nt/grc20reg/v0
  gno.land/p/<astro_ns>/astrooracle/{types_v2, ringbuf_v2, verifier_v2, gnoswap_twap}
  gno.land/r/<astro_ns>/astrooracle/oracle_v2
  gno.land/r/<astro_ns>/astrooracle/por_v2

Level 1 (Pure Stateless Packages - gno/p/ausd/):
  p/ausd/fp       ──► types_v2 (U128/I128)
  p/ausd/types    ──► p/ausd/fp
  p/ausd/math     ──► p/ausd/fp, p/ausd/types

Level 2 (Core Token & Adapters - gno/r/ausd/):
  r/ausd/ausd            ──► grc20/v0, grc20reg/v0, p/ausd/{fp,types}
  r/ausd/oracle_adapter  ──► oracle_v2, gnoswap_twap, p/ausd/fp
  r/ausd/por_guard       ──► por_v2, r/ausd/oracle_adapter, p/ausd/fp
  r/ausd/mock_bridged    ──► grc20/v0, grc20reg/v0 (Onyx / local devnet only)

Level 3 (State & Accounting Pools):
  r/ausd/stability_pool  ──► r/ausd/ausd, p/ausd/{fp,types,math}

Level 4 (Orchestration Realms):
  r/ausd/cdp_engine      ──► r/ausd/{ausd, oracle_adapter, por_guard, stability_pool}, p/ausd/{fp,types,math}
  r/ausd/psm             ──► r/ausd/{ausd, oracle_adapter, por_guard}, p/ausd/{fp,types}
```

> **Cycle Prevention Note:** `stability_pool` authorizes `cdp_engine` via a stored `engineAddr` (`SetEngineAddress`) and verifies `cur.Previous().Address() == engineAddr` on `OffsetDebt` and `DistributeInterest`. During `LiquidateBatch`, `cdp_engine` pushes collateral directly to `stability_pool` (`banker` for `ugnot`, `Transfer` for GRC-20). Thus `stability_pool` **never imports `cdp_engine`**, keeping the DAG cycle-free.

### 1.3. Scaling Constants & Network Configuration

| Constant | Value | Meaning |
| :--- | :--- | :--- |
| `PriceScale` | `100_000_000` (`1e8`) | `oracle_v2` USD price precision |
| `UsdScale` | `100_000_000` (`1e8`) | Internal accounting USD valuation scale |
| `AusdScale` | `1_000_000` (`1e6`) | `1.000000 aUSD` (matches `AstroPerp` & `ugnot`) |
| `UgnotScale` | `1_000_000` (`1e6`) | `1.000000 GNOT` |
| `UsdToAusdFactor` | `100` (`1e8 / 1e6`) | Conversion factor between `Usd8` and 6-decimal `aUSD` |
| `AccScale` | `1_000_000_000_000_000_000` (`1e18`) | Interest index and Stability Pool `P`/`S`/`B` fixed-point scale |
| `ScaleFactor` | `1_000_000_000` (`1e9`) | Stability Pool `Scale` step when `P < 1e9` |
| `BpsScale` | `10_000` | `100.00% = 10000 bps` |
| `SecPerYear` | `31_536_000` | `365 * 86400` seconds |

#### Integrated Network Matrix

| Network | Chain ID | Namespace & Prefix | `oracle_v2` Realm | `por_v2` Realm |
| :--- | :--- | :--- | :--- | :--- |
| **Mainnet** | `gnoland-1` | `nym-astro000` / `astrousd_beta` *(Live)* | `gno.land/r/nym-astro000/astrooracle/oracle_v2` | `gno.land/r/nym-astro000/astrooracle/por_v2` |
| **Onyx Testnet** | `onyx-1` | `g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x` / `ausd_v3` *(Live)* | `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/oracle_v2` | `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/por_v2` |
| **Local Devnet** | `dev` | `astrousd` | `gno.land/r/astrooracle/oracle_v2` | `gno.land/r/astrooracle/por_v2` |

---

## 2. Pure Stateless Packages (`gno/p/ausd/`)

### 2.1. `p/ausd/fp` (128/192-bit Checked Fixed-Point Arithmetic)
Built atop `types_v2.U128` and `types_v2.I128` (`math/bits`, zero floats):
- `AddU64(a, b uint64) (uint64, bool)` and `SubU64(a, b uint64) (uint64, bool)` — enforced on all state balance mutations to prevent `uint64` overflow/underflow (`GNO-C1`).
- `MulDiv64Floor(a, b, d uint64) (uint64, bool)` and `MulDiv64Ceil(a, b, d uint64) (uint64, bool)`.
- `MulDivU128x64Floor(x types_v2.U128, mul, div uint64) (types_v2.U128, bool)` and `MulDivU128x64Ceil(...)` (192-bit intermediate precision).
- `NormalizeToScale(amount uint64, fromDec, toDec uint8, roundUp bool) (uint64, bool)` — normalizes collateral across arbitrary decimals (`6`, `8`, `18`...) to `UsdScale (1e8)` or `AccScale (1e18)` safely.
- `Usd8ToAusd6Floor(usd8 uint64) uint64` (`usd8 / 100`) and `Usd8ToAusd6Ceil(usd8 uint64) uint64` (`(usd8 + 99) / 100`).

### 2.2. `p/ausd/types` (Canonical Data Structures & Errors)

```go
package types

type BranchKind string

const (
	BranchNativeUgnot BranchKind = "NATIVE_UGNOT"
	BranchBridgedGRC20 BranchKind = "BRIDGED_GRC20"
	BranchLPNFTFuture BranchKind = "LP_NFT_FUTURE" // Reserved for Phase 2 GnoSwap CLMM
)

type BranchConfig struct {
	BranchID              string
	Kind                  BranchKind
	Symbol                string
	TokenRegistryKey      string // Empty for ugnot; grc20reg key for GRC-20 collateral
	CollateralDecimals    uint8  // 6 (ugnot/aUSDC), 8 (wETH/wBTC), 18...
	OracleFeedID          string // "GNOT/USD", "ETH/USD", "ATOM/USD"
	PoRReserveID          string // Empty for NATIVE_UGNOT; e.g. "WETH_BRIDGE" for BRIDGED_GRC20
	MCRBps                uint64 // e.g. 15000 (150%) for ugnot, 12500 (125%) for wETH
	CCRBps                uint64 // e.g. 18000 (180%)
	SCRBps                uint64 // Shutdown CR, e.g. 11500 (115%)
	MinDebtAusd           uint64 // Steady-state 100_000_000 (100 aUSD); Mainnet Beta: 2_000_000 (2 aUSDb)
	LiqGasReserveAusd     uint64 // Steady-state 10_000_000 (10 aUSD); Mainnet Beta: 500_000 (0.5 aUSDb)
	LiqSPBonusBps         uint64 // e.g. 500 (5.00%)
	LiqKeeperTipBps       uint64 // e.g. 50 (0.50%)
	MinRateBps            uint64 // 50 (0.50%/year)
	MaxRateBps            uint64 // 5000 (50.00%/year)
	RateCooldownSec       int64  // 604800 (7 days)
	DebtCapAusd           uint64 // Per-branch debt ceiling
	RedeemBaseHalfLifeSec int64  // 43200 (12 hours)
	MinRedeemFeeBps       uint64 // 50 (0.50%)
	MaxRedeemFeeBps       uint64 // 500 (5.00%)
	MintPaused            bool
	Shutdown              bool
}

type BranchState struct {
	TotalCollateral     uint64 // In CollateralDecimals
	TotalPrincipalDebt  uint64 // 1e6
	BorrowIndex         string // U128 (1e18 = 1.0), cumulative weighted borrow index
	LastAccrualTime     int64
	RedistCollPerDebt   string // U128 (L_Coll): cumulative redistributed collateral per debt unit
	RedistDebtPerDebt   string // U128 (L_Debt): cumulative redistributed debt per debt unit
	RedeemBaseRateBps   uint64 // Current redemption base rate (bps)
	LastRedeemTime      int64
	ShutdownPriceUsd8   uint64 // Frozen price when Shutdown == true
	ShutdownCollPerAusd string // Fixed collateral-per-aUSD shutdown payout ratio
}

type Vault struct {
	ID                 uint64
	BranchID           string
	Owner              address
	Collateral         uint64 // Native amount in CollateralDecimals
	PrincipalDebt      uint64 // Principal + settled interest as of LastInterestTime (1e6)
	LiqGasReserveAusd  uint64 // Liquidation gas reserve (1e6)
	AnnualRateBps      uint64 // Borrower-chosen annual rate (bps)
	LastInterestTime   int64
	LastRateChangeTime int64
	RedistCollSnapshot string // U128 snapshot of L_Coll
	RedistDebtSnapshot string // U128 snapshot of L_Debt
	Delegate           RateDelegateConfig
}

type RateDelegateConfig struct {
	Delegate   address
	MinRateBps uint64
	MaxRateBps uint64
	Enabled    bool
}

type SPDeposit struct {
	Depositor   address
	InitialAusd uint64 // 1e6
	SnapshotP   string // U128 (1e18 scale)
	SnapshotS   string // U128 (collateral per unit deposit * 1e18)
	SnapshotB   string // U128 (yield aUSD per unit P * 1e18)
	Epoch       uint64
	Scale       uint64
	UpdatedAt   int64
}

type PSMConfig struct {
	AssetID       string // e.g. "ibcUSDC"
	TokenRegKey   string
	TokenDecimals uint8
	OracleFeedID  string // "USDC/USD"
	PoRReserveID  string // "IBCUSDC_BRIDGE"
	MinFeedUsd8   uint64 // 98_500_000 ($0.985) - Depeg Guard
	FeeInBps      uint64 // 10 (0.10%)
	FeeOutBps     uint64 // 10 (0.10%)
	HardCapAusd   uint64 // Absolute ceiling (e.g. 250_000_000_000 = 250k aUSD)
	MaxSupplyBps  uint64 // Dynamic ceiling as % of supply (e.g. 2500 = 25%)
	PausedIn      bool
	PausedOut     bool
}
```

### 2.3. `p/ausd/math` (Core Equations & Rounding Rules)

**Golden Rounding Rule:** All computations determining **collateral value or user withdrawable rewards** round down (`Floor`); all computations determining **user debt, fees, or MCR checks** round up (`Ceil`).

1. **Collateral Valuation & Collateralization Ratio (`ICR`, `TCR`):**
   - Given `collAmount` (`collDec` decimals) and `priceUsd8` (`1e8`):
     $$\text{CollValueUsd8} = \left\lfloor \frac{\text{collAmount} \times \text{priceUsd8}}{10^{\text{collDec}}} \right\rfloor$$
   - Effective Vault Debt (principal + pending redistribution debt + elapsed interest from `LastInterestTime` to `now`):
     $$\text{AccruedInterest} = \left\lceil \frac{\text{PrincipalDebt} \times \text{AnnualRateBps} \times \Delta t}{\text{BpsScale} \times \text{SecPerYear}} \right\rceil$$
     $$\text{TotalDebtAusd} = \text{PrincipalDebt} + \text{PendingRedistDebt} + \text{AccruedInterest}$$
   - Individual Collateralization Ratio (`ICR` in `bps`, e.g., `15000 = 150%`):
     $$\text{ICR}_{bps} = \left\lfloor \frac{\text{CollValueUsd8} \times \text{BpsScale}}{\text{TotalDebtAusd} \times \text{UsdToAusdFactor}} \right\rfloor$$

2. **Anti-Spam 7-Day Upfront Rate-Change Fee:**
   - If `now - vault.LastRateChangeTime < branch.RateCooldownSec` (`7 days = 604800s`):
     $$\text{RateChangeFeeAusd} = \left\lceil \frac{\text{TotalDebtAusd} \times \text{newRateBps} \times 604800}{\text{BpsScale} \times \text{SecPerYear}} \right\rceil$$
   - After 7 days, the fee is `0`. Collected fees split `75% SP / 15% Protocol Reserve / 10% Ecosystem`.

3. **O(1) Stability Pool Math (`P`, `S`, `B`, `Epoch`, `Scale`):**
   Eliminates the `P -> 0` precision-underflow vulnerability observed in Liquity V2 (Feb 2025):
   - Per-branch pool state: `TotalDeposits` (`uint64`, `1e6`), `P` (`U128`, initial `1e18`), `Epoch` (`uint64`), `Scale` (`uint64`), `EpochScaleToS` (`(epoch, scale) -> U128`), `EpochScaleToB` (`(epoch, scale) -> U128`), and `LastCollError` / `LastYieldError` accumulators.
   - `OffsetDebt(debtToOffset, collToAdd)` (`debtToOffset <= TotalDeposits`):
     - When `debtToOffset == TotalDeposits` (100% pool depletion):
       - Credit final collateral gain `S[epoch][scale] += floor((collToAdd * P) / TotalDeposits)`.
       - Reset `TotalDeposits = 0`, `Epoch++`, `Scale = 0`, `P = 1e18`.
     - When `debtToOffset < TotalDeposits`:
       - `newCollPerUnit = floor((collToAdd * 1e18 + LastCollError) / TotalDeposits)`
       - `S[epoch][scale] += floor(newCollPerUnit * P / 1e18)`
       - `loss = ceil((debtToOffset * 1e18) / TotalDeposits)` (**strictly without `LastDebtError` refund** so virtual deposits can never over-distribute collateral).
       - `newProductFactor = 1e18 - loss`, `newP = floor(P * newProductFactor / 1e18)`.
       - **Scale Guard:** If `newP < 1e9` (`ScaleFactor`), increment `Scale++` and multiply `P = newP * 1e9` (max +2 bumps per offset); otherwise `P = newP`.
   - `DistributeInterest(yieldAusd)`:
     - When `TotalDeposits > 0`: `B[epoch][scale] += floor((yieldAusd * P) / TotalDeposits)`.
     - When `TotalDeposits == 0`: forwards `yieldAusd` to `ProtocolReserve` (prevents division by zero or stranded yield).
   - Depositor snapshot `(P_u, S_u, B_u, epoch_u, scale_u)` queries:
     - If `epoch_u < currentEpoch`: `CompoundedDeposit = 0`.
     - If `epoch_u == currentEpoch`:
       - `dScale = currentScale - scale_u`:
       - `dScale == 0`: `CompoundedDeposit = floor(InitialAusd * P / P_u)`.
       - `dScale == 1`: `CompoundedDeposit = floor(InitialAusd * P / (P_u * 1e9))`.
       - `dScale >= 2`: `CompoundedDeposit = 0`.
     - **Collateral & Yield Gains (2-scale summation):**
       $$\text{Gain} = \left\lfloor \frac{\text{InitialAusd} \times (S(e_u, s_u) - S_u)}{P_u} \right\rfloor + \left\lfloor \frac{\text{InitialAusd} \times S(e_u, s_u + 1)}{P_u \times 10^9} \right\rfloor$$
       *(Same formula applied to `B` for `YieldGainAusd`.)*

4. **Redemption Fee & Pure-Integer Exponential Decay:**
   - Base-rate decay over $\Delta t = \text{now} - \text{LastRedeemTime}$:
     $$\text{decayedBaseBps} = \text{RedeemBaseRateBps} \times \left(\frac{1}{2}\right)^{\Delta t / \text{RedeemBaseHalfLifeSec}}$$
     *(Evaluated using bit-shift `>> k` for whole half-lives `k = dt / halfLife` and a deterministic alternating integer Taylor expansion for `dt % halfLife` — zero floats.)*
   - Volume-based base-rate bump: $\Delta \text{base} = \left\lceil \frac{\text{redeemedAusd} \times 5000}{\text{BranchDebt}} \right\rceil$.
   - $\text{RedeemFeeBps} = \min(\text{MaxRedeemFeeBps}, \max(\text{MinRedeemFeeBps}, \text{MinRedeemFeeBps} + \text{newBaseBps}))$.

---

## 3. On-Chain Realms (`gno/r/ausd/`)

### 3.1. `r/ausd/ausd` — Canonical GRC-20 Stablecoin Realm
Implements Gno 0.9 `grc20` + `grc20reg`:
- Registers `Token, ledger = grc20.NewToken(name, symbol, 6, seqid.ID(0), cur)` (`Astro USD Beta / aUSDb` on `gnoland-1`, `Astro USD / aUSD` on `onyx-1`) with `RegistryKey = grc20reg.Register(cross(cur), Token, "")`.
- Governance state: `admin`, `pendingAdmin`, `guardian`, `minters map[address]bool` (`cdp_engine`, `psm`), `globalDebtCap uint64`, `mintPaused bool`.
- Entrypoints:
  - Standard GRC-20: `TotalSupply()`, `BalanceOf(owner)`, `Allowance(owner, spender)`, `Transfer(cur, to, amount)`, `Approve(cur, spender, amount)`, `TransferFrom(cur, from, to, amount)`, `GetRegistryKey()`.
  - Privileged Mint/Burn (`minters[cur.Previous().Address()] == true` only):
    - `Mint(cur realm, to address, amount int64)` — enforces `!mintPaused`, `amount > 0`, `TotalSupply() + amount <= int64(globalDebtCap)`.
    - `BurnFrom(cur realm, from address, amount int64)` — standard allowance-backed burn executed inside 1-popup Adena multi-message flows (`Approve` + realm call).
  - Governance: `SetMinter`, `SetGlobalDebtCap`, `SetMintPaused`, `ProposeAdmin`, `AcceptAdmin`, `Render(path)`.

### 3.2. `r/ausd/oracle_adapter` — Hardened `oracle_v2` Wrapper
Extends the security fixes from `AstroPerpetual` (`GNO-C4`, `GNO-M8b`) and closes `GNO-L6`:
- Hard checks:
  - `pd.Decimals == 8` (panics `ErrInvalidDecimals` otherwise — closes `GNO-L6`).
  - `pd.Price > 0`.
  - Calls `oracle_v2.VerifyAndUpdateIfNewer(cross(cur), feedID, packedObs, minTs, effAge)` (supports concurrent Pull-Oracle transactions within the same block).
  - Enforces **Deviation Guard** (`oracle_v2.EffectiveMaxDeviationBps` / `MaxDevOverrideBps`) whenever `pd.RoundID == 0` or stateless verification runs.
  - Supports `BindExternalTWAP(cur, feedID, reader, windowSec, maxDevBps)` using `p/astrooracle/gnoswap_twap`.
  - **Oracle Safe Mode:** If `oracle_v2` becomes stale or paused, debt expansion (`OpenVault`, `Mint`, `WithdrawCollateral`, `PSM SwapIn`) locks automatically while **`Repay`, `AddCollateral`, and full `CloseVault` remain open** using `LastGoodPrice`.

### 3.3. `r/ausd/por_guard` — Bridge Solvency & USDC Depeg Circuit Breaker
Queries `r/<ns>/astrooracle/por_v2`:
- **Mandatory `por_v2` Semantic Rule:** Because `cdp_engine` and `psm` only accept bridged GRC-20 tokens that **already exist on Gno.land** without minting bridge liabilities, `por_guard.AssertBridgeHealthy(reserveID)` **always invokes `por_v2.AssertMintAllowed(reserveID, 0)`**, verifying all 5 checks: configured reserve, `!ManualPaused`, `!AutoPaused` (`BackingRatioBps >= MinBackingBps`, i.e., `>= 100%`), attestation freshness `<= MaxAgeSec`, and cap compliance.
- **USDC Depeg Guard:** `CheckPSMCollateralPrice(cur, feedID, packedObs, minUsd8)` validates `USDC/USD` via `oracle_adapter.VerifyLatestOrNewer`; if `` `pd.Price < minUsd8` `` (default `` `$0.985` `` / `98_500_000`), it panics `ErrStablecoinDepegged` and emits `PSMDepegGuardTripped` — blocking `SwapInToAUSD` while keeping `SwapOutFromAUSD` open.

### 3.4. `r/ausd/stability_pool` — Isolated Per-Branch Yield & Liquidation Buffer
- **State:** `pools` (`branchID -> *BranchSPState`) and `deposits` (`branchID + ":" + user -> *types.SPDeposit`), plus `CurrentEpochDepositors` and `ActiveDepositors` counters (`GNO-H4`).
- **User Entrypoints:** `Deposit`, `Withdraw`, `ClaimGains`, `CompoundYield` (enforcing `MinDepositAusd = 10_000_000` / `10 aUSD` anti-inflation minimum and `sweepEmptyPool()` on zero-deposit drain).
- **Engine-Only Entrypoints (`cur.Previous().Address() == engineAddr`):** `OffsetDebt`, `DistributeInterest`.
- **Views & Invariants:** `GetDepositorPosition`, `ExportPoolJSON`, `GetDepositorPositionJSON`, `CheckInvariants()`, `Render(path)`.

### 3.5. `r/ausd/cdp_engine` — Core Vault, Liquidation & Redemption Engine
- **Storage (`avl.Tree`):** `branches`, `vaults`, `ownerVaults`, and per-branch `SortedVaultIndex` keyed by fixed-width `"%06d:%020d"` (`AnnualRateBps:VaultID`) for `O(log N + k)` redemption scans.
- **Entrypoints:**
  - `RegisterBranch` / `RegisterBranchParams` *(Admin only)*
  - `OpenVaultUgnot(cur, mintAusd, annualRateBps, packedObs)` — enforces `cur.Previous().IsUserCall()` before reading `banker.OriginSend()`.
  - `OpenVaultGRC20(cur, branchID, collAmount, mintAusd, annualRateBps, packedObs)` — enforces `por_guard.AssertBridgeHealthy` first and measures pre/post `TransferFrom` balance deltas.
  - `AdjustVault(cur, vaultID, addColl, withdrawColl, mintAusd, repayAusd, newRateBps, isUgnot, packedObs)` — settles interest (`75/15/10`) and redistribution first; enforces `inCooldownFee` under debt-expansion checks; updates `SortedVaultIndex` on rate change.
  - `CloseVault(cur, vaultID, packedObs)` — settles net debt (`TotalDebt - LiqGasReserve`), refunds 100% collateral, and deletes nodes from all 3 AVL trees.
  - `SetRateDelegate` / `UpdateDelegatedRate` — strictly non-custodial delegation outside the 7-day cooldown.
  - `LiquidateBatch(cur, branchID, vaultIDsCSV_or_slice, packedObs)` — permissionless 3-tier liquidation (`SP -> Redistribution -> Reserve`).
  - `Redeem(cur, branchID, ausdAmount, maxFeeBps, maxIterations, packedObs)` — ascending-rate redemption queue.
  - `TriggerBranchShutdown` / `RedeemFromShutdownBranch` — permissionless emergency unwind when `BranchTCR < SCR` or bridge PoR fails.
  - **Phase 2 Hook:** `CollateralPositionAdapter`, `RegisterPositionAdapter`, `HarvestAndRepay`.

### 3.6. `r/ausd/psm` — 4-Gate Capped Peg Stability Module
- `ConfigureAsset` / `ConfigureAssetParams` *(Admin only)*
- `SwapInToAUSD(cur, assetID, amountIn, minAusdOut, packedFeedObs)`: enforces `!paused && !cfg.PausedIn`, `por_guard.AssertBridgeHealthy`, `por_guard.CheckPSMCollateralPrice` (`` `>= $0.985` ``), and `minted + gross <= min(HardCapAusd, totalSupply * MaxSupplyBps / 10000)`.
- `SwapOutFromAUSD(cur, assetID, ausdIn, minAssetOut)`: intentionally remains open during depegs/bridge pauses (unless globally paused) so holders can exit custody.
- `SweepFees`: withdraws `accruedFeesAusd` only, preserving 100% custody solvency.

### 3.7. `r/ausd/mock_bridged` *(Onyx Testnet & Local Devnet Only)*
`mock_weth` (8 decimals) and `mock_ibcusdc` (6 decimals) registered on `grc20reg` with faucet cooldowns for testing bridged PoR and PSM flows on `onyx-1`. Excluded from `gnoland-1` Mainnet.

---

## 4. Seven Core Security Invariants & Threat Model

`CheckInvariants()` enforces across tests, filetests, and live off-chain monitoring:
1. **Supply-to-Debt Accounting Parity:** `ausd.TotalSupply()` reconciles cleanly against branch debt, PSM mints, SP unclaimed yield, and reserves.
2. **Physical Bank & GRC-20 Custody Solvency:** On-chain `banker` and `grc20reg` balances always cover accounted collateral, SP deposits/yield, and PSM custody.
3. **Absolute Branch Isolation:** Zero cross-branch SP leakage or shutdown contagion.
4. **O(1) Stability Pool Precision Safety:** `1e9 <= P <= 1e18` whenever `TotalDeposits > 0`, with conservative rounding and fail-closed checks.
5. **Oracle Manipulation & Flash-Loan Resistance:** Enforced `Decimals == 8`, `VerifyAndUpdateIfNewer`, `RoundID == 0` deviation guard, and Fair-Price LP valuation.
6. **`OriginSend` Anti-Spoofing:** Strict `cur.Previous().IsUserCall()` before reading `banker.OriginSend()`.
7. **No Admin Custody Backdoors:** 2-step admin handoff, separated `Guardian` pause-only role, and zero admin custody withdrawal paths.

---

## 5. Off-Chain Stack, TypeScript SDK & Web dApp

### 5.1. Pure-Go Off-Chain Services (`offchain/` — `CGO_ENABLED=0`, 0 External Modules)
- **`ausd-keeper`:** Watches paginated vaults and live `AstroOracle` feeds, submits `LiquidateBatch` for undercollateralized vaults (`< MCR`), and operates the non-custodial **Auto-Rate Delegate** keeper.
- **`ausd-indexer`:** Indexes `BlockEvents` with strict `ev.PkgPath` anti-spoofing filters and serves `/branches`, `/vaults`, `/rate-curve`, `/sp`, `/psm`, `/por`, `/solvency`, `/events`, `/health`, and `/metrics`.
- **`ausd-solvency`:** Runs periodic `ExportSolvencyStatelessJSON` + `CheckInvariants()` checks and publishes Prometheus PoR/SCR alerts.
- **`pkg/mathfuzz`:** 13 Go fuzz targets verifying bit-exact parity with `p/ausd/{fp,math}`.

### 5.2. TypeScript SDK (`sdk/ts` — `@ausd/sdk`)
- Zero runtime dependencies; connects directly to `AstroOracle` Pull API + `por_v2`, constructs atomic **1-popup Adena multi-message transactions** (`Approve` + realm call), and provides typed `vm/qeval` decoders for Mainnet (`gnoland-1`), Onyx (`onyx-1`), and local `gnodev`.

### 5.3. Institutional Web dApp (`web/` — React 19 + TypeScript + Vite + Adena)
Live at [https://stable.astroteam.site/](https://stable.astroteam.site/) (defaulting to Mainnet `gnoland-1` with network toggle to `onyx-1` / `gnodev`, `EN/VI/ZH/TR` localization, and a 4-step illustrated User Guide):
1. **Overview:** Protocol metrics, live telemetry, and 4-step quick-start guide.
2. **Vaults:** Collateral deposits (`GNOT`, `wETH` on Onyx/Phase 2), real-time **Redemption Risk Bar**, **Auto-Rate Delegate**, and 1-popup Adena signing.
3. **Stability Pool:** Real-yield APR (`75%` borrow interest + liquidation discounts), deposits/withdrawals, reward claims, and yield compounding.
4. **Redeem & Capped PSM:** Peg-arbitrage quote comparison and live 4-gate safety indicators (`` `USDC >= $0.985` ``, `<= 25%` supply cap, PoR status, hard cap).
5. **PoR & Solvency Monitor:** Live `por_v2` bridge backing status, per-realm `CheckInvariants()` verification matrix, collateral composition, and ecosystem link to **AstroPerp**.
6. **Platform Docs:** Embedded documentation and network deployment explorer links.
