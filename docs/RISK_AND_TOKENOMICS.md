# Mô hình Rủi ro, Cơ chế Giữ Peg & Tokenomics — aUSD

Tài liệu này quy định các thông số rủi ro khởi điểm, cơ chế giữ tỷ giá `\$1.00`, phân bổ dòng tiền thực (Real Yield), và phân tích phản ứng hệ thống dưới 4 kịch bản căng thẳng (stress tests) cho giao thức **aUSD** trên `onyx-1` và `gnoland-1`.

---

## 1. Bảng Thông số Rủi ro Theo Từng Nhánh Thế chấp

### 1.1. Các nhánh CDP (Isolated Collateral Branches)

| Thông số | Branch 1: Native `ugnot` *(MVP)* | Branch 2: Bridged `wETH` *(MVP Testnet / Union IBC)* | Branch 3: Bridged `wATOM` *(Phase 2)* | Branch 4: GnoSwap `GNOT/aUSD` LP NFT *(Phase 2)* |
| :--- | :---: | :---: | :---: | :---: |
| **Loại nhánh (`BranchKind`)** | `NATIVE_UGNOT` | `BRIDGED_GRC20` | `BRIDGED_GRC20` | `LP_NFT_FUTURE` |
| **Oracle Feed (`oracle_v2`)** | `GNOT/USD` | `ETH/USD` | `ATOM/USD` | `GNOT/USD` *(Fair-Price)* |
| **PoR Guard (`por_v2`)** | Không cần *(Native L1)* | `WETH_BRIDGE` (`MinBacking >= 100%`) | `WATOM_BRIDGE` (`MinBacking >= 100%`) | Kiểm tra theo tài sản cặp |
| **MCR (Ngưỡng thanh lý)** | `150%` (`15000 bps`) | `125%` (`12500 bps`) | `140%` (`14000 bps`) | `135%` (`13500 bps`) |
| **CCR (Ngưỡng Recovery / Cấp báo)** | `180%` (`18000 bps`) | `150%` (`15000 bps`) | `165%` (`16500 bps`) | `160%` (`16000 bps`) |
| **SCR (Ngưỡng Shutdown nhánh)** | `115%` (`11500 bps`) | `110%` (`11000 bps`) | `112%` (`11200 bps`) | `115%` (`11500 bps`) |
| **Nợ tối thiểu (`MinDebtAusd`)** | `100 aUSD` | `100 aUSD` | `100 aUSD` | `250 aUSD` |
| **Cọc gas thanh lý (`LiqGasReserve`)** | `10 aUSD` | `10 aUSD` | `10 aUSD` | `15 aUSD` |
| **Thưởng thanh lý (SP / Keeper)** | `5.0%` / `0.5%` | `4.5%` / `0.5%` | `5.0%` / `0.5%` | `6.0%` / `1.0%` |
| **Khung lãi suất năm** | `0.50% – 50.00%` | `0.50% – 50.00%` | `0.50% – 50.00%` | `0.50% – 50.00%` *(tự khấu trừ từ phí swap)* |
| **Cooldown đổi lãi suất** | `7 ngày` (`604800s`) | `7 ngày` (`604800s`) | `7 ngày` (`604800s`) | `7 ngày` (`604800s`) |
| **Trần nợ nhánh (`DebtCapAusd`)** | `500,000 aUSD` *(giai đoạn đầu)* | `500,000 aUSD` | `300,000 aUSD` | `250,000 aUSD` |

> **Ghi chú về `ugnot` MCR = `150%`:** Ở giai đoạn đầu của `gnoland-1`, `GNOT` có thanh khoản mỏng hơn `ETH`/`BTC` toàn cầu nên đặt MCR khởi điểm `150%` (và CCR `180%`) giúp Stability Pool có biên an toàn `50%` để hấp thụ thanh lý trước khi phát sinh nợ xấu. Khi độ sâu thanh khoản trên GnoSwap tăng lên, thông số cho nhánh mới có thể tối ưu dần mà không làm tổn hại các nhánh đang chạy.

### 1.2. Thông số Capped PSM (`r/ausd/psm`)

