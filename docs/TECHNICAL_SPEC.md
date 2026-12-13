# Đặc tả Kỹ thuật Chi tiết — Giao thức Stablecoin aUSD

> **Phiên bản:** v1.0-MVP-Spec  
> **Mạng mục tiêu:** Gno.land Onyx Testnet (`onyx-1`) & Mainnet (`gnoland-1`)  
> **Phạm vi:** Native `ugnot` CDP + Isolated Bridged Branches + Capped PSM + `por_v2` Bridge Circuit Breaker

---

## 1. Tổng quan Kiến trúc & Mô hình Tin cậy

### 1.1. Nguyên tắc thiết kế trên GnoVM
1. **Cô lập rủi ro theo từng nhánh (Isolated Collateral Branches):** Mỗi loại tài sản thế chấp (`ugnot`, `wETH`, `wATOM`, tương lai là GnoSwap LP NFT) có `BranchConfig`, `BranchState`, `StabilityPool` và trần nợ (`DebtCapAusd`) riêng biệt. Nếu một tài sản bridge gặp sự cố custody, nhánh đó bị đóng băng hoặc kích hoạt `TriggerBranchShutdown` mà **không lây lan sang nhánh `ugnot`**.
2. **Thị trường lãi suất tự chủ (Liquity V2 Hybrid + Auto-Rate Delegate):** Người vay tự chọn lãi suất năm (`annualRateBps`) khi mở/điều chỉnh Vault. Khi có lệnh `Redeem`, hệ thống quét các Vault theo **thứ tự lãi suất tăng dần** từ thấp đến cao. Người dùng phổ thông có thể ủy quyền cho `RateDelegate` tự điều chỉnh lãi suất trong khung `[minRateBps, maxRateBps]` mà không trao quyền rút tài sản hay vay thêm.
3. **Không tự xây Custom Bridge — Dùng tài sản Canonical Bridge + `por_v2` Guard:** `aUSD` nhận token GRC-20 chuẩn `r/nt/grc20reg/v0` từ các cầu nối chính thống (như Union ZK-IBC / `onbloc/gno-ibc`) và sử dụng `r/astrooracle/por_v2` (`AssetType = "BRIDGED"`) làm mạch ngắt tự động trước khi mint hoặc cho phép nạp vào PSM.
4. **Hợp đồng Bất biến & Quản trị Tối thiểu (Governance-Minimized):** Không tồn tại bất kỳ hàm admin nào cho phép rút tài sản thế chấp của người dùng hoặc tài sản trong Stability Pool. Quyền Admin áp dụng chuyển giao 2 bước (`ProposeAdmin` -> `AcceptAdmin`) và tách riêng quyền `Guardian` chỉ được phép tạm dừng khẩn cấp (`EmergencyPause`).
5. **Tối ưu Storage Deposit trên GnoVM:** Mọi Vault đã đóng (`CloseVault`) đều xóa hoàn toàn node khỏi `avl.Tree` (kể cả chỉ mục lãi suất) để thu hồi storage deposit và giữ kích thước cây tra cứu gọn nhẹ.

### 1.2. Đồ thị phụ thuộc Package & Realm (DAG — Không vòng lặp)

Trong môi trường triển khai tuần tự của GnoVM (`gnokey maketx addpkg` + khối `inert` kích hoạt `m_enable_pkg`), đồ thị import bắt buộc phải là DAG một chiều:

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
  r/ausd/mock_bridged    ──► grc20/v0, grc20reg/v0 (Onyx testnet only)

Level 3 (State & Accounting Pools):
  r/ausd/stability_pool  ──► r/ausd/ausd, p/ausd/{fp,types,math}

Level 4 (Orchestration Realms):
  r/ausd/cdp_engine      ──► r/ausd/{ausd, oracle_adapter, por_guard, stability_pool}, p/ausd/{fp,types,math}
  r/ausd/psm             ──► r/ausd/{ausd, oracle_adapter, por_guard}, p/ausd/{fp,types}
