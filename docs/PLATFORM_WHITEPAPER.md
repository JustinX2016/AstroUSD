# aUSD Platform Whitepaper & Design Guide — Native Decentralized Stablecoin trên Gno.land

![aUSD — Native Decentralized Stablecoin Guarded by Proof-of-Reserve](./assets/ausd-hero.jpg)

> **Phiên bản:** v1.0-Verified-MVP  
> **Mạng mục tiêu:** Gno.land Onyx Testnet (`onyx-1`) & Gno.land Mainnet (`gnoland-1`)  
> **Kiến trúc cốt lõi:** Native `ugnot` CDP + Isolated Bridged Branches + 4-Gate Capped PSM + `por_v2` Bridge Circuit Breaker  
> **Trạng thái kiểm chứng:** `11/11` Gno packages/realms (`53` unit tests + `4` multi-actor stress filetests, `57` total) · `7/7` Go off-chain packages (`88` tests, `13/13` fuzz targets, `0` external deps, `CGO_ENABLED=0`) · `36/36` `@ausd/sdk` tests (`0` runtime deps) · White & Royal Blue Web dApp (`tsc` + `vite build` 0 errors)

---

## Mục lục

1. [Tầm nhìn & Bối cảnh Gno.land (`gnoland-1` & `onyx-1`)](#1-tầm-nhìn--bối-cảnh-gnoland-gnoland-1--onyx-1)
2. [5 Vấn đề Cốt lõi của Stablecoin / DeFi & Cách aUSD Giải quyết Triệt để](#2-5-vấn-đề-cốt-lõi-của-stablecoin--defi--cách-ausd-giải-quyết-triệt-để)
3. [Cấu trúc Thiết kế 5 Lớp & Đồ thị Phụ thuộc DAG](#3-cấu-trúc-thiết-kế-5-lớp--đồ-thị-phụ-thuộc-dag)
4. [Cơ chế Vận hành & Toán học Cốt lõi](#4-cơ-chế-vận-hành--toán-học-cốt-lõi)
5. [Kiến trúc Bảo mật, Mạch ngắt `por_v2` & Nhật ký Audit/Fuzzing](#5-kiến-trúc-bảo-mật-mạch-ngắt-por_v2--nhật-ký-auditfuzzing)
6. [Kiến trúc Full-Stack Off-Chain Go (`0-dep`), `@ausd/sdk` & Giao diện White-Blue Web dApp](#6-kiến-trúc-full-stack-off-chain-go-0-dep-ausdsdk--giao-diện-white-blue-web-dapp)
7. [Bảng So sánh Đối chiếu & Lộ trình Mainnet `gnoland-1`](#7-bảng-so-sánh-đối-chiếu--lộ-trình-mainnet-gnoland-1)

---

## 1. Tầm nhìn & Bối cảnh Gno.land (`gnoland-1` & `onyx-1`)

Mọi hệ sinh thái Layer-1 trưởng thành đều cần một **đơn vị kế toán USD phi tập trung bản địa (Native Decentralized Unit of Account)** trước khi các giao thức phái sinh, sàn DEX tập trung thanh khoản, kho bạc DAO và thị trường cho vay có thể bứt tốc. Khi thiếu một đồng stablecoin được bảo chứng minh bạch on-chain:

- **Sàn phái sinh (`AstroPerpetual`)** phải phụ thuộc vào tài sản ký quỹ giả lập (`aUSDC` testnet) hoặc hoàn toàn lệ thuộc vào cầu nối lưu ký tập trung.
- **Sàn DEX (`GnoSwap`)** thiếu cặp định giá ổn định (`GNOT/aUSD`, `wETH/aUSD`) để Neo thanh khoản và giảm trượt giá cho nhà giao dịch.
- **DAO & Contributor trên Gno.land (`Memba` / `GovDAO` / `AstroLock`)** không có công cụ trả lương, vesting hay quản trị ngân quỹ neo theo giá trị `$1.00` ổn định mà vẫn giữ tính chống kiểm duyệt của L1.

**aUSD (`Astro USD`, GRC-20 6 chữ số thập phân đăng ký chuẩn `gno.land/r/nt/grc20reg/v0`)** được xây dựng như mảnh ghép tiền tệ trung tâm hoàn thiện **Astro DeFi Flywheel** trên Gno.land:

```mermaid
flowchart LR
    Oracle["AstroOracle v2\n(oracle_v2 + por_v2)"] -->|"Giá 8-dec Ed25519\n& Chứng thực PoR"| AUSD["aUSD Protocol\n(cdp_engine + stability_pool + psm)"]
    AUSD -->|"Margin & ALP Vault\nthay thế mock aUSDC"| Perp["AstroPerpetual\n(Perp DEX)"]
    AUSD -->|"Cặp thanh khoản GNOT/aUSD\n& Phase 2 CLMM LP NFT"| Swap["GnoSwap\n(CLMM DEX)"]
    AUSD -->|"Vesting & Payroll\ntương thích PositionAdapter"| Lock["AstroLock\n& Memba DAO"]
    Perp -->|"Nhu cầu đúc aUSD\n& doanh thu hệ sinh thái"| AUSD
    Swap -->|"Thanh khoản Arbitrage\ngiữ chặt peg 1.00 USD"| AUSD
```

Thay vì sao chép nguyên bản một mô hình CDP cũ dễ tổn thương trước cú sốc thanh khoản L1 hoặc sụp đổ cầu nối, **aUSD** kết hợp các bài học đắt giá nhất của ngành DeFi giai đoạn 2022–2025: **cô lập nhánh thế chấp**, **thị trường lãi suất tự chủ kèm ủy quyền không lưu ký**, **Stability Pool O(1) chống triệt tiêu độ chính xác**, **Capped PSM giới hạn `<= 25%` cung kèm mạch ngắt depeg `$0.985`**, và **mạch ngắt Proof-of-Reserve `por_v2`** ở tầng cầu nối.

---

## 2. 5 Vấn đề Cốt lõi của Stablecoin / DeFi & Cách aUSD Giải quyết Triệt để

| # | Vấn đề lịch sử trong DeFi | Nguyên nhân gốc rễ | Giải pháp kiến trúc trong `aUSD` | Thực thi & Kiểm chứng cụ thể |
| :--- | :--- | :--- | :--- | :--- |
| **1** | **Xoáy phản xạ đơn tài sản L1 (Single-L1 Reflexivity)** | Stablecoin chỉ thế chấp bởi một token L1 thanh khoản mỏng (`GNOT`) dễ rơi vào vòng xoáy thanh lý dây chuyền khi giá L1 giảm `-50%`. | **Đa nhánh thế chấp cô lập (Isolated Collateral Branches):** `ugnot` đặt biên an toàn khởi điểm `MCR = 150%`, `CCR = 180%`, `SCR = 115%`, tách biệt hoàn toàn với `wETH` (`MCR = 125%`) và `ibcUSDC` PSM. | `BranchConfig` & `BranchSPState` cô lập theo `branchID`; stress test `ugnot_cdp_filetest.gno` kiểm chứng GNOT giảm `-50%` (`$2.00 -> $1.00`). |
| **2** | **Lây lan sập cầu nối (Bridge Hack Contagion — Multichain / Fantom 2023)** | Khi tài sản wrapped trên chuỗi đích mất bảo chứng ở chuỗi nguồn, kẻ tấn công mang token mất giá trị đúc cạn stablecoin rồi rút sạch tài sản tốt trong cùng pool. | **Mạch ngắt `por_v2` + Cô lập nhánh tuyệt đối:** Mọi thao tác mở rộng nợ ở nhánh `BRIDGED_GRC20` buộc gọi `por_guard.AssertBridgeHealthy(reserveID)` -> `por_v2.AssertMintAllowed(reserveID, 0)`. Khi dự trữ cầu nối `< 100%`, `AutoPaused` khóa tức thì riêng nhánh bị ảnh hưởng và cho phép `TriggerBranchShutdown`. | `r/ausd/por_guard/guard.gno`, `cdp_engine/operations.gno`, filetest `por_bridge_guard_filetest.gno` (`WETH_BRIDGE = 92%` chặn `weth` ngay lập tức, `ugnot` hoạt động `100%`). |
| **3** | **Lây lan depeg Stablecoin tập trung (USDC / SVB 2023)** | PSM không giới hạn tỷ trọng và không kiểm tra giá oracle cho phép kẻ tấn công nạp USDC `$0.90` đổi lấy `1.00` stablecoin phi tập trung, đẩy toàn bộ rủi ro lưu ký sang người giữ stablecoin. | **4-Gate Capped PSM + Thoát bất đối xứng:** `SwapInToAUSD` đồng thời kiểm tra 4 cổng: `!paused`, `por_v2 >= 100%`, `USDC/USD >= $0.985` (`ErrStablecoinDepegged`), và trần kép `min(HardCapAusd, TotalSupply * 25%)`. Trong khi đó `SwapOutFromAUSD` **luôn mở** để người dùng tự thoát thanh khoản. | `r/ausd/psm/psm.gno`, filetest `psm_depeg_guard_filetest.gno` (`USDC = $0.95` chặn `SwapIn`, `SwapOut` vẫn thành công, `CheckInvariants() == nil`). |
| **4** | **Trải nghiệm chỉnh lãi thủ công & Lỗi triệt tiêu độ chính xác Stability Pool (Liquity V2 — 02/2025)** | (a) Người dùng phổ thông bị redeem bất ngờ vì quên điều chỉnh lãi suất vay; (b) Các đợt thanh lý sâu làm hệ số `P` tụt về `0`, hoặc cơ chế bù sai số nợ (`LastDebtError` refund) làm tổng quyền rút vượt quá tài sản thực. | **(a) `Auto-Rate Delegate` không lưu ký:** Ủy quyền trong biên `[minRateBps, maxRateBps]` chỉ được gọi `UpdateDelegatedRate` (không chạm được collateral/debt, cấm gọi trong cooldown 7 ngày); **(b) Toán học `P/S/B/Epoch/Scale` 192-bit không hoàn sai số nợ:** Giữ bất biến `1e9 <= P <= 1e18`, tự động tăng `Scale` tối đa `+2`/lần, `loss = ceil(debt * 1e18 / TD)` không refund. | `p/ausd/math/stability_pool.gno`, `r/ausd/stability_pool`, `offchain/pkg/mathfuzz` (`4.45M+` execs fuzzing `0` sai lệch), `TestSPDeepOffsetNoRefundRegression`. |
| **5** | **Phình Storage Deposit & Ràng buộc Bất biến trên GnoVM** | GnoVM tính storage deposit cho state tồn đọng và triển khai tuần tự yêu cầu đồ thị import không vòng lặp (DAG). Nếu để node chết trong `avl.Tree` hoặc vòng lặp giữa `cdp_engine` và `stability_pool`, hệ thống sẽ tốn gas và không thể deploy. | **Kiến trúc DAG 5 lớp + Thu hồi Storage sạch:** Xóa triệt để node khỏi cả 3 cây `vaults`, `ownerVaults`, `SortedVaultIndex` khi `CloseVault`/`LiquidateBatch`/full `Redeem`; cọc `LiqGasReserveAusd = 10 aUSD` tài trợ gas cho keeper; `stability_pool` không import `cdp_engine`. | `gno list ./...` (`32` packages, 0 chu trình), `deploy-onyx.ps1 -StageOnly` (`0` import leaks), `CheckInvariants()` kiểm tra đồng bộ 3 cây AVL. |

---

## 3. Cấu trúc Thiết kế 5 Lớp & Đồ thị Phụ thuộc DAG

![Kiến trúc 5 lớp của giao thức aUSD trên Gno.land](./assets/ausd-architecture.jpg)

Trên GnoVM, mỗi package và realm được đăng ký tuần tự bằng `gnokey maketx addpkg` rồi chờ kích hoạt tại khối `inert`. Do đó, toàn bộ codebase on-chain của **aUSD** tuân thủ nghiêm ngặt đồ thị phụ thuộc một chiều (**DAG — Directed Acyclic Graph**) 5 cấp độ:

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

### 3.1. Danh mục đầy đủ 11 Gno Packages & Realms

| Cấp | Module Path (`gno/`) | Trách nhiệm chính | Trạng thái kiểm thử |
| :---: | :--- | :--- | :--- |
| **L1** | `gno.land/p/ausd/fp` | `AddU64`, `SubU64`, `MulU64`, `MulDiv64Floor/Ceil`, 192-bit `MulDivU128x64Floor/Ceil`, `NormalizeToScale`, `Usd8ToAusd6Floor/Ceil`, `ParseU128`/`U128String` | `9/9` PASS |
| **L1** | `gno.land/p/ausd/types` | `BranchConfig`, `BranchState`, `Vault`, `RateDelegateConfig`, `SPDeposit`, `PSMConfig`, `SPPositionView`, kiểm tra giới hạn quản trị (`MCR >= 110%`, `Cooldown <= 14d`, `PSM MaxSupplyBps <= 50%`), sentinel errors | `7/7` PASS |
| **L1** | `gno.land/p/ausd/math` | `CollValueUsd8`, `ICRBps`/`TCRBps`, `MaxDebtForCollateral`, `MinCollateralForDebt`, `AccruedInterest`, `RateChangeFee`, `SplitFee` (`75/15/10`), `SPOffset`/`SPDistributeYield`/`SPCompoundedDeposit`/`SPGain`, `Redistribute`/`PendingRedist`, `ExpNegE18`/`DecayBaseRate`/`UpdateBaseRateOnRedeem` | `24/24` PASS |
| **L2** | `gno.land/r/ausd/ausd` | Token GRC-20 `"Astro USD"` (`aUSD`, 6 decimals), `grc20reg.Register`, `Minter` ACL (`cdp_engine`, `psm`), `GlobalDebtCap`, `Burn`/`BurnFrom`, `SetMintPaused`, 2-step Admin, `ExportTokenJSON`, `Render` | `1/1` PASS |
| **L2** | `gno.land/r/ausd/oracle_adapter` | Wrapper cứng cho `oracle_v2`: `VerifyLatestOrNewer`, `VerifyStateless`, `Decimals == 8` (`GNO-L6`), `RoundID == 0` deviation guard (`GNO-C4`), ring TWAP (`GNO-M8b`), `BindExternalTWAP`, Oracle Safe Mode (`SafeModeStatus`, `AssertDebtExpansionAllowed`, `LastGoodPrice`) | `5/5` PASS |
| **L2** | `gno.land/r/ausd/por_guard` | `IsBridgeHealthy` / `BridgeStatus` / `AssertBridgeHealthy` luôn gọi `por_v2.AssertMintAllowed(reserveID, 0)`; `CheckPSMCollateralPrice` chặn `USDC < $0.985` (`ErrStablecoinDepegged` + `PSMDepegGuardTripped`) | `2/2` PASS |
| **L2** | `gno.land/r/ausd/mock_bridged/mock_weth` | Mock `wETH` 8 decimals trên `grc20reg` + faucet cooldown cho Onyx Testnet / Demo | `1/1` PASS |
| **L2** | `gno.land/r/ausd/mock_bridged/mock_ibcusdc` | Mock `ibcUSDC` 6 decimals trên `grc20reg` + faucet cooldown cho Onyx Testnet / Demo | `1/1` PASS |
| **L3** | `gno.land/r/ausd/stability_pool` | Pool cô lập từng nhánh (`ugnot`, `weth`...), `MinDepositAusd = 10 aUSD`, `Deposit`/`Withdraw`/`ClaimGains`/`CompoundYield`, engine-only `OffsetDebt`/`DistributeInterest`, `sweepEmptyPool` (`GNO-H4`), `CheckInvariants` | `1/1` PASS |
| **L4** | `gno.land/r/ausd/cdp_engine` | `RegisterBranch`/`RegisterBranchParams`, `OpenVaultUgnot`/`OpenVaultGRC20`, `AdjustVault`, `CloseVault`, `SetRateDelegate`/`UpdateDelegatedRate`, `LiquidateBatch` (CSV + `[]uint64`), `Redeem`, `TriggerBranchShutdown`/`RedeemFromShutdownBranch`, Phase 2 `CollateralPositionAdapter` & `HarvestAndRepay`, JSON exports, `CheckInvariants` | `1` unit + `3` stress filetests PASS |
| **L4** | `gno.land/r/ausd/psm` | `ConfigureAsset`/`ConfigureAssetParams`, 4-gate `SwapInToAUSD`, asymmetric `SwapOutFromAUSD`, `SweepFees` (chỉ phí aUSD, không chạm custody), `ExportPSMJSON`, `CheckInvariants` | `1` unit + `1` stress filetest PASS |

### 3.2. Cấu hình Mạng & Đồng bộ ABI 4 Tầng

| Mạng | Chain ID | Namespace | `oracle_v2` | `por_v2` |
| :--- | :--- | :--- | :--- | :--- |
| **Onyx Testnet** | `onyx-1` | `g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x` | `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/oracle_v2` *(Live 24/7)* | `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/por_v2` *(Step 0 via `scripts/deploy-por-v2-onyx.ps1`)* |
| **Mainnet** | `gnoland-1` | `nym-astro000` | `gno.land/r/nym-astro000/astrooracle/oracle_v2` *(Live)* | `gno.land/r/nym-astro000/astrooracle/por_v2` *(Live)* |
| **Local Devnet** | `dev` | *(root)* | `gno.land/r/astrooracle/oracle_v2` | `gno.land/r/astrooracle/por_v2` |

Toàn bộ 4 tầng — **Gno Realms (`gno/r/ausd/*`)**, **Go Services (`offchain/cmd/*`)**, **TypeScript SDK (`sdk/ts`)**, và **Deploy Scripts (`scripts/deploy-onyx.ps1`)** — đều đồng bộ chính xác 100% tên hàm, thứ tự tham số và lược đồ JSON:
- `branchID` chuẩn hóa chữ thường: `"ugnot"`, `"weth"`; tài sản PSM: `"ibcUSDC"`.
- Scalar CLI wrappers cho `gnokey maketx call`: `cdp_engine.RegisterBranchParams` (`21` args), `psm.ConfigureAssetParams` (`10` args), `cdp_engine.LiquidateBatch(branchID, vaultIDsCSV, packedObs)`.
- Query JSON exports: `ExportBranchesJSON()`, `ExportBranchJSON(id)`, `ExportVaultJSON(vid)`, `ExportVaultsJSON(branchID, offset, limit)`, `ExportVaultsByOwnerJSON(owner)`, `ExportRateCurveJSON(branchID, bandBps)`, `ExportSolvencyStatelessJSON(packedFeeds)`, `ExportPoolJSON(branchID)`, `GetDepositorPositionJSON(branchID, user)`, `ExportPSMJSON()`, `ExportTokenJSON()`, `BridgeStatus(reserveID)`.

---

## 4. Cơ chế Vận hành & Toán học Cốt lõi

![Cơ chế Giữ Peg hai chiều và Dòng tiền Thực của aUSD](./assets/ausd-peg-flywheel.jpg)

Mọi phép tính trong `p/ausd/fp` và `p/ausd/math` đều dùng **100% số nguyên xác định (`uint64`, `types_v2.U128`, trung gian 192-bit từ `math/bits`) — tuyệt đối KHÔNG dùng `float32`/`float64` hay `math.Pow`**. Quy tắc làm tròn vàng luôn nghiêng về an toàn giao thức: giá trị trả ra cho người dùng làm tròn xuống (`Floor`), nghĩa vụ nợ / phí / điều kiện MCR làm tròn lên (`Ceil`).

### 4.1. Định giá Tài sản Thế chấp & Tỷ lệ Bảo chứng (`ICR` / `TCR`)

Với lượng tài sản thế chấp `coll` (độ chính xác `collDec` bất kỳ: `6`, `8`, `18`...), giá oracle `priceUsd8` (`1e8`, bắt buộc `Decimals == 8`), và tổng nợ hiệu dụng `totalDebtAusd` (`1e6`, bao gồm gốc nợ + nợ phân bổ lại + lãi tích lũy + `LiqGasReserveAusd = 10 aUSD`):

```text
CollValueUsd8 = floor(coll * priceUsd8 / 10^collDec)
AccruedInterest = ceil(PrincipalDebt * AnnualRateBps * dt / (10_000 * 31_536_000))
ICR_bps = floor(CollValueUsd8 * 100 / TotalDebtAusd)    // vì BpsScale / UsdToAusdFactor = 10_000 / 100 = 100
```

| Tham số rủi ro | Branch `"ugnot"` (Native) | Branch `"weth"` (Bridged + PoR) | Branch `"watom"` (Phase 2) | Phase 2 CLMM LP NFT (`LP_NFT_FUTURE`) |
| :--- | :---: | :---: | :---: | :---: |
| **MCR / CCR / SCR** | `150% / 180% / 115%` | `125% / 150% / 110%` | `140% / 165% / 112%` | `135% / 160% / 115%` |
| **MinDebt / LiqGasReserve** | `100 aUSD / 10 aUSD` | `100 aUSD / 10 aUSD` | `100 aUSD / 10 aUSD` | `250 aUSD / 15 aUSD` |
| **Thưởng thanh lý (SP / Keeper)** | `5.0% / 0.5%` | `4.5% / 0.5%` | `5.0% / 0.5%` | `6.0% / 1.0%` |
| **Khung lãi suất & Cooldown** | `0.50%–50.00%` / `7 ngày` | `0.50%–50.00%` / `7 ngày` | `0.50%–50.00%` / `7 ngày` | `0.50%–50.00%` *(tự trả nợ qua `HarvestAndRepay`)* |
| **PoR Guard (`por_v2`)** | Không cần (L1 Native) | `WETH_BRIDGE >= 100%` | `WATOM_BRIDGE >= 100%` | Kiểm tra theo tài sản cặp |

**Mở rộng Phase 2 (Self-Repaying GnoSwap CLMM LP NFT):** `cdp_engine` đã khai báo sẵn interface `CollateralPositionAdapter` (`ValueUsd8`, `HarvestFeesAusd`), `RegisterPositionAdapter` và `HarvestAndRepay(cur, vaultID)` để cắm trực tiếp vị thế thanh khoản GnoSwap CLMM (định giá bằng Fair-Price từ `AstroOracle`, miễn nhiễm flash-loan `Slot0`) giúp phí giao dịch tự động khấu trừ gốc nợ Vault.

### 4.2. Thị trường Lãi suất Tự chủ, Hàng chờ Redemption AVL & Cooldown 7 Ngày

- **Hàng chờ Redemption `O(log N + k)`:** Mọi Vault mở trong một nhánh được lập chỉ mục trong cây `SortedVaultIndex` (`avl.Tree`) theo khóa cố định độ dài `"%06d:%020d"` (`AnnualRateBps:VaultID`). Khi `Redeem` thực thi, giao thức duyệt từ lãi suất thấp nhất tăng dần (tối đa `maxIterations`, mặc định `50` Vault/TX) và trừ nợ song song collateral tương ứng tại giá `oracle_v2`.
- **Phí đổi lãi suất chống spam (7-Day Upfront Cooldown):** Nếu chủ Vault đổi lãi suất trước khi đủ `604,800s` (7 ngày), hệ thống tính phí trả trước bằng đúng 7 ngày lãi suất theo mức lãi mới (`ceil(debt * newRateBps * 604800 / (10000 * 31536000))`), đồng thời áp dụng đầy đủ kiểm tra `MCR`, `CCR`, `DebtCap`, `por_guard` và `Oracle Safe Mode`.
- **Auto-Rate Delegate không lưu ký:** Chủ Vault ủy quyền cho `ausd-keeper` (hoặc chiến lược tự động) trong biên `[minRateBps, maxRateBps]` bằng `SetRateDelegate`. Delegate **chỉ** gọi được `UpdateDelegatedRate` sau khi hết cooldown 7 ngày — bị từ chối tuyệt đối ở `AdjustVault`/`CloseVault` nên không bao giờ chạm tới collateral hay nợ gốc.
- **Suy giảm hàm mũ thuần số nguyên cho `RedeemBaseRateBps` (Bán rã 12h):**
  - Với `k = dt / halfLife` (`halfLife = 43200s`) và `r = dt % halfLife`:
    `y = floor(r * 693_147_180_559_945_309 / halfLife)`, tính `F = exp(-y / 1e18)` bằng chuỗi Taylor số nguyên đan dấu `term_n = floor(term_{n-1} * y / (1e18 * n))` đến khi `term_n == 0`, rồi tính `decayed = floor(base * F / 1e18) >> k`.
  - Khi redeem lượng `redeemedAusd` trên tổng nợ nhánh `branchDebt`: `delta = ceil(redeemedAusd * 5000 / branchDebt)`, `RedeemFeeBps = clamp(MinRedeemFeeBps + newBase, 50, 500)`. Phí thu bằng collateral chuyển `100%` vào `ProtocolReserve`.

### 4.3. Stability Pool O(1) (`P/S/B/Epoch/Scale`), Phân bổ Lãi `75/15/10` & Debt Redistribution

- **Phân bổ Dòng tiền Thực (Real Yield — không token lạm phát):**
  - **`75%`** lãi vay `aUSD` -> Stability Pool Depositors (chia tức thì qua hệ số `B[epoch][scale]`, làm tròn `Floor`).
  - **`15%`** -> `ProtocolReserve` (quỹ bảo hiểm nợ xấu 1:1, nhận thêm phần dư làm tròn để bảo toàn tổng `sp + reserve + eco == fee`).
  - **`10%`** -> `EcosystemTreasury` (trả phí `AstroOracle fee_escrow` và hạ tầng vận hành).
- **Thuật toán Thanh lý 3 lớp trong `LiquidateBatch`:**
  1. **Lớp 1 — Stability Pool O(1):** `cdp_engine` chuyển collateral (chiết khấu `+5%` / `+4.5%`) sang `stability_pool`, sau đó gọi `OffsetDebt`. Pool cập nhật:
     - `SDelta = floor(floor((coll * 1e18 + LastCollError) / TD) * P / 1e18)`
     - `loss = ceil(debt * 1e18 / TD)` (**tuyệt đối không refund `LastDebtError`** để bảo đảm `sum(I * P / P_u) <= TD`), `npf = 1e18 - loss`.
     - **Scale Guard:** Nếu `newP = floor(P * npf / 1e18) < 1e9`, nhân lên `1e9` và tăng `Scale++` (tối đa 2 lần trong một offset), bảo đảm bất biến cứng `1e9 <= P <= 1e18`. Khi cạn `100%` pool (`debt == TD` hoặc `npf == 0`), tăng `Epoch++`, đặt lại `Scale = 0`, `P = 1e18`.
     - **GNO-H4 Empty-Pool Dust Sweep (`sweepEmptyPool`):** Tách riêng `CurrentEpochDepositors` (dọn sạch dust aUSD gốc ngay khi epoch hiện tại trống) và `ActiveDepositors` (chỉ dọn dust collateral/yield khi mọi depositor ở mọi epoch trước đã rút/claim xong — không bao giờ làm mất phần thưởng chưa claim từ epoch cũ).
  2. **Lớp 2 — Debt Redistribution (`L_Coll` / `L_Debt`):** Nếu Stability Pool của nhánh cạn, phần nợ và collateral còn dư được phân bổ tỷ lệ O(1) sang các Vault khỏe **trong cùng nhánh** (làm tròn `Floor` cho collateral nhận, `Ceil` cho nợ gánh).
  3. **Lớp 3 — Protocol Reserve & Branch Shutdown:** Nếu không còn Vault khỏe nào, `ProtocolReserve` bù lỗ; nếu `BranchTCR < SCR` (`115%` / `110%`) hoặc cầu nối `por_v2` mất bảo chứng, bất kỳ ai đều có thể gọi `TriggerBranchShutdown` đóng băng giá và chia lại collateral theo tỷ lệ công bằng qua `RedeemFromShutdownBranch`.

### 4.4. Cơ chế Giữ Peg Hai Chiều & 4-Gate Capped PSM (`r/ausd/psm`)

- **Khi `aUSD < $1.00` (ví dụ `$0.988`):** Arbitrageur mua `aUSD` và gọi `Redeem()` (phí tối thiểu `0.50%`) hoặc `PSM SwapOutFromAUSD` (phí `0.10%`) để thu lợi ngay và đốt bớt cung; đồng thời chủ Vault nâng lãi suất -> APR Stability Pool tăng -> hút dòng tiền mua `aUSD` nạp SP.
- **Khi `aUSD > $1.00` (ví dụ `$1.012`):** Người giữ `GNOT`/`wETH` vay thêm `aUSD` bán ra DEX, hoặc người giữ `ibcUSDC` dùng `SwapInToAUSD` (trong hạn mức `<= 25%` cung) khóa trần giá quanh `$1.001`.
- **4 Cổng an toàn đồng thời của `SwapInToAUSD`:**
  1. `!paused && !cfg.PausedIn`
  2. `por_guard.AssertBridgeHealthy(cfg.PoRReserveID)` (`IBCUSDC_BRIDGE >= 100%`)
  3. `por_guard.CheckPSMCollateralPrice` xác nhận `USDC/USD >= $0.985` (ngược lại panic `ErrStablecoinDepegged` + emit `PSMDepegGuardTripped`) và `!OracleSafeMode`
  4. `MintedAusd + grossAusd <= min(HardCapAusd, floor(ausd.TotalSupply() * MaxSupplyBps / 10000))`

---

## 5. Kiến trúc Bảo mật, Mạch ngắt `por_v2` & Nhật ký Audit/Fuzzing

![Mạch ngắt Proof-of-Reserve por_v2 bảo vệ aUSD trước sự cố Bridge Exploit](./assets/ausd-por-shield.jpg)

### 5.1. Luồng Phản ứng Tự động khi Cầu nối `wETH` Bị Khai thác (`92%` Backing)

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
    Guard-->>Attacker: PANIC ErrBridgeUnhealthy (Chặn tức thì)
    User->>Engine: OpenVaultUgnot(...) / AdjustVault("ugnot", ...)
    Engine-->>User: Thành công 100% (Cô lập nhánh tuyệt đối)
    User->>Engine: TriggerBranchShutdown("weth") -> RedeemFromShutdownBranch
    Engine-->>User: Chia lại wETH theo tỷ lệ công bằng, ugnot không bị ảnh hưởng
```

> **Quy tắc ngữ nghĩa quan trọng với `por_v2`:** `cdp_engine` và `psm` chỉ tiếp nhận tài sản bridge **đã tồn tại sẵn** trên Gno.land nên không làm tăng nợ lưu hành của cầu nối. Vì vậy `por_guard` **luôn truyền `mintAmountScaled = 0`** vào `por_v2.AssertMintAllowed(reserveID, 0)` để kiểm tra trọn vẹn 5 điều kiện sống còn (đã cấu hình, không pause thủ công, không `AutoPaused`, chứng thực còn hạn `<= MaxAgeSec`, và `BackingRatioBps >= MinBackingBps` + nằm trong `MintCapScaled`).

### 5.2. Bảy Bất biến Bảo mật được Kiểm chứng Tự động (`CheckInvariants()`)

Hàm `CheckInvariants()` (gọi trực tiếp qua `vm/qeval`, `ausd-solvency` và trong mọi test/filetest) kiểm tra đồng thời:

1. **Khớp cung – nợ & bảo chứng:** Tổng cung `ausd.TotalSupply()` phản ánh chính xác tổng nợ CDP (`TotalPrincipalDebt` + `totalGasReserveAusd`), lượng mint PSM (`psm.TotalMintedAusd`), và dự trữ giao thức, không phát sinh `aUSD` vô căn cứ.
2. **Bảo chứng vật lý Bank & GRC-20:** Số dư `ugnot` thực trên `banker` và số dư GRC-20 thực trên `grc20reg` tại `cdp_engine`, `stability_pool` và `psm` luôn lớn hơn hoặc bằng tổng nghĩa vụ lưu ký + dự trữ phí.
3. **Cô lập nhánh tuyệt đối:** `stability_pool("ugnot")` không thể bị rút cho `"weth"`; `TriggerBranchShutdown("weth")` không tác động tới `"ugnot"`.
4. **Bảo toàn Stability Pool O(1):** `1e9 <= P <= 1e18`, `sum(CompoundedDeposit) <= TotalDeposits`, `sum(CollGain) <= TotalCollateralHeld`, `sum(YieldGain) <= TotalYieldReserve`, đồng bộ chính xác `ActiveDepositors` & `CurrentEpochDepositors`.
5. **Chống thao túng Oracle (`GNO-C4`, `GNO-M8b`, `GNO-L6`):** Bắt buộc `Decimals == 8`, `Price > 0`, chống replay tick cũ, guard độ lệch khi `RoundID == 0`, TWAP chống thao túng và Oracle Safe Mode (chỉ khóa mở rộng nợ, luôn mở `Repay` / `AddCollateral` / `CloseVault`).
6. **Chống giả mạo `OriginSend` xuyên realm:** Mọi hàm nhận `ugnot` kiểm tra cứng `cur.Previous().IsUserCall()` trước khi đọc `unsafe.OriginSend()`.
7. **Không có Backdoor Admin:** Không tồn tại bất kỳ hàm nào cho phép `Admin` hay `Guardian` rút tài sản thế chấp của Vault, tài sản của Stability Pool hay tài sản lưu ký trong PSM. `SweepFees` của PSM chỉ rút `accruedFeesAusd`; chuyển giao Admin bắt buộc 2 bước `ProposeAdmin -> AcceptAdmin`.

### 5.3. Nhật ký Minh bạch 4 Lỗ hổng Thực tế Đã Phát hiện & Vá qua Fuzzing / Audit Nội bộ

Trong quá trình kiểm toán chéo và fuzzing liên tục trước khi hoàn thiện MVP, đội ngũ đã tự phát hiện và vá triệt để 4 lỗ hổng thực tế — tất cả đều đã có regression test cố định trong repo:

| Mức độ | Mã / Vị trí | Mô tả lỗ hổng phát hiện | Cách khắc phục & Regression Test |
| :---: | :--- | :--- | :--- |
| **CRITICAL** | `#43` `cdp_engine/engine.gno` (`AdjustVault`, `UpdateDelegatedRate`) | Phí đổi lãi suất trong cooldown 7 ngày được cộng vào `v.PrincipalDebt` và **mint `aUSD` thật** (75% vào Stability Pool), nhưng nhánh `expanding` ban đầu chỉ kiểm tra `mintAusd > 0 \|\| withdrawColl > 0`. Kẻ tấn công nạp SP rồi đảo lãi suất `4999 <-> 5000 bps` liên tục có thể đúc `aUSD` không bảo chứng vượt MCR/DebtCap ngay cả khi pause hoặc `por_v2` bị kích hoạt. | Đưa `inCooldownFee` vào `expanding` trong `AdjustVault` (ép buộc đầy đủ `paused`, `MintPaused`, `por_guard`, `oracle_adapter`, `DebtCap`, `MCR`/`CCR`) và cấm `UpdateDelegatedRate` chạy trong cooldown 7 ngày. Kiểm chứng tại `cdp_engine_test.gno` & `por_bridge_guard_filetest.gno`. |
| **HIGH** | `#14` `p/ausd/math/stability_pool.gno` (`SPOffset`) | Fuzzer Go (`FuzzStabilityPoolConservation`, corpus `76dd7d3b7c583311`) phát hiện hoàn trả `LastDebtError` trong một lần offset cực sâu (`TD - 1`) làm `npf` lớn hơn tỷ lệ thực `(TD-debt)/TD`, khiến tổng quyền nhận collateral sau depletion vượt quá collateral thực có trong pool (`827.31e12 > 826.74e12`). | Loại bỏ hoàn trả `LastDebtError`, luôn dùng `loss = ceil(debt * 1e18 / TD)` đúng công thức gốc spec §2.3.3. Đạt `4.45M+` lượt fuzz `0` vi phạm; cố định tại `TestSPDeepOffsetNoRefundRegression` (Gno) và `TestSPDebtErrorRefundOverDistributes` (Go). |
| **MED** | `#9` `p/ausd/types/types.gno` (`BranchConfig.Validate`) | Phép cộng `uint64` chưa kiểm tra tràn (`LiqSPBonusBps + LiqKeeperTipBps` và `BpsScale + ...`) cho phép cấu hình thưởng thanh lý cực đại wrap-around về số nhỏ, vượt qua bất biến quản trị `RISK_AND_TOKENOMICS §5`. | Kiểm tra từng trường `<= MaxLiqBonusBps` và cộng qua `fp.AddU64` + hạ `MaxCollateralDecimals` về `24`. Cố định test wrap-around trong `types_test.gno`. |
| **MED** | `#43` `cdp_engine/operations.gno` (`RedeemFromShutdownBranch`) | Khi `collOut` bị chặn bởi lượng collateral còn lại (`TotalCollateral`), hợp đồng vẫn đốt toàn bộ `ausdAmount` đầu vào thay vì đốt tương ứng phần collateral thực nhận. | Tính lại `ausdToBurn = ceil(collOut * 1e18 / ratio)` (chặn `<= ausdAmount`). Cố định regression test `600 -> 500 aUSD` trong `por_bridge_guard_filetest.gno`. |

> Chi tiết đối chiếu đầy đủ mọi lớp bảo mật (`GNO-C1..C5`, `GNO-H1..H6`, `GNO-M1/M8b/L6`, Broadcaster hardening) xem tại [SECURITY_AUDIT_CHECKLIST.md](./SECURITY_AUDIT_CHECKLIST.md).

---

## 6. Kiến trúc Full-Stack Off-Chain Go (`0-dep`), `@ausd/sdk` & Giao diện White-Blue Web dApp

### 6.1. Hệ thống Dịch vụ Go Off-Chain (`offchain/` — `CGO_ENABLED=0`, 0 Thư viện Ngoài)

Toàn bộ `offchain/` chỉ dùng **Go standard library (`go list -m all` = 0 third-party dependencies)**, biên dịch ra binary tĩnh đa nền tảng không cần CGO:

- **`pkg/mathfuzz`:** Bản cài đặt toán học đối chiếu từng bit (bit-exact parity) với `gno/p/ausd/{fp,math}` cùng `13` fuzz target (`FuzzMulDivU128x64`, `FuzzStabilityPoolConservation`, `FuzzRedistributionConservation`, `FuzzBaseRateDecay`, `FuzzICRRounding`...).
- **`pkg/gno` & `pkg/oracle`:** ABCI RPC failover client (`vm/qeval`, `block_results` lọc bỏ TX lỗi), `gnokey` broadcaster tuần tự hóa bằng `sendMu` (timeout `30s`, chống flag injection `-flag=value` + `--`, regex nghiêm ngặt, mật khẩu chỉ qua stdin/`0600` file), và HTTP client `/api/pull` + `/api/por` có giới hạn payload `2 MB` và tự tính lại `BackingRatioBps`.
- **`cmd/ausd-keeper` (`pkg/keeper`):** Theo dõi phân trang Vault (`ExportVaultsJSON`), tính ICR thực không dùng float, gom các Vault `< MCR` sắp xếp từ ICR thấp nhất gửi `LiquidateBatch(branchID, csvIDs, packedObs)` (mặc định `-dry-run=true`), đồng thời chạy vòng lặp **Auto-Rate Delegate** tự giữ khoảng đệm an toàn trên vùng `15%` nợ dễ bị redeem nhất (tôn trọng cooldown 7 ngày).
- **`cmd/ausd-indexer` (`pkg/indexer` + `pkg/store`):** Lập chỉ mục `BlockEvents` với bộ lọc allow-list `ev.PkgPath` chống giả mạo sự kiện (`PoRCircuitBreakerTripped`, `PSMDepegGuardTripped`), lưu snapshot nguyên tử (`0600`/`0700`) và mở REST API (`/branches`, `/vaults`, `/rate-curve`, `/sp`, `/psm`, `/por`, `/solvency`, `/events`, `/health`, `/metrics`).
- **`cmd/ausd-solvency` (`pkg/solvency`):** Kéo bundle chữ ký tươi từ `AstroOracle`, gọi `ExportSolvencyStatelessJSON` + `CheckInvariants()` trên cả 3 realm cốt lõi (`cdp_engine`, `stability_pool`, `psm`), tính `scr_headroom_bps` và digest chuẩn `ASTRO_POR_V1`, xuất cảnh báo Prometheus (`deploy/alerts.yml`).

### 6.2. TypeScript SDK (`sdk/ts/` — `@ausd/sdk`, 0 Runtime Dependencies)

- Cấu hình sẵn 3 mạng (`onyx-1`, `gnoland-1`, local `gnodev`) kèm `derivePkgAddress` khớp chuẩn `gnolang.DerivePkgCryptoAddr`.
- Bộ giải mã `vm/qeval` đầy đủ kiểu cho `cdp_engine`, `stability_pool`, `psm`, `ausd`, `por_guard`, `por_v2`, cùng toán học đối chiếu bit-exact `decayBaseRateBps` và `evaluatePoRHealth`.
- **Adena 1-Popup Atomic Multi-Message Builders:** Tự động ghép `Approve` + `OpenVaultGRC20` / `AdjustVault` / `CloseVault` / `DepositSP` / `Redeem` / `SwapInToAUSD` / `SwapOutFromAUSD` kèm `packedObs` tươi trong một cửa sổ ký Adena duy nhất.

### 6.3. Giao diện Web dApp Institutional White & Royal Blue (`web/` — React 19 + Vite + Tailwind + Adena)

Thiết kế giao diện sáng chuẩn tổ chức (**White & Royal Blue** `#FFFFFF` / `#F4F8FF` / `#0B63F6`), hỗ trợ chuyển đổi tức thì giữa **Interactive Sandbox Demo** (chạy trọn vẹn mọi kịch bản stress-test ngay trên trình duyệt không cần ví), **Onyx-1 Live RPC**, và **Local `gnodev`**, gồm 6 trang chuyên biệt:

1. **Overview (Homepage):** Giới thiệu kiến trúc 5 lớp, 4 KPI sống động, 4 trụ cột đột phá, và lối tắt hành động.
2. **Vaults (Borrow `aUSD`):** Quản lý nhánh `GNOT` & `wETH`, thanh **Redemption Risk Bar** hiển thị % nợ đứng trước bạn theo thời gian thực, bật/tắt **Auto-Rate Delegate**, xem trước manifest 1-popup Adena.
3. **Stability Pool (Earn):** Theo dõi APR thực (`75%` borrow interest + chiết khấu thanh lý), nạp/rút `aUSD`, claim collateral và `Compound Yield`.
4. **Redeem & Capped PSM:** So sánh trực tiếp chi phí thoát peg (`Redeem` vs `PSM SwapOut`) và hiển thị 4 đèn trạng thái cổng an toàn PSM (`PoR >= 100%`, `USDC >= $0.985`, `<= 25% Supply`, `Hard Cap`).
5. **PoR & Solvency Monitor:** Giám sát trực tiếp `WETH_BRIDGE` & `IBCUSDC_BRIDGE`, trạng thái `CheckInvariants()`, trình giả lập tương tác **Bridge Exploit (`92%`)** & **USDC Depeg (`$0.95`)**, và nút **"Use aUSD on AstroPerp"**.
6. **Platform Docs:** Tài liệu tương tác tích hợp ngay trong dApp với 4 sơ đồ minh họa và toàn bộ thông số giao thức.

---

## 7. Bảng So sánh Đối chiếu & Lộ trình Mainnet `gnoland-1`

### 7.1. So sánh Đối chiếu Kiến trúc

| Tiêu chí | **aUSD (Gno.land)** | MakerDAO / Sky (DAI/USDS) | Liquity V1 (LUSD) | Liquity V2 (BOLD) | L1-Only CDP đơn giản |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Cô lập rủi ro theo từng nhánh tài sản** | Có (`ugnot`, `wETH`, `wATOM`, LP NFT) | Không (dùng chung bảng cân đối) | Chỉ 1 tài sản (ETH) | Có | Chỉ 1 tài sản L1 |
| **Mạch ngắt PoR cầu nối tự động on-chain** | **Có (`por_v2` `AssertMintAllowed(id, 0)`)** | Không (chờ governance biểu quyết) | Không dùng bridge | Không có PoR cầu nối | Không |
| **PSM có trần động + Depeg Guard** | **Có (`<= 25%`, chặn `< $0.985`, SwapOut luôn mở)** | Từng vượt `> 50%` USDC (ảnh hưởng SVB 2023) | Không có PSM | Không có PSM | Không |
| **Lãi suất thị trường + Ủy quyền không lưu ký** | **Có (User-set + `Auto-Rate Delegate`)** | Governance đặt thủ công | Phí cố định `0%` (khó giữ peg dài hạn) | User-set + Delegate | Cố định / Admin đặt |
| **Chống lỗi triệt tiêu độ chính xác SP (`02/2025`)** | **192-bit `P/S/B/Epoch/Scale` no-refund (`4.45M+` fuzz)** | Không dùng SP | Có `Scale`/`Epoch` (V1) | Từng gặp lỗi ở nhánh phụ 02/2025 | Dễ tràn/kẹt dust |
| **Xác định 100% trên GnoVM (0 float, 0 C-dep)** | **Có (100% integer + pure Go stdlib)** | EVM | EVM | EVM | Tùy triển khai |

### 7.2. Lộ trình Triển khai Mainnet `gnoland-1`

- **Giai đoạn 1 — Hackathon MVP & Onyx Testnet (`onyx-1`):** Hoàn thành 100% codebase & kiểm thử 4 tầng; thực thi Step 0 (`scripts/deploy-por-v2-onyx.ps1`) và deploy tuần tự L1–L4 (`scripts/deploy-onyx.ps1 -Bootstrap`) lên `onyx-1` dưới namespace `g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x`, chạy live `ausd-keeper` & `ausd-solvency`.
- **Giai đoạn 2 — Phase 2 Expansion (Tháng 1–2 sau Hackathon):** Kích hoạt nhánh **GnoSwap CLMM LP NFT Self-Repaying** qua `CollateralPositionAdapter` & `HarvestAndRepay`, nâng cấp `oracle_adapter` hỗ trợ `oracle_v3` Merkle batch proofs (giảm `34.4x` gas cho batch liquidation), và mở rộng marketplace chiến lược `Auto-Rate Delegate`.
- **Giai đoạn 3 — Mainnet `gnoland-1` & Interchain (Tháng 3–6):** Kiểm toán bảo mật độc lập toàn bộ `p/ausd/*` & `r/ausd/*`, triển khai chính thức dưới namespace `nym-astro000`, kết nối tài sản cầu nối chính thống Union ZK-IBC (`wETH`, `wATOM`, `ibcUSDC`), chuyển giao quyền Admin sang GovDAO / Multisig qua `ProposeAdmin -> AcceptAdmin`, và tích hợp `aUSD` làm tài sản ký quỹ chuẩn trên `AstroPerp v3`.

---

### Tài liệu Kỹ thuật Liên quan

- [Đặc tả Kỹ thuật Chi tiết (`TECHNICAL_SPEC.md`)](./TECHNICAL_SPEC.md)
- [Mô hình Rủi ro & Tokenomics (`RISK_AND_TOKENOMICS.md`)](./RISK_AND_TOKENOMICS.md)
- [Kế hoạch Triển khai MVP & Onyx Step 0 (`MVP_IMPLEMENTATION_PLAN.md`)](./MVP_IMPLEMENTATION_PLAN.md)
- [Bảng Kiểm toán Bảo mật (`SECURITY_AUDIT_CHECKLIST.md`)](./SECURITY_AUDIT_CHECKLIST.md)
- [Hồ sơ Nộp giải DoraHacks (`DORAHACKS_SUBMISSION.md`)](./DORAHACKS_SUBMISSION.md)
