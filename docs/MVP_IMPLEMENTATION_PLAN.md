# Kế hoạch Triển khai MVP — aUSD (14 Ngày Hackathon + Onyx Step 0)

Tài liệu này là lộ trình thực thi chi tiết để xây dựng, kiểm thử và triển khai **aUSD** lên Gno.land Onyx Testnet (`onyx-1`) trong 14 ngày, tái sử dụng tối đa hạ tầng đã kiểm toán từ `AstroOracle`, `AstroPerpetual` và `AstroLock`.

---

## 1. Pre-Flight Step 0 (Bắt buộc trước khi Deploy `r/ausd/*` lên `onyx-1`)

Qua kiểm tra trực tiếp cấu hình mạng thực tế tại [AstroOracle/web/public/network-config.json](file:///C:/Users/Hi/AstroOracle/web/public/network-config.json):
- Trên **Mainnet (`gnoland-1`)**, `por_v2` đã được triển khai tại `gno.land/r/nym-astro000/astrooracle/por_v2`.
- Trên **Onyx Testnet (`onyx-1`)**, `oracle_v2` đã chạy live 24/7 (`gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/oracle_v2` với 4 signer / quorum 3 và 5 feed: `ATOM/USD`, `BTC/USD`, `ETH/USD`, `GNOT/USD`, `USDC/USD`), nhưng `porRealm` hiện vẫn đang trỏ bản `por` v1 cũ. Mã nguồn `por_v2` đã hoàn chỉnh tại [AstroOracle/gno/r/astrooracle/por_v2/por.gno](file:///C:/Users/Hi/AstroOracle/gno/r/astrooracle/por_v2/por.gno).

### Checklist Pre-Flight Step 0 trên `onyx-1`:
1. **Triển khai & kích hoạt `por_v2` trên `onyx-1`:**
   - Rewrite namespace `gno.land/r/astrooracle/por_v2` -> `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/por_v2` (import `types_v2` & `oracle_v2` cùng namespace `g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x`).
   - Broadcast `gnokey maketx addpkg` và chờ khối `inert` (`vm/qfile .../por_v2/gnomod.toml` trả về `module = ...`).
2. **Cấu hình 2 Reserve Feeds bảo vệ cầu nối (`ConfigureReserveFeed`):**
   - `WETH_BRIDGE`: `assetSymbol="wETH"`, `custodian="Union-ZK-IBC-Demo"`, `assetType="BRIDGED"`, `decimals=6`, `minBackingBps=10000` (`100%`), `maxAgeSec=300`, `mintCapScaled=0` *(hoặc cap mục tiêu)*.
   - `IBCUSDC_BRIDGE`: `assetSymbol="ibcUSDC"`, `custodian="Union-ZK-IBC-Demo"`, `assetType="BRIDGED"`, `decimals=6`, `minBackingBps=10000` (`100%`), `maxAgeSec=300`, `mintCapScaled=0`.
3. **Đẩy bản tin PoR khởi đầu (`UpdateReservePacked`):**
   - Ký payload `ASTRO_POR_V1` bởi tối thiểu 3/4 signer của `oracle_v2` (ví dụ `reserves=1000000000000`, `liabilities=1000000000000` -> `BackingRatioBps = 10000`) và verify `AssertMintAllowed("WETH_BRIDGE", 0) == (true, "ok")`.
4. **Kiểm tra 5 feed giá live trên `oracle_v2`:**
   - Xác nhận `GNOT/USD`, `ETH/USD`, `USDC/USD`, `ATOM/USD` đang cập nhật liên tục qua `https://www.astroteam.site/api/pull` và `https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/oracle_v2`.

---

## 2. Bản đồ Tái sử dụng Code từ Hệ sinh thái Astro (~65–70% Tái sử dụng)

| Thành phần `aUSD` mới | Nguồn tái sử dụng trực tiếp | Phần cần viết mới / điều chỉnh |
| :--- | :--- | :--- |
| `gno/p/ausd/fp` | [AstroPerpetual/gno/p/astroperp/fp/fp.gno](file:///C:/Users/Hi/AstroPerpetual/gno/p/astroperp/fp/fp.gno) | Thêm `NormalizeToScale` cho tài sản có decimals khác nhau |
| `gno/r/ausd/ausd` & `mock_bridged` | [AstroLock/.../astro_token.gno](file:///C:/Users/Hi/AstroLock/deploy/onyx/gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astro_token/astro_token.gno) | Chuyển sang `Minter` ACL (`cdp_engine`, `psm`) + `GlobalDebtCap` |
| `gno/r/ausd/oracle_adapter` | [AstroPerpetual/gno/r/astroperp/oracle_adapter/adapter.gno](file:///C:/Users/Hi/AstroPerpetual/gno/r/astroperp/oracle_adapter/adapter.gno) | Bắt buộc kiểm tra `pd.Decimals == 8` (đóng `GNO-L6`) |
| `gno/r/ausd/por_guard` | [AstroOracle/gno/r/astrooracle/por_v2/por.gno](file:///C:/Users/Hi/AstroOracle/gno/r/astrooracle/por_v2/por.gno) | Wrapper gọi `AssertMintAllowed(id, 0)` + `CheckPSMCollateralPrice` (`>= \$0.985`) |
| `gno/p/ausd/math` & `stability_pool` | Cấu trúc `fp` + bài học `GNO-H4` trong [SECURITY_AUDIT_2026-12-11.md](file:///C:/Users/Hi/AstroPerpetual/docs/SECURITY_AUDIT_2026-12-11.md) | Viết mới thuật toán `P/S/B/Epoch/Scale` O(1) + `sweepEmptyPool` |
| `gno/r/ausd/cdp_engine` & `psm` | Pattern `OriginSend` + `cross(cur)` từ `AstroLock`; `ExportSolvencyStatelessJSON` từ `AstroPerpetual` | Viết mới Vault lifecycle, AVL sorted rate queue, `LiquidateBatch`, `Redeem`, `PSM` |
| `offchain/` (`keeper`, `indexer`, `solvency`, `mathfuzz`) | [AstroPerpetual/offchain](file:///C:/Users/Hi/AstroPerpetual/offchain) | Adapt event parser sang `cdp_engine`, `stability_pool`, `psm`, thêm Auto-Rate Delegate loop |
| `sdk/ts/` & `web/` | `@astrooracle/sdk` + UI shell của `AstroPerpetual` / `AstroLock` | Viết `@ausd/sdk` + 4 trang UI (`Vaults`, `Stability Pool`, `Redeem & PSM`, `PoR Monitor`) |
| `scripts/deploy-onyx.ps1` | [AstroPerpetual/scripts/deploy-onyx.ps1](file:///C:/Users/Hi/AstroPerpetual/scripts/deploy-onyx.ps1) | Cập nhật danh sách package/realm `p/ausd/*`, `r/ausd/*` và polling `vm/qfile` |

---

## 3. Lộ trình Thực thi 14 Ngày (4 Cột mốc MVP)

### Cột mốc 1 (Ngày 1–4): Pure Math, Types & Go Parity Fuzzing
- **Công việc:**
  1. Dựng workspace `gno/gnowork.toml`, đồng bộ `p/nt/avl/v0`, `p/nt/grc20/v0`, `p/astrooracle/*` từ `AstroOracle` và `AstroPerpetual`.
  2. Triển khai `gno/p/ausd/fp`, `gno/p/ausd/types`, `gno/p/ausd/math` (ICR/TCR, lãi tích lũy, phí đổi lãi 7 ngày, Stability Pool `P/S/B/Epoch/Scale`, Debt Redistribution `L_Coll/L_Debt`, Exponential BaseRate Decay).
  3. Viết `offchain/pkg/mathfuzz` đối chiếu bit-exact với `p/ausd/math`.
- **Tiêu chí nghiệm thu (Acceptance Criteria):**
  - `gno test -v ./p/ausd/...` pass 100%, bao phủ edge case `P` vượt nhiều `Scale` và `Epoch` reset.
  - `go test ./pkg/mathfuzz -fuzz=. -fuzztime=10s` đạt 0 sai lệch, 0 panic/overflow.

### Cột mốc 2 (Ngày 5–8): On-Chain Realms & Multi-Actor Security Filetests
- **Công việc:**
  1. Triển khai `r/ausd/ausd`, `r/ausd/oracle_adapter`, `r/ausd/por_guard`, `r/ausd/mock_bridged`.
  2. Triển khai `r/ausd/stability_pool`, `r/ausd/cdp_engine`, `r/ausd/psm` kèm `Render(path)` cho GnoWeb và `CheckInvariants()`.
  3. Viết bộ `_filetest.gno` đa tác nhân mô phỏng đầy đủ 4 kịch bản stress test:
     - `ugnot_cdp_filetest.gno`: Open -> Adjust -> Interest Accrual -> Partial/Full Liquidation qua Stability Pool -> Close (xác minh xóa sạch AVL node).
     - `redemption_queue_filetest.gno`: 5 Vault khác lãi suất -> `Redeem` quét đúng thứ tự lãi suất tăng dần -> cập nhật `RedeemBaseRateBps` -> thử spam đổi lãi suất trong 7 ngày phải trả phí.
     - `por_bridge_guard_filetest.gno`: Hạ tỷ lệ `por_v2` `WETH_BRIDGE` xuống `92%` -> `OpenVaultGRC20` & `AdjustVault` (tăng nợ) panic tức thì, trong khi nhánh `ugnot` vẫn hoạt động bình thường.
     - `psm_depeg_guard_filetest.gno`: Đẩy `USDC/USD = \$0.95` -> `SwapInToAUSD` bị chặn bởi `ErrStablecoinDepegged`, `SwapOutFromAUSD` vẫn thành công; kiểm tra `HardCap` và `MaxSupplyBps <= 25%`.
- **Tiêu chí nghiệm thu:**
  - `gno test -v ./p/ausd/... ./r/ausd/...` pass 100% (`EXIT_CODE=0`).
  - `CheckInvariants()` trả về `nil` sau mọi chuỗi giao dịch phức hợp.

### Cột mốc 3 (Ngày 9–11): Off-Chain Go Services, `@ausd/sdk` & React/Adena Frontend
- **Công việc:**
  1. Build `ausd-keeper` (Liquidation + Auto-Rate Delegate), `ausd-indexer`, `ausd-solvency` (`CGO_ENABLED=0`).
  2. Xây dựng `@ausd/sdk` tích hợp `@astrooracle/sdk` (1-popup Adena atomic Pull + CDP/PSM).
  3. Hoàn thiện React + Vite dApp (`Vaults` với **Redemption Risk Bar**, `Stability Pool`, `Redeem & PSM`, `PoR & Solvency Monitor`, nút chuyển `aUSD` sang `AstroPerp`).
- **Tiêu chí nghiệm thu:**
  - `go vet ./... && go test -v ./... && go build ./...` pass 100%.
  - `npm test && npm run build` trên `sdk/ts` và `web/` thành công không lỗi TypeScript.
  - Chạy trọn vẹn end-to-end trên `gnodev` cục bộ với Adena Wallet.

### Cột mốc 4 (Ngày 12–14): Deploy `onyx-1`, Live Stress Demo & Hồ sơ Nộp giải
- **Công việc:**
  1. Thực thi **Pre-Flight Step 0** (`por_v2` lên `onyx-1`), sau đó chạy `scripts/deploy-onyx.ps1 -Bootstrap` triển khai tuần tự toàn bộ `p/ausd/*` và `r/ausd/*` lên `onyx-1`.
  2. Chạy `ausd-keeper` (dry-run -> live testnet) + `ausd-solvency`, deploy frontend lên Vercel.
  3. Viết `docs/ARCHITECTURE.md`, `docs/SECURITY_AUDIT_CHECKLIST.md`, `docs/DORAHACKS_SUBMISSION.md`, quay video demo 2 phút.
- **Tiêu chí nghiệm thu:**
  - Toàn bộ realm `aUSD` active trên `onyx-1` với `GnoWeb` URL truy cập công khai và `CheckInvariants() == nil`.
  - Video demo chứng minh đầy đủ 3 luồng trực tiếp trên `onyx-1`.

---

## 4. Kịch bản Demo Hackathon 2 Phút (Khoảnh khắc "Wow" cho Giám khảo)

1. **0:00–0:35 | Mở Vault `ugnot` & Tích hợp `AstroOracle` trong 1 popup Adena:**
   - Người dùng nạp `GNOT` -> kéo thanh **Redemption Risk Bar** chọn lãi suất `4.5%` (thấy ngay vị trí an toàn trên đường cong nợ) -> ký **1 giao dịch Adena duy nhất** (`VerifyAndUpdateIfNewer` + `OpenVaultUgnot`) -> nhận `aUSD` (hiển thị ngay trong Adena nhờ `grc20reg`).
2. **0:35–1:05 | Đổi qua PSM & Gửi Stability Pool hưởng Real Yield:**
   - Demo `SwapInToAUSD` trong Capped PSM (`<= 25%` cung) -> nạp `aUSD` vào **Stability Pool** -> mô phỏng 1 Vault lãi suất cao nhưng dưới MCR bị `ausd-keeper` gọi `LiquidateBatch` -> người gửi SP nhận `GNOT` chiết khấu `+5%` ngay lập tức.
3. **1:05–1:40 | Demo Đột phá: "Bridge Exploit -> `por_v2` Auto-Circuit Breaker":**
   - Bắn bản tin `por_v2.UpdateReservePacked("WETH_BRIDGE", ...)` hạ dự trữ xuống `92%` -> màn hình **PoR Monitor** chuyển đỏ `BLOCKED (undercollateralized_circuit_breaker)` ngay trong block kế tiếp -> thử mở Vault `wETH` bị từ chối tức thì, **trong khi nhánh `ugnot` vẫn hoạt động bình thường 100%**. Tương tự cho thấy `USDC < \$0.985` khóa `PSM SwapIn`.
4. **1:40–2:00 | Tích hợp hệ sinh thái Astro & Mainnet Readiness:**
   - Mở `GnoWeb` của `cdp_engine` cho thấy bảng Solvency/TCR minh bạch on-chain -> bấm nút **"Use aUSD on AstroPerp"** chứng minh `aUSD` là mảnh ghép kết nối hoàn chỉnh `AstroOracle` -> `aUSD` -> `AstroPerp` & `AstroLock`.

---

## 5. Lộ trình Sau Hackathon (Phase 2 & Phase 3 — Retention Prize & Grant)

- **Phase 2 (Tháng 1–2 — Retention & Grant Milestones):**
  - Mở khóa **Branch 4: Self-Repaying GnoSwap CLMM LP NFT Collateral**, kế thừa `gnoswap_adapter` từ `AstroLock` và định giá công bằng từ `AstroOracle` (không đọc `Slot0` để miễn nhiễm flash-loan).
  - Nâng cấp `oracle_adapter` dùng `oracle_v3` (Merkle proof giảm 34.4× gas cho batch liquidation đa nhánh).
  - Mở rộng `RateDelegate` thành marketplace chiến lược tự động tối ưu lãi suất cho người vay.
- **Phase 3 (Tháng 3–6 — `gnoland-1` Mainnet & Interchain):**
  - Audit độc lập các package cốt lõi, triển khai lên `gnoland-1` dưới namespace `nym-astro000`.
  - Kết nối tài sản thật từ cầu nối **Union ZK-IBC (`onbloc/gno-ibc`)** (`wETH`, `wATOM`, `ibcUSDC`).
  - Nâng cấp `AstroPerp v3` sử dụng trực tiếp **`aUSD` thật** làm margin & tài sản LP Vault, thay thế hoàn toàn mock `aUSDC`.