```

> **Lưu ý kiểm soát vòng lặp:** `stability_pool` chỉ gọi `cdp_engine` qua giao diện cấu hình địa chỉ `engineAddr` (`SetEngineAddress`) hoặc chỉ nhận lời gọi `OffsetDebt` / `DistributeInterest` từ `cdp_engine` (`cur.Previous().Address() == engineAddr`). Khi cần hoàn trả `ugnot` hoặc GRC-20 thanh lý cho người gửi Stability Pool, `cdp_engine` chuyển trực tiếp tài sản thế chấp sang `stability_pool` (`banker` với `ugnot`, `Transfer` với GRC-20) ngay trong giao dịch `LiquidateBatch`. Do đó `stability_pool` **không cần import `cdp_engine`**, đảm bảo DAG tuyệt đối sạch.

### 1.3. Chuẩn độ chính xác & Cấu hình Mạng

| Hằng số | Giá trị | Ý nghĩa |
| :--- | :--- | :--- |
| `PriceScale` | `100_000_000` (`1e8`) | Chuẩn giá USD từ `oracle_v2` |
| `UsdScale` | `100_000_000` (`1e8`) | Giá trị USD kế toán nội bộ |
| `AusdScale` | `1_000_000` (`1e6`) | `1.000000 aUSD` (khớp với `AstroPerp` & `ugnot`) |
| `UgnotScale` | `1_000_000` (`1e6`) | `1.000000 GNOT` |
| `UsdToAusdFactor` | `100` (`1e8 / 1e6`) | Hệ số quy đổi giữa `Usd8` và `aUSD 6 dec` |
| `AccScale` | `1_000_000_000_000_000_000` (`1e18`) | Chỉ số lãi vay tích lũy & hệ số `P`/`S`/`B` của Stability Pool |
| `ScaleFactor` | `1_000_000_000` (`1e9`) | Bước nâng `Scale` khi `P < 1e9` trong Stability Pool |
| `BpsScale` | `10_000` | `100.00% = 10000 bps` |
| `SecPerYear` | `31_536_000` | `365 * 86400` giây |

#### Bảng cấu hình mạng tích hợp

| Mạng | Chain ID | Namespace mặc định | `oracle_v2` Realm | `por_v2` Realm |
| :--- | :--- | :--- | :--- | :--- |
| **Onyx Testnet** | `onyx-1` | `g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x` | `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/oracle_v2` | `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/por_v2` *(cần deploy Step 0)* |
| **Mainnet** | `gnoland-1` | `nym-astro000` | `gno.land/r/nym-astro000/astrooracle/oracle_v2` | `gno.land/r/nym-astro000/astrooracle/por_v2` *(đã deploy)* |
| **Local Devnet** | `dev` | `astrousd` | `gno.land/r/astrooracle/oracle_v2` | `gno.land/r/astrooracle/por_v2` |

---

## 2. Đặc tả Pure Stateless Packages (`gno/p/ausd/`)

### 2.1. `p/ausd/fp` (128/192-bit Safe Fixed-Point Arithmetic)
Kế thừa trực tiếp từ `p/astroperp/fp` trên nền `types_v2.U128` và `types_v2.I128` (`math/bits`, zero float):
- `AddU64(a, b uint64) (uint64, bool)` và `SubU64(a, b uint64) (uint64, bool)` — bắt buộc dùng cho mọi phép cộng/trừ số dư để chống overflow/underflow (`GNO-C1`).
- `MulDiv64Floor(a, b, d uint64) (uint64, bool)` và `MulDiv64Ceil(a, b, d uint64) (uint64, bool)`.
- `MulDivU128x64Floor(x types_v2.U128, mul, div uint64) (types_v2.U128, bool)` và `MulDivU128x64Ceil(...)` (trung gian 192-bit).
- `NormalizeToScale(amount uint64, fromDec, toDec uint8, roundUp bool) (uint64, bool)` — chuẩn hóa mọi tài sản thế chấp có `CollateralDecimals` tùy ý (`6`, `8`, `18`...) về `UsdScale (1e8)` hoặc `AccScale (1e18)` không mất độ chính xác.
- `Usd8ToAusd6Floor(usd8 uint64) uint64` (`usd8 / 100`) và `Usd8ToAusd6Ceil(usd8 uint64) uint64` (`(usd8 + 99) / 100`).

### 2.2. `p/ausd/types` (Canonical Data Structures & Errors)

```go
package types

type BranchKind string

const (
	BranchNativeUgnot BranchKind = "NATIVE_UGNOT"
	BranchBridgedGRC20 BranchKind = "BRIDGED_GRC20"
	BranchLPNFTFuture BranchKind = "LP_NFT_FUTURE" // Reserved cho Phase 2 GnoSwap CLMM
)

type BranchConfig struct {
	BranchID              string
	Kind                  BranchKind
	Symbol                string
	TokenRegistryKey      string // Rỗng với ugnot; grc20reg key với GRC-20
	CollateralDecimals    uint8  // 6 (ugnot/aUSDC), 8 (wBTC), 18 (wETH)...
	OracleFeedID          string // "GNOT/USD", "ETH/USD", "ATOM/USD"
	PoRReserveID          string // Rỗng với NATIVE_UGNOT; e.g. "WETH_BRIDGE" với BRIDGED_GRC20
	MCRBps                uint64 // e.g. 15000 (150%) cho ugnot, 12500 (125%) cho wETH
	CCRBps                uint64 // e.g. 18000 (180%)
	SCRBps                uint64 // Shutdown CR, e.g. 11500 (115%)
	MinDebtAusd           uint64 // 100_000_000 (100 aUSD)
	LiqGasReserveAusd     uint64 // 10_000_000 (10 aUSD)
	LiqSPBonusBps         uint64 // e.g. 500 (5.00%)
	LiqKeeperTipBps       uint64 // e.g. 50 (0.50%)
	MinRateBps            uint64 // 50 (0.50%/năm)
	MaxRateBps            uint64 // 5000 (50.00%/năm)
	RateCooldownSec       int64  // 604800 (7 ngày)
	DebtCapAusd           uint64 // Trần nợ tối đa cho riêng branch này
	RedeemBaseHalfLifeSec int64  // 43200 (12 giờ)
	MinRedeemFeeBps       uint64 // 50 (0.50%)
	MaxRedeemFeeBps       uint64 // 500 (5.00%)
	MintPaused            bool
	Shutdown              bool
}

type BranchState struct {
	TotalCollateral     uint64 // Theo CollateralDecimals
	TotalPrincipalDebt  uint64 // 1e6
	BorrowIndex         string // U128 (1e18 = 1.0), tăng liên tục theo tổng lãi tích lũy bình quân gia quyền
	LastAccrualTime     int64
	RedistCollPerDebt   string // U128 (L_Coll): tích lũy collateral phân bổ lại trên 1 đơn vị debt
	RedistDebtPerDebt   string // U128 (L_Debt): tích lũy nợ phân bổ lại trên 1 đơn vị debt
	RedeemBaseRateBps   uint64 // Base rate hiện tại (bps)
	LastRedeemTime      int64
	ShutdownPriceUsd8   uint64 // Giá đóng băng khi Shutdown = true
	ShutdownCollPerAusd string // Tỷ lệ chia collateral cố định khi Shutdown
}