| Thông số | Giá trị khởi điểm (`ibcUSDC`) | Cơ chế bảo vệ |
| :--- | :---: | :--- |
| **Oracle Feed & PoR Reserve** | `USDC/USD` + `IBCUSDC_BRIDGE` | Phải thỏa đồng thời `oracle_v2` và `por_v2` |
| **Depeg Guard (`MinFeedUsd8`)** | `98_500_000` (`\$0.985`) | Nếu `USDC/USD < \$0.985`, tự khóa `SwapInToAUSD`, giữ mở `SwapOutFromAUSD` |
| **Phí Swap In / Swap Out** | `0.10%` (`10 bps`) / `0.10%` (`10 bps`) | Có thể cấu hình tăng nhẹ phí Out nếu muốn giữ thanh khoản đệm |
| **Hard Cap tuyệt đối (`HardCapAusd`)** | `250,000 aUSD` *(Onyx/Launch)* | Chặn tập trung hóa tài sản lưu ký |
| **Dynamic Supply Cap (`MaxSupplyBps`)** | `2500 bps` (`25%` tổng cung `aUSD`) | `aUSD` luôn được bảo chứng ít nhất `75%` bởi tài sản phi tập trung/overcollateralized |

---

## 2. Cơ chế Giữ Peg Hai Chiều (`\$1.00`)

`aUSD` không dùng cơ chế "algo stablecoin không bảo chứng", mà kết hợp **3 vòng phản hồi tự động theo thị trường**:

### 2.1. Bảo vệ Sàn dưới (`aUSD < \$1.00`)
Khi `aUSD` giao dịch tại `\$0.988` trên GnoSwap:
1. **Redemption Arbitrage (Sàn cứng):** Nhà kinh doanh chênh lệch giá mua `aUSD` giá `\$0.988`, gọi `cdp_engine.Redeem()` trả phí `0.50%` (tổng chi phí `\$0.993`) để nhận đúng `\$1.00` giá trị `GNOT` hoặc `wETH` -> thu lãi ròng `~0.7%` tức thì, đồng thời **đốt bớt cung `aUSD`**.
2. **PSM Outflow (Nếu có `ibcUSDC` dự trữ):** Đổi `1 aUSD -> 0.999 ibcUSDC` trực tiếp không trượt giá.
3. **Vòng lặp Lãi suất -> Stability Pool:** Lệnh `Redeem` cắt nợ vào các Vault có lãi suất thấp nhất -> buộc người vay nâng lãi suất để né hàng chờ -> **APR của Stability Pool tăng ngay lập tức** -> thu hút dòng tiền ngoài mua `aUSD` trên DEX nạp vào Stability Pool hưởng lãi cao -> kéo giá `aUSD` về `\$1.00`.

### 2.2. Bảo vệ Trần trên (`aUSD > \$1.00`)
Khi `aUSD` giao dịch tại `\$1.012` trên GnoSwap (do nhu cầu margin trên `AstroPerp` tăng mạnh):
1. **Borrow & Sell Arbitrage:** Người nắm giữ `GNOT`/`wETH` mở Vault đặt lãi suất thấp (ví dụ `1%–2%`), đúc `aUSD` ở giá `\$1.00` và bán ra trên GnoSwap ở giá `\$1.012`.
2. **PSM Inflow (Nếu trong trần `25%`):** Nạp `1 ibcUSDC` nhận `0.999 aUSD` và bán ra ở `\$1.012` -> khóa trần giá sát `\$1.001` khi còn hạn mức PSM.

---

## 3. Phân bổ Dòng tiền Thực (Real Yield & Tính Bền vững)

Giao thức **không cần in token lạm phát vô hạn** để trợ giá thanh khoản:

```text
100% Lãi vay aUSD (từ người mở Vault) + Phí đổi lãi suất sớm
  ├── 75% ──► Stability Pool Depositors (chia theo block qua hệ số B trong O(1))
  ├── 15% ──► Protocol Reserve / Bad-Debt Insurance Fund (bù lỗ khẩn cấp 1:1)
  └── 10% ──► Oracle & Ecosystem Treasury (trả phí AstroOracle fee_escrow + vận hành keeper)

100% Redemption Fee + 100% PSM Swap Fee
  └── 100% ─► Protocol Reserve (tăng lớp đệm dự phòng rủi ro hệ thống)
```

- **Quyền lợi Keeper Thanh lý:** Nhận `LiqGasReserve` (`10 aUSD`) + `LiqKeeperTipBps` (`0.5%` giá trị tài sản thế chấp thanh lý), đảm bảo luôn có động lực chạy `ausd-keeper` phi tập trung ngay cả khi phí gas mạng tăng cao.

---

## 4. Phân tích 4 Kịch bản Căng thẳng (Stress Tests)

### Kịch bản 1: Giá `GNOT` sập `-50%` trong vài giờ
- **Phản ứng lớp 1 (Stability Pool):** Các Vault có `ICR < 150%` lập tức bị `ausd-keeper` gọi `LiquidateBatch`. `stability_pool` đốt `aUSD` để xóa nợ và chia đều `GNOT` chiết khấu `+5%` cho người gửi theo công thức O(1) (`P`, `S`).
- **Phản ứng lớp 2 (Scale & Epoch Guard):** Nếu thanh lý lớn làm `P` giảm sâu dưới `1e9`, hệ thống tăng `Scale` để tránh mất độ chính xác số nguyên; nếu pool bị rút sạch `100%`, `Epoch++` và nợ dư tự động chuyển sang **Debt Redistribution** cho các Vault khỏe cùng nhánh `ugnot` (không ảnh hưởng nhánh `wETH`).
- **Phản ứng lớp 3 (Branch Shutdown):** Nếu `TCR` của nhánh `ugnot` tụt xuống dưới `SCR = 115%`, bất kỳ ai cũng có thể kích hoạt `TriggerBranchShutdown` đóng băng giá và chia lại `GNOT` công bằng cho toàn bộ holder `aUSD`.

### Kịch bản 2: Cầu nối `wETH` bị hack bên Ethereum (dự trữ thực chỉ còn `92%` so với lượng token wrapped trên Gno.land)
- **Phản ứng của `por_v2`:** Mạng lưới signer M-of-N Ed25519 đẩy bản tin `UpdateReservePacked("WETH_BRIDGE", ...)` báo `BackingRatioBps = 9200 < MinBackingBps (10000)`. `por_v2` tự động bật `AutoPaused = true` và phát sự kiện `PoRCircuitBreakerTripped`.
- **Phản ứng của `aUSD`:**
  - `r/ausd/por_guard` chặn ngay tức thì mọi giao dịch `OpenVaultGRC20` hoặc `AdjustVault` (tăng nợ / rút collateral) trên nhánh `wETH` — ngăn kẻ tấn công lấy `wETH` mất bảo chứng đúc thêm `aUSD`.
  - **Không lây lan:** Nhánh `ugnot` và PSM hoạt động **bình thường 100%**.
  - Nếu bridge không phục hồi dự trữ sau thời gian ân hạn, Admin/Guardian hoặc cơ chế khẩn cấp kích hoạt cô lập/thanh lý có trật tự riêng nhánh `wETH`.

### Kịch bản 3: `USDC` mất peg về `\$0.95` trên thị trường (tương tự khủng hoảng SVB 2023)
- **Phản ứng của `por_guard` + `psm`:**
  - Khi `USDC/USD` trên `AstroOracle` xuống dưới `\$0.985` (`MinFeedUsd8 = 98_500_000`), hàm `CheckPSMCollateralPrice` trong `por_guard` panic `ErrStablecoinDepegged` ngay khi có TX gọi `SwapInToAUSD`.
  - **Kết quả:** Không ai có thể dùng `USDC` giá `\$0.95` để đúc `1.00 aUSD`. Trong khi đó, `SwapOutFromAUSD` vẫn mở để người dùng muốn thoát vị thế `ibcUSDC` tự thực hiện, còn `aUSD` giữ nguyên bảo chứng bởi `ugnot` và `wETH`.

### Kịch bản 4: `aUSD` trượt về `\$0.97` trên GnoSwap do bán tháo cục bộ
- **Phản ứng:**
  1. Arbitrageur lập tức dùng `Redeem()` mua `aUSD` giá `\$0.97` đổi lấy `\$0.995` tài sản thế chấp (lãi ngay `+2.5%`), đốt thẳng lượng `aUSD` dư thừa trên DEX.
  2. Tỷ lệ `RedeemBaseRateBps` tăng lên theo khối lượng redeem để điều tiết nhịp rút tài sản đột ngột, sau đó tự giảm dần theo hàm mũ bán rã `12 giờ` khi thị trường ổn định lại.
  3. Các Vault lãi suất thấp bị redeem buộc phải điều chỉnh tăng lãi (hoặc `ausd-keeper` tự nâng qua `RateDelegate`), kéo APR Stability Pool tăng vọt và thu hút lực mua `aUSD` mới.

---

## 5. Giới hạn Quản trị (Bounded Governance Invariants)

Để bảo vệ người dùng khỏi rủi ro quản trị tập trung:
- **Khóa cứng biên độ tham số:** Ngay cả `Admin` (sau này chuyển cho `GovDAO` / Multisig qua 2 bước `ProposeAdmin -> AcceptAdmin`) cũng **không được phép**:
  - Đặt `MCR < 110%` hoặc `SCR >= MCR`.
  - Đặt `RateCooldownSec > 14 ngày`.
  - Đặt `PSM MaxSupplyBps > 50%` (`5000 bps`).
  - Rút bất kỳ khoản tiền gửi nào của người dùng trong `cdp_engine`, `stability_pool`, hoặc `psm` (chỉ được phép thu `ProtocolReserve` khi có quyết định bù nợ xấu hoặc `SweepFees` đối với doanh thu phí hợp lệ).