type Vault struct {
	ID                 uint64
	BranchID           string
	Owner              address
	Collateral         uint64 // Nguyên gốc theo CollateralDecimals
	PrincipalDebt      uint64 // Gốc nợ + lãi đã chốt lần tương tác cuối (1e6)
	LiqGasReserveAusd  uint64 // Cọc gas thanh lý (1e6)
	AnnualRateBps      uint64 // Lãi suất user tự chọn (bps)
	LastInterestTime   int64
	LastRateChangeTime int64
	RedistCollSnapshot string // U128 snapshot L_Coll
	RedistDebtSnapshot string // U128 snapshot L_Debt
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
	SnapshotS   string // U128 (coll per unit deposit * 1e18)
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
	HardCapAusd   uint64 // Trần tuyệt đối (e.g. 250_000_000_000 = 250k aUSD)
	MaxSupplyBps  uint64 // Trần động theo % tổng cung aUSD (e.g. 2500 = 25%)
	PausedIn      bool
	PausedOut     bool
}
```

### 2.3. `p/ausd/math` (Toán học cốt lõi & Quy tắc làm tròn)

**Quy tắc vàng về làm tròn (Rounding Direction):** Mọi phép chia tính **giá trị tài sản thế chấp / phần thưởng user rút** luôn làm tròn xuống (`Floor`); mọi phép chia tính **nghĩa vụ nợ / phí / điều kiện đạt MCR** luôn làm tròn lên (`Ceil`).

1. **Định giá Tài sản Thế chấp & Tỷ lệ Bảo chứng (`ICR`, `TCR`):**
   - Với `collAmount` (theo `collDec`) và `priceUsd8` (`1e8`):
     $$\text{CollValueUsd8} = \left\lfloor \frac{\text{collAmount} \times \text{priceUsd8}}{10^{\text{collDec}}} \right\rfloor$$
   - Tổng nợ hiệu dụng của Vault (bao gồm phần nợ phân bổ lại từ Redistribution nếu có + lãi vay tích lũy từ `LastInterestTime` tới `now`):
     $$\text{AccruedInterest} = \left\lceil \frac{\text{PrincipalDebt} \times \text{AnnualRateBps} \times \Delta t}{\text{BpsScale} \times \text{SecPerYear}} \right\rceil$$
     $$\text{TotalDebtAusd} = \text{PrincipalDebt} + \text{PendingRedistDebt} + \text{AccruedInterest}$$
   - Tỷ lệ bảo chứng cá nhân (`ICR` tính theo `bps`, ví dụ `15000 = 150%`):
     $$\text{ICR}_{bps} = \left\lfloor \frac{\text{CollValueUsd8} \times \text{BpsScale}}{\text{TotalDebtAusd} \times \text{UsdToAusdFactor}} \right\rfloor$$

2. **Phí chống spam đổi lãi suất (7-Day Upfront Cooldown Fee):**
   - Nếu `now - vault.LastRateChangeTime < branch.RateCooldownSec` (`7 ngày = 604800s`):
     $$\text{RateChangeFeeAusd} = \left\lceil \frac{\text{TotalDebtAusd} \times \text{newRateBps} \times 604800}{\text{BpsScale} \times \text{SecPerYear}} \right\rceil$$
   - Nếu đã qua 7 ngày: phí đổi lãi suất = `0`. Phí thu được chia theo tỷ lệ `75% SP / 15% Reserve / 10% Ecosystem`.

3. **Toán học Stability Pool O(1) (`P`, `S`, `B`, `Epoch`, `Scale`):**
   Chống triệt để lỗi tràn/triệt tiêu độ chính xác (`precision underflow`) từng xảy ra ở Liquity V2 tháng 2/2025:
   - Biến trạng thái mỗi Branch Pool:
     - `TotalDeposits` (`uint64`, `1e6`), `P` (`U128`, khởi tạo `1e18`), `Epoch` (`uint64`), `Scale` (`uint64`).
     - `EpochScaleToS`: `avl.Tree` map `"(epoch, scale)" -> U128` (tổng collateral thanh lý tích lũy).
     - `EpochScaleToB`: `avl.Tree` map `"(epoch, scale)" -> U128` (tổng lãi `aUSD` tích lũy).
     - `LastCollError` & `LastDebtError` & `LastYieldError`: giữ phần dư làm tròn để không thất thoát wei/ugnot tích lũy.
   - Khi `OffsetDebt(debtToOffset, collToAdd)` (`debtToOffset <= TotalDeposits`):
     - Trường hợp `debtToOffset == TotalDeposits` (Pool cạn sạch 100%):
       - Cộng phần thưởng cuối cùng vào `S[epoch][scale] += (collToAdd * P) / TotalDeposits` (Floor).
       - `TotalDeposits = 0`, `Epoch++`, `Scale = 0`, `P = 1e18`.
     - Trường hợp `debtToOffset < TotalDeposits`:
       - `newCollPerUnit = floor((collToAdd * 1e18 + LastCollError) / TotalDeposits)`
       - `S[epoch][scale] += floor(newCollPerUnit * P / 1e18)`
       - `debtLossPerUnit = ceil((debtToOffset * 1e18) / TotalDeposits)` (hoặc dùng `1e18 - (debtToOffset * 1e18) / TotalDeposits` với error tracking chuẩn Liquity để `newProductFactor > 0`).
       - `newP = (P * newProductFactor) / 1e18`.
       - **Scale Guard:** Nếu `newP < 1e9` (`ScaleFactor`), nâng `Scale++` và gán `P = newP * 1e9`; ngược lại `P = newP`.
   - Khi `DistributeInterest(yieldAusd)`:
     - Nếu `TotalDeposits > 0`: `B[epoch][scale] += floor((yieldAusd * P) / TotalDeposits)` (Floor).
     - Nếu `TotalDeposits == 0`: chuyển toàn bộ `yieldAusd` về `ProtocolReserve` (không làm kẹt hoặc chia cho 0).
   - Khi tính phần rút của depositor có snapshot `(P_u, S_u, B_u, epoch_u, scale_u)`:
     - Nếu `epoch_u < currentEpoch` -> `CompoundedDeposit = 0` (toàn bộ `aUSD` đã dùng để mua collateral giá rẻ).
     - Nếu `epoch_u == currentEpoch`:
       - `dScale = currentScale - scale_u`.
       - Nếu `dScale == 0`: `CompoundedDeposit = floor(InitialAusd * P / P_u)`.
       - Nếu `dScale == 1`: `CompoundedDeposit = floor(InitialAusd * P / (P_u * 1e9))`.
       - Nếu `dScale >= 2`: `CompoundedDeposit = 0` (làm tròn an toàn về 0).
     - **Collateral Gain & Yield Gain:** Cộng 2 nấc `(epoch_u, scale_u)` và `(epoch_u, scale_u + 1)` (vì phần đóng góp ở `scale_u + 2` nhỏ hơn `1e-18`):
       $$\text{Gain} = \left\lfloor \frac{\text{InitialAusd} \times (S(e_u, s_u) - S_u)}{P_u} \right\rfloor + \left\lfloor \frac{\text{InitialAusd} \times S(e_u, s_u + 1)}{P_u \times 10^9} \right\rfloor$$
       *(Áp dụng tương tự với `B` để tính `YieldGainAusd`.)*

4. **Redemption Fee & Exponential Decay:**
   - Suy giảm `baseRate` theo thời gian trôi qua $\Delta t = \text{now} - \text{LastRedeemTime}$:
     $$\text{decayedBaseBps} = \text{RedeemBaseRateBps} \times \left(\frac{1}{2}\right)^{\Delta t / \text{RedeemBaseHalfLifeSec}}$$
     *(Tính bằng chuỗi nhị phân nguyên `>> k` theo số chu kỳ nguyên `k = dt / halfLife` và nội suy tuyến tính/Taylor bậc 2 thuần số nguyên cho phần dư `dt % halfLife`, đảm bảo 100% deterministic không dùng `math.Pow` float).*
   - Tăng `baseRate` theo tỷ lệ phần trăm cung bị redeem: $\Delta \text{base} = \frac{\text{redeemedAusd}}{2 \times \text{BranchDebt}} \times \text{BpsScale}$.
   - $\text{RedeemFeeBps} = \min(\text{MaxRedeemFeeBps}, \max(\text{MinRedeemFeeBps}, \text{MinRedeemFeeBps} + \text{newBaseBps}))$.

---

## 3. Đặc tả On-Chain Realms (`gno/r/ausd/`)

### 3.1. `r/ausd/ausd` — Canonical GRC-20 Stablecoin Realm
Tuân thủ đúng chuẩn Gno 0.9 + `grc20reg` của `AstroLock`:
- Khởi tạo: `Token, ledger = grc20.NewToken("Astro USD", "aUSD", 6, seqid.ID(0), cur)` và đăng ký `RegistryKey = grc20reg.Register(cross(cur), Token, "")`.
- State quản trị: `admin`, `pendingAdmin`, `guardian`, `minters map[address]bool` (`cdp_engine`, `psm`), `globalDebtCap uint64`, `mintPaused bool`.
- Hàm chính:
  - Standard GRC-20: `TotalSupply()`, `BalanceOf(owner)`, `Allowance(owner, spender)`, `Transfer(cur, to, amount)`, `Approve(cur, spender, amount)`, `TransferFrom(cur, from, to, amount)`, `GetRegistryKey()`.
  - Privileged Mint/Burn (chỉ `minters[cur.Previous().Address()] == true`):
    - `Mint(cur realm, to address, amount int64)` — kiểm tra `!mintPaused`, `amount > 0`, và `TotalSupply() + amount <= int64(globalDebtCap)`.
    - `BurnFrom(cur realm, from address, amount int64)` — yêu cầu allowance hoặc được `cdp_engine`/`psm` burn trực tiếp từ người gọi đã xác thực (hoặc dùng pattern user `Approve` -> `BurnFrom` / `TransferFrom` chuẩn `grc20`). *Lưu ý:* để UX chỉ cần **1 popup Adena** khi `Repay`, `Redeem` hoặc `Deposit SP`, giao dịch Adena có thể đóng gói multi-message (`Approve` + `Call`), hoặc dùng `ausd.BurnByAuthorized(cur, owner, amount)` **chỉ cho phép khi `runtime.OriginCaller() == owner`** (nếu Gno realm gọi trực tiếp từ TX user) hoặc yêu cầu `Approve` chuẩn GRC-20 khi qua trung gian. Khuyến nghị chuẩn an toàn nhất: **yêu cầu `Approve` hoặc `TransferFrom` (Adena 1 popup multi-msg như `AstroLock` đã làm thành công)**.
  - Governance: `SetMinter(cur, addr, allowed)`, `SetGlobalDebtCap(cur, cap)`, `SetMintPaused(cur, paused)`, `ProposeAdmin`, `AcceptAdmin`, `Render(path)`.

### 3.2. `r/ausd/oracle_adapter` — Hardened `oracle_v2` Wrapper
Kế thừa toàn bộ vá lỗi của `AstroPerpetual/gno/r/astroperp/oracle_adapter` (`GNO-C4`, `GNO-M8b`) và đóng luôn `GNO-L6`:
- Import trực tiếp:
  - Onyx: `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/oracle_v2`
  - Mainnet: `gno.land/r/nym-astro000/astrooracle/oracle_v2`
- Bắt buộc kiểm tra cứng:
  - `pd.Decimals == 8` (panic `ErrInvalidDecimals` nếu khác 8 — vá `GNO-L6`).
  - `pd.Price > 0`.
  - Gọi `oracle_v2.VerifyAndUpdateIfNewer(cross(cur), feedID, packedObs, minTs, effAge)` (hỗ trợ Pull-Oracle song song nhiều TX trong cùng 1 block không bị `ErrReplayTimestamp`).
  - Khi `pd.RoundID == 0` (hoặc gọi `VerifyStateless`), bắt buộc thực thi **Deviation Guard** so với `oracle_v2.GetLatestPrice(feedID)` bằng `oracle_v2.EffectiveMaxDeviationBps` (hoặc `MaxDevOverrideBps`).
  - Hỗ trợ `BindExternalTWAP(cur, feedID, reader, windowSec, maxDevBps)` gắn `p/astrooracle/gnoswap_twap` khi pool GnoSwap tương ứng đã có đủ thanh khoản.
  - **Oracle Safe Mode:** Nếu `oracle_v2` trả về lỗi `ErrPaused` / `ErrStalePrice` quá ngưỡng cho phép, `cdp_engine` tự động khóa các hành động mở rộng nợ (`OpenVault`, `Mint`, `WithdrawCollateral`, `PSM SwapIn`), nhưng **vẫn cho phép trả nợ (`Repay`), nạp thêm thế chấp (`AddCollateral`), và đóng Vault toàn phần** (dùng giá đóng cửa gần nhất hoặc miễn kiểm tra giá khi trả 100% nợ).

### 3.3. `r/ausd/por_guard` — Bridge Solvency & USDC Depeg Circuit Breaker
Import trực tiếp `por_v2` (`gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/por_v2` trên `onyx-1`).

- **Quy tắc ngữ nghĩa bắt buộc với `por_v2` (Critical Rule):**
  - Trong `por_v2.go`, hàm `AssertMintAllowed(reserveID string, mintAmountScaled uint64) (bool, string)` cộng `mintAmountScaled` vào `latest.LiabilitiesScaled` để kiểm tra tỷ lệ bảo chứng của *chính tài sản đang được mint bởi cầu nối*.
  - Vì `cdp_engine` và `psm` nhận **tài sản bridge đã tồn tại sẵn trên Gno.land** (`wETH`, `wATOM`, `ibcUSDC`), việc user gửi `wETH` vào `cdp_engine` không tạo thêm `wETH` mới ở cầu nối.
  - Do đó, `por_guard.AssertBridgeHealthy(reserveID)` **LUÔN gọi `por_v2.AssertMintAllowed(reserveID, 0)`** để kiểm tra 5 điều kiện sống còn của cầu nối gốc:
    1. Reserve đã được cấu hình (`!reserve_not_configured`).
    2. `!ManualPaused` (`!manual_pause_active`).
    3. `!AutoPaused` (`!undercollateralized_circuit_breaker`, tự kích hoạt khi `BackingRatioBps < MinBackingBps`, tức dưới `10000 bps = 100%`).
    4. Chứng thực PoR còn hạn (`now - latest.Timestamp <= MaxAgeSec`).
    5. `latest.BackingRatioBps >= rf.MinBackingBps`.
  - Việc giới hạn lượng `aUSD` được đúc từ nhánh bridge hay PSM do `BranchConfig.DebtCapAusd`, `PSMConfig.HardCapAusd`, và `ausd.GlobalDebtCap` kiểm soát độc lập.
- **USDC Depeg Guard (bảo vệ PSM):**
  - Hàm `CheckPSMCollateralPrice(cur realm, feedID, packedObs string, minUsd8 uint64) uint64`:
    - Xác thực giá `USDC/USD` qua `oracle_adapter.VerifyLatestOrNewer`.
    - Nếu `pd.Price < minUsd8` (mặc định `98_500_000` = `\$0.985`), panic `ErrStablecoinDepegged` và tự động emit sự kiện `PSMDepegGuardTripped` — **chặn `SwapInToAUSD` ngay lập tức**, không cho kẻ tấn công mang `USDC` mất giá `\$0.90` vào lấy `1.00 aUSD`.
    - Chiều `SwapOutFromAUSD` (đổi `aUSD -> USDC`) **vẫn mở bình thường** để user rút thanh khoản nếu muốn.

### 3.4. `r/ausd/stability_pool` — Isolated Per-Branch Yield & Liquidation Buffer
- **State chính:**
  - `pools`: `avl.Tree` (`branchID -> *BranchSPState`) chứa `TotalDeposits`, `P`, `Epoch`, `Scale`, `EpochScaleToS`, `EpochScaleToB`, `TotalCollateralHeld`, `TotalYieldReserve`, `MinDepositAusd` (`10_000_000 = 10 aUSD`).
  - `deposits`: `avl.Tree` (`branchID + ":" + user.String() -> *types.SPDeposit`).
- **Entrypoints công khai (User):**
  - `Deposit(cur realm, branchID string, amount uint64)` -> chốt/compound hoặc claim phần gain cũ nếu đã có deposit, kéo `amount` `aUSD` (kiểm tra `balance-delta`), cập nhật snapshot `(P, S, B, Epoch, Scale)`. Yêu cầu `newInitial >= MinDepositAusd` (chống First-Depositor Inflation).
  - `Withdraw(cur realm, branchID string, amount uint64)` -> rút gốc `aUSD` còn lại (`CompoundedDeposit`) + chuyển collateral & yield gain về cho user; nếu `TotalDeposits == 0` sau rút, chạy `sweepEmptyPool()` chuyển dust tích lũy về Protocol Reserve (`GNO-H4`).
  - `ClaimGains(cur realm, branchID string)` -> rút phần `collateralGain` (`ugnot` / GRC-20) + `yieldAusd` về ví mà giữ nguyên gốc `aUSD` trong pool.
  - `CompoundYield(cur realm, branchID string)` -> gộp `yieldAusd` trực tiếp vào gốc gửi SP.
- **Entrypoints nội bộ (Chỉ `cdp_engine` gọi qua `cur.Previous().Address() == engineAddr`):**
  - `OffsetDebt(cur realm, branchID string, debtToOffset, collToAdd uint64) (actualOffset uint64)`
  - `DistributeInterest(cur realm, branchID string, yieldAusd uint64)`
- **Giám sát:** `GetDepositorPosition(branchID, user) SPPositionView`, `CheckInvariants() error`, `Render(path)`.

### 3.5. `r/ausd/cdp_engine` — Core Vault, Liquidation & Redemption Engine
- **Lưu trữ tối ưu (`avl.Tree`):**
  - `branches`: `branchID -> *BranchRecord` (`Config` + `State` + `SortedVaultIndex avl.Tree`).
  - `vaults`: `vaultID (uint64) -> *types.Vault`.
  - `ownerVaults`: `owner.String() + ":" + vaultID -> bool` (index tra cứu nhanh của ví).
  - **Sorted Interest Queue:** Trong mỗi `BranchRecord`, `SortedVaultIndex` dùng key chuẩn cố định độ dài:
    `fmt("%06d:%020d", vault.AnnualRateBps, vault.ID)` -> giá trị `vault.ID`.
    Khi `Redeem` chạy, iterator duyệt từ key nhỏ nhất (`Iterate("", "")`) theo đúng thứ tự `O(log N + k)` (tối đa `maxIterations`, ví dụ 50 Vault mỗi TX để không vượt giới hạn gas block).
- **Entrypoints chính:**
  - `RegisterBranch(cur realm, cfg types.BranchConfig)` *(Admin only)*
  - `OpenVaultUgnot(cur realm, mintAusd, annualRateBps uint64, packedObs string) uint64`
    - Bắt buộc `cur.Previous().IsUserCall()` trước khi đọc `banker.OriginSend()` (ngăn cross-realm `OriginSend` exploit như `AstroLock`).
    - Kiểm tra `ugnot` gửi kèm đủ `MCR` sau khi trừ `LiqGasReserveAusd` (`10 aUSD` cộng vào tổng nợ tính CR nhưng cọc nội bộ trả lại khi user tự đóng Vault).
  - `OpenVaultGRC20(cur realm, branchID string, collAmount, mintAusd, annualRateBps uint64, packedObs string) uint64`
    - Nếu `cfg.PoRReserveID != ""`: gọi `por_guard.AssertBridgeHealthy(cfg.PoRReserveID)` **đầu tiên**.
    - Dùng `grc20reg.MustGet(cfg.TokenRegistryKey)` và đo **pre/post balance delta** của `cdp_engine` khi gọi `TransferFrom` (an toàn với fee-on-transfer token).
  - `AdjustVault(cur realm, vaultID, addColl, withdrawColl, mintAusd, repayAusd, newRateBps uint64, isUgnot bool, packedObs string)`
    - Xác thực `cur.Previous().Address() == vault.Owner`.
    - Chốt lãi vay + redistribution trước khi sửa số dư (`75% SP / 15% Reserve / 10% Ecosystem`).
    - Nếu tăng nợ hoặc rút tài sản: kiểm tra `por_guard` (nếu là branch bridge), `BranchDebtCap`, `ICR >= MCR` (và `ICR >= CCR` nếu branch đang ở Recovery Mode).
    - Nếu đổi `newRateBps != vault.AnnualRateBps`: xóa key cũ trong `SortedVaultIndex`, tính phí 7 ngày nếu trong cooldown, chèn key mới.
  - `CloseVault(cur realm, vaultID uint64, packedObs string)`
    - Thu đủ `TotalDebtAusd - LiqGasReserveAusd` (hoàn trả `LiqGasReserveAusd` tự động bằng cách chỉ đốt phần nợ ròng, hoặc thu nợ ròng và xóa reserve), hoàn trả 100% collateral.
    - **Xóa sạch `vaults.Remove(id)`, `ownerVaults.Remove(...)`, `SortedVaultIndex.Remove(...)`** để thu hồi storage deposit.
  - `SetRateDelegate(cur realm, vaultID uint64, delegate address, minRateBps, maxRateBps uint64, enabled bool)`
    - Chỉ `vault.Owner` gọi được. Delegate **chỉ** được gọi `UpdateDelegatedRate(cur, vaultID, newRateBps)` — bị từ chối tuyệt đối ở mọi hàm thay đổi collateral hoặc debt.
  - `LiquidateBatch(cur realm, branchID string, vaultIDs []uint64, packedObs string)`
    - Ai cũng có thể gọi (permissionless keeper).
    - Cho mỗi Vault có `ICR < MCR`:
      1. Thanh toán từ `stability_pool.OffsetDebt` (chuyển collateral tương ứng `(debt * (10000 + spBonus))` sang `stability_pool`, phần keeper tip `LiqKeeperTipBps` + `LiqGasReserveAusd` trả ngay cho `cur.Previous().Address()`).
      2. Nếu `stability_pool` không đủ bù 100%, phần dư chuyển sang **Debt Redistribution** (`L_Coll`, `L_Debt`) cho các Vault khỏe cùng nhánh (`TotalCollateral > 0`), hoặc rút từ `ProtocolReserve` nếu không còn Vault khỏe.
      3. Xóa Vault khỏi `vaults` & `SortedVaultIndex`.
  - `Redeem(cur realm, branchID string, ausdAmount uint64, maxFeeBps uint64, maxIterations int, packedObs string)` *(hoặc `RedeemMultiBranch`)*
    - Đốt `ausdAmount` `aUSD`, tính `feeBps` dựa trên `RedeemBaseRateBps` đã decay, trừ collateral tương ứng `(netAusd / priceUsd8)` từ các Vault có lãi suất thấp nhất (giảm cả nợ lẫn collateral của Vault; nếu Vault hết nợ thì đóng Vault và trả phần collateral dư về cho `vault.Owner` hoặc giữ claimable).
  - `TriggerBranchShutdown(cur realm, branchID string, packedObs string)`
    - Cho phép kích hoạt khẩn cấp khi `BranchTCR < SCR` (`115%`) **hoặc** khi `por_guard.AssertBridgeHealthy` trả về `false` quá thời gian ân hạn (emergency isolation). Đóng băng giá tại `ShutdownPriceUsd8` và cho phép mọi người giữ `aUSD` gọi `RedeemFromShutdownBranch` đổi lấy collateral theo tỷ lệ công bằng.
  - **Phase 2 Reserved Hook (`LP_NFT_FUTURE`):** Khai báo sẵn interface `CollateralPositionAdapter` tương thích `p/astrolock/types.PositionAdapter` + `HarvestAndRepay(cur, vaultID)` để cắm trực tiếp nhánh **GnoSwap CLMM LP NFT Self-Repaying** trong Giai đoạn 2 mà không phải viết lại core engine.

### 3.6. `r/ausd/psm` — Capped Peg Stability Module
- `ConfigureAsset(cur realm, cfg types.PSMConfig)` *(Admin only)*
- `SwapInToAUSD(cur realm, assetID string, amountIn, minAusdOut uint64, packedFeedObs string) uint64`
  - **Kiểm tra đồng thời 4 cổng bắt buộc:**
    1. `!paused && !cfg.PausedIn`
    2. `por_guard.AssertBridgeHealthy(cfg.PoRReserveID)` == `true` (đảm bảo `ibcUSDC` dự trữ gốc >= 100%)
    3. `por_guard.CheckPSMCollateralPrice(cross(cur), cfg.OracleFeedID, packedFeedObs, cfg.MinFeedUsd8)` (đảm bảo `USDC/USD >= \$0.985`)
    4. `currentPsmMinted + ausdMint <= min(cfg.HardCapAusd, totalAusdSupply * cfg.MaxSupplyBps / 10000)` (giữ tỷ trọng PSM <= 25% tổng cung).
- `SwapOutFromAUSD(cur realm, assetID string, ausdIn, minAssetOut uint64) uint64`
  - Luôn mở (trừ khi global emergency pause) để người dùng đổi `aUSD -> ibcUSDC` (trừ `FeeOutBps`), giúp rút ngắn đường về peg khi `aUSD < \$1.00`.

### 3.7. `r/ausd/mock_bridged` *(Chỉ deploy trên `onyx-1` / `dev`)*
- Gồm `mock_weth` (18 decimals hoặc 8 decimals, `grc20reg`) và `mock_ibcusdc` (6 decimals, `grc20reg`) kèm `Faucet()` giới hạn cooldown để cộng đồng test thực tế trên `onyx-1` và demo kịch bản **Bridge Exploit Simulation** với `por_v2`.

---

## 4. Bảy Bất biến Bảo mật & Mô hình Đe dọa

Hàm `CheckInvariants()` (gọi được qua `vm/qeval` và trong mọi test/filetest) kiểm tra đồng thời:

1. **Tổng cung khớp tổng nợ & bảo chứng:**
   `ausd.TotalSupply() == sum(branch.TotalDebt) + psm.TotalMintedAusd + sp.TotalUnclaimedYield + protocolReserveAusd - badDebtWrittenOff`
2. **Bảo chứng vật lý (Bank & GRC-20 Solvency):**
   - `banker.GetCoins(cdp_engine).AmountOf("ugnot") >= ugnotBranch.TotalCollateral + pendingWithdrawalsUgnot`
   - `banker.GetCoins(stability_pool).AmountOf("ugnot") >= spUgnotHeld`
   - Tương tự cho mọi GRC-20 branch & `psm` (`token.BalanceOf(psm) >= psmCustodyBalance`).
3. **Cô lập nhánh tuyệt đối:** `stability_pool(branchA)` không bao giờ bị rút để bù nợ cho `branchB`, và `TriggerBranchShutdown(branchA)` không ảnh hưởng trạng thái `branchB`.
4. **An toàn làm tròn O(1) Stability Pool:** Không có thao tác `Deposit`/`Withdraw`/`OffsetDebt` nào khiến `P == 0` khi `TotalDeposits > 0` (nhờ `Scale` + `Epoch` increment); `Withdraw` làm tròn xuống, `OffsetDebt` kiểm soát error term.
5. **Chống Flash-Loan & Thao túng Oracle (`GNO-C4`, `GNO-L6`):** Bắt buộc `Decimals == 8`, `VerifyLatestOrNewer` (có guard `RoundID == 0`), và không dùng giá spot pool CLMM làm định giá tài sản thế chấp.
6. **Chống rút tiền qua `OriginSend` giả mạo:** Mọi hàm nhận `ugnot` kiểm tra `cur.Previous().IsUserCall()` trước khi đọc `banker.OriginSend()`.
7. **Không có Backdoor Admin:** Không hàm nào có chữ ký cho phép `admin` hay `guardian` chuyển collateral của Vault, collateral của Stability Pool, hoặc tài sản lưu ký trong PSM ra ví ngoài.

---

## 5. Đặc tả Off-Chain Stack, TypeScript SDK & Web dApp

### 5.1. Dịch vụ Go Off-Chain (`offchain/` — `CGO_ENABLED=0`, 0 thư viện ngoài)
- **`ausd-keeper`:**
  - Theo dõi `cdp_engine` + luồng giá real-time từ `AstroOracle` (`/api/pull` & `/api/bolt`).
  - Tự động gửi TX `LiquidateBatch` khi phát hiện Vault có `ICR < MCR` (nhận tip + `LiqGasReserve`).
  - Chạy **Auto-Rate Delegate Bot** cho các Vault đã ủy quyền `SetRateDelegate` (tự động điều chỉnh lãi suất giữ khoảng cách an toàn phía trên vùng 15% tổng nợ dễ bị redeem nhất).
- **`ausd-indexer`:**
  - Lập chỉ mục sự kiện ABCI & trạng thái `vm/qeval` của `cdp_engine`, `stability_pool`, `psm`, `por_v2`, cung cấp REST API (`/branches`, `/vaults`, `/rate-curve`, `/sp`, `/psm`, `/solvency`, `/health`).
- **`ausd-solvency`:**
  - Chạy định kỳ gọi `ExportSolvencyStatelessJSON` với bundle chữ ký mới nhất, kiểm tra toàn bộ `CheckInvariants()`, xuất cảnh báo Prometheus và báo cáo tình trạng các `por_v2` bridge feeds.
- **`pkg/mathfuzz`:**
  - Bộ fuzzing Go đối chiếu từng bit (bit-exact parity) với `p/ausd/math` (đặc biệt cho Stability Pool `Epoch`/`Scale`/`P`/`S`/`B` và Exponential BaseRate Decay).

### 5.2. TypeScript SDK (`sdk/ts` — `@ausd/sdk`)
- Phụ thuộc trực tiếp `@astrooracle/sdk` để thực thi **Adena 1-Popup Atomic Flow**:
  1. Fetch fresh M-of-N bundle từ `AstroOracle` (`/api/pull`).
  2. Xây dựng mảng message Adena `DoContract`: (nếu cần `Approve` GRC-20) + `OpenVault` / `AdjustVault` / `Redeem` / `SwapInToAUSD` kèm `packedObs` tươi.
  3. Giải mã `vm/qeval` trả về dữ liệu typed (`BranchOverview`, `VaultView`, `RedemptionQueueBand[]`, `PoRHealthStatus`).

### 5.3. Web dApp (`web/` — React 19 + TypeScript + Vite + Adena Wallet)
1. **Trang Vaults (Borrow `aUSD`):**
   - Chọn Branch (`GNOT Native`, `wETH Bridged - PoR Guarded`), nhập lượng thế chấp & `aUSD` cần vay.
   - **Redemption Risk Bar (Điểm nhấn UX):** Thanh trượt chọn lãi suất hiển thị trực quan phân phối nợ toàn thị trường (*"Lãi 4.5% — Có 72.4% tổng nợ đứng trước bạn trong hàng chờ Redemption"*), kèm nút bật **Auto-Rate Delegate**.
2. **Trang Stability Pool (Earn):**
   - Hiển thị APR thực (`75%` lãi vay từ borrowers + lợi nhuận chiết khấu thanh lý), gửi/rút `aUSD`, claim `GNOT`/`wETH` lời và nút `Compound Yield`.
3. **Trang Redeem & Capped PSM:**
   - So sánh trực tiếp chi phí giữa `Redeem` vs `PSM SwapOut` vs `GnoSwap`, hiển thị trạng thái 4 cổng an toàn của PSM (bao gồm đèn báo **USDC Depeg Guard `>= \$0.985`** và trần `<= 25%` cung).
4. **Trang PoR & Solvency Monitor (Live Onyx Demo):**
   - Hiển thị trực tiếp trạng thái các feed trên `por_v2` (`WETH_BRIDGE`, `IBCUSDC_BRIDGE`), tỷ lệ `BackingRatioBps`, bảng `CheckInvariants()`, và **nút chuyển thẳng `aUSD` sang giao dịch trên AstroPerp**!
