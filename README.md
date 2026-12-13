# aUSD — Native Decentralized Stablecoin (CDP) trên Gno.land

![aUSD — Native Decentralized Stablecoin Guarded by Proof-of-Reserve](./docs/assets/ausd-hero.jpg)

**aUSD (`Astro USD`)** là giao thức **Decentralized Overcollateralized Stablecoin (CDP)** bản địa trên **Gno.land** (`onyx-1` / `gnoland-1`), được thiết kế theo kiến trúc:

> **Native `ugnot` CDP + Isolated Bridged Branches + 4-Gate Capped PSM + `por_v2` Bridge Circuit Breaker**

Dự án hoàn thiện vòng lặp DeFi cốt lõi của hệ sinh thái **Astro** trên Gno.land bằng cách tích hợp trực tiếp **[AstroOracle](https://github.com/JustinX2016/AstroOracle)** (`oracle_v2` + `por_v2`), thay thế mock `aUSDC` trong **AstroPerpetual** bằng stablecoin được bảo chứng thật on-chain, và chuẩn bị sẵn cổng mở rộng **Phase 2 Self-Repaying GnoSwap CLMM LP NFT** (`CollateralPositionAdapter` / `HarvestAndRepay`, kế thừa từ **AstroLock**).

---

## Bảng Tổng kết Kiểm chứng Kỹ thuật 4 Tầng (Verified Scorecard)

| Tầng hệ thống | Phạm vi triển khai | Kết quả kiểm chứng tự động (`.\scripts\test-all.ps1`) |
| :--- | :--- | :--- |
| **1. GnoVM On-Chain (`gno/`)** | `3` pure packages (`p/ausd/{fp,types,math}`) + `8` realms (`ausd`, `oracle_adapter`, `por_guard`, `mock_weth`, `mock_ibcusdc`, `stability_pool`, `cdp_engine`, `psm`) | **`11/11` packages PASS** (`53` unit tests + `4` multi-actor stress filetests, `57` total), `gno list ./...` (`32` pkgs), `gno lint` `EXIT=0`, **`0` floats**, **`0` BOMs**, `CheckInvariants() == nil` |
| **2. Go Off-Chain (`offchain/`)** | Pure Go stdlib (`CGO_ENABLED=0`, **`0` external deps**): `ausd-keeper` (Liquidation + Auto-Rate Delegate), `ausd-indexer` (anti-spoof REST API), `ausd-solvency` (PoR & invariant monitor), `pkg/mathfuzz` | **`7/7` packages PASS** (`88` unit tests), **`13/13` fuzz targets PASS** (`4.45M+` SP conservation execs), `gofmt`/`go vet`/`go build` (`3` static binaries) `EXIT=0` |
| **3. TypeScript SDK (`sdk/ts/`)** | `@ausd/sdk` (**`0` runtime deps**): presets `onyx-1`/`gnoland-1`/`gnodev`, `AstroOracle` `/api/pull` & `por_v2`, `vm/qeval` decoders, **Adena 1-popup multi-message builders** | `npm run typecheck` `EXIT=0`; **`36/36` tests PASS** (`EXIT=0`) |
| **4. Web dApp & Ops (`web/`, `scripts/`)** | Institutional **White & Royal Blue** React 19 + Vite + Tailwind + Adena dApp (6 trang, **Live `onyx-1` / `gnodev` — không còn Sandbox**) + `deploy-por-v2-onyx.ps1`, `deploy-onyx.ps1`, `run-local.ps1`, `test-all.ps1` | `tsc --noEmit` & `vite build` `EXIT=0`; `0` PowerShell AST errors; `deploy-por-v2-onyx.ps1 -StageOnly` & `deploy-onyx.ps1 -StageOnly` (`32` staged pkgs, **`0` import leaks**) `EXIT=0` |

---

## Kiến trúc tổng thể

```text
[1. Giá & Dự trữ]   AstroOracle v2 (oracle_v2: 4 signers / 3 quorum) + gnoswap_twap
                    AstroOracle PoR v2 (por_v2: AssetType="BRIDGED", AutoPaused Guard)
                                              │
                                              ▼
[2. Cổng bảo vệ]    r/ausd/oracle_adapter  (VerifyLatestOrNewer + Dec==8 + TWAP Guard + Safe Mode)
                    r/ausd/por_guard       (AssertMintAllowed(reserveID, 0) + USDC Depeg Guard)
                                              │
          ┌───────────────────────────────────┴───────────────────────────────────┐
          ▼                                                                       ▼
[3. Core CDP & Stability]                                            [4. Capped PSM]
  r/ausd/cdp_engine                                                    r/ausd/psm
  ├── Branch 1: Native ugnot (Độc lập hoàn toàn)                       ├── ibcUSDC <-> aUSD (1:1)
  ├── Branch 2+: Bridged GRC-20 (wETH, wATOM - Isolated)               ├── Hard Cap <= 25% Supply
  ├── User-Set Interest Rates + Auto-Rate Delegate                     └── Tự khóa nạp nếu USDC < $0.985
  ├── AVL Sorted Redemption Queue (O(log N + k))                           (SwapOut luôn mở)
  └── r/ausd/stability_pool (O(1) P/S/B/Epoch/Scale)                              │
          │                                                                       │
          └───────────────────────────► r/ausd/ausd ◄─────────────────────────────┘
                                   GRC-20 ("Astro USD", "aUSD", 6 dec)
                                   Đăng ký chuẩn r/nt/grc20reg/v0
                                              │
                                              ▼
[5. Hệ sinh thái]   AstroPerpetual (Margin & ALP Vault) · GnoSwap Pools · AstroLock · Memba / DAO Payroll
```

---

## Tích hợp Live trên Gno.land Onyx Testnet (`onyx-1`)

| Thành phần | Đường dẫn / Endpoint | Trạng thái |
| :--- | :--- | :--- |
| **Live Web dApp (VPS)** | `https://stable.astroteam.site` *(Nginx + Let's Encrypt TLS + same-origin `/api/{onyx-rpc,pull,indexer,solvency}`)* | Live (`200 OK`) |
| **Network / RPC** | `onyx-1` · `https://gnoland-testnet-rpc.itrocket.net:443` *(primary proxy; `cumulo` / `rpc.onyx.testnets.gno.land`)* | Live |
| **GnoWeb Explorer** | `https://onyx.testnets.gno.land` | Live |
| **Namespace / Admin** | `g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x` *(Mainnet: `nym-astro000`)* | Live |
| **AstroOracle `oracle_v2`** | `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/oracle_v2` | Live (`GNOT/USD`, `ETH/USD`, `BTC/USD`, `ATOM/USD`, `USDC/USD`) |
| **AstroOracle `por_v2`** | `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/por_v2` | Submitted `inert` tại block `1818878` *(chờ `m_enable_pkg`; đã live trên `gnoland-1` tại `nym-astro000`)* |
| **aUSD v2 Stack (`11` pkgs/realms)** | `gno.land/{p,r}/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd_v2/*` | Submitted `inert` tại blocks `1826335–1826401` *(đã gồm bản vá `AUD-12`–`AUD-14`; bản `ausd/*` cũ tại `1819056–1819127`)* |
| **GRC-20 Registry** | `gno.land/r/nt/grc20reg/v0` | Live |

> **Quy trình triển khai chuẩn (GitHub-first):** Mọi thay đổi mã nguồn và cấu hình triển khai đều phải **commit và đẩy lên GitHub (`JustinX2016/AstroUSD` nhánh `main`) trước**, sau đó mới thực hiện build và deploy sang VPS (`https://stable.astroteam.site`).

---

## Cấu trúc Monorepo

```text
Astro Hackathon/
├── README.md
├── docs/
│   ├── assets/                      # 4 sơ đồ kiến trúc & minh họa White & Royal Blue
│   ├── PLATFORM_WHITEPAPER.md       # Whitepaper & Cẩm nang Thiết kế Toàn diện (7 phần + Mermaid)
│   ├── DORAHACKS_SUBMISSION.md      # Hồ sơ Nộp giải DoraHacks BUIDL & Kịch bản Demo 2 phút
│   ├── SECURITY_AUDIT_CHECKLIST.md  # Đối chiếu 7 bất biến, GNO-C/H/L & Nhật ký Audit/Fuzzing
│   ├── TECHNICAL_SPEC.md            # Đặc tả kỹ thuật on-chain, off-chain, SDK & UI
│   ├── RISK_AND_TOKENOMICS.md       # Thông số rủi ro từng nhánh, cơ chế giữ peg & stress test
│   └── MVP_IMPLEMENTATION_PLAN.md   # Kế hoạch triển khai 14 ngày & hướng dẫn Onyx Step 0
├── gno/                             # Gno 0.9 pure packages (p/ausd/*) & realms (r/ausd/*)
├── offchain/                        # Pure Go stdlib (CGO_ENABLED=0): keeper, indexer, solvency, mathfuzz
├── sdk/ts/                          # @ausd/sdk (TypeScript, 0 runtime deps, Adena 1-popup atomic)
├── web/                             # White & Royal Blue React + Vite + Adena dApp (6 trang)
└── scripts/                         # sync-deps.ps1, deploy-por-v2-onyx.ps1, deploy-onyx.ps1, run-local.ps1, test-all.ps1
```

---

## Tài liệu Đầy đủ

1. **[Platform Whitepaper & Design Guide (`docs/PLATFORM_WHITEPAPER.md`)](docs/PLATFORM_WHITEPAPER.md)** — Cẩm nang kiến trúc toàn diện có minh họa: tầm nhìn Astro DeFi Flywheel, phân tích 5 bài toán cốt lõi của stablecoin, đồ thị DAG 5 lớp, toán học thuần số nguyên O(1), mạch ngắt `por_v2`, nhật ký 4 lỗ hổng đã vá qua fuzzing/audit và bảng so sánh đối chiếu.
2. **[Hồ sơ Nộp giải DoraHacks (`docs/DORAHACKS_SUBMISSION.md`)](docs/DORAHACKS_SUBMISSION.md)** — Hồ sơ BUIDL hoàn chỉnh kèm bảng điểm kiểm chứng 4 tầng, thông tin tích hợp `onyx-1` và kịch bản demo 2 phút.
3. **[Báo cáo Kiểm toán Bảo mật Pre-Deploy (`docs/SECURITY_AUDIT_2026-12-12.md`)](docs/SECURITY_AUDIT_2026-12-12.md)** — Chi tiết 11 lỗ hổng Pre-Deploy (3 CRITICAL, 4 HIGH, 1 MED, 3 LOW) + 4 lỗi fuzzing đã vá & kiểm định.
4. **[Nhật ký Triển khai Onyx Testnet (`docs/ONYX_DEPLOYMENT.md`)](docs/ONYX_DEPLOYMENT.md)** — Block heights, TX hashes, gas used cho toàn bộ 12 package/realm trên `onyx-1` và lệnh `-Bootstrap`.
5. **[Bảng Kiểm toán Bảo mật (`docs/SECURITY_AUDIT_CHECKLIST.md`)](docs/SECURITY_AUDIT_CHECKLIST.md)** — Ánh xạ đầy đủ 7 bất biến bảo mật, các lớp lỗi `GNO-C1..C5`, `GNO-H1..H6`, `GNO-L6` và regression tests tương ứng.
6. **[Đặc tả Kỹ thuật Chi tiết (`docs/TECHNICAL_SPEC.md`)](docs/TECHNICAL_SPEC.md)** — Thiết kế package/realm, chữ ký hàm GnoVM, toán học O(1) Stability Pool (`P/S/B/Epoch/Scale`), cơ chế bảo vệ `por_v2` + USDC Depeg Guard, 7 bất biến bảo mật, dịch vụ Go off-chain, TypeScript SDK và giao diện web.
7. **[Mô hình Rủi ro & Tokenomics (`docs/RISK_AND_TOKENOMICS.md`)](docs/RISK_AND_TOKENOMICS.md)** — Bảng thông số `ugnot` / `wETH` / `wATOM` / `ibcUSDC PSM`, cơ chế giữ peg `\$1.00`, 4 kịch bản stress-test (kể cả sập cầu nối và depeg USDC) và phân bổ dòng tiền thực (`75% / 15% / 10%`).
6. **[Kế hoạch Triển khai MVP (`docs/MVP_IMPLEMENTATION_PLAN.md`)](docs/MVP_IMPLEMENTATION_PLAN.md)** — Pre-flight Step 0 triển khai `por_v2` lên `onyx-1`, bản đồ tái sử dụng code từ `AstroOracle` / `AstroPerpetual` / `AstroLock`, lộ trình 14 ngày và kịch bản demo hackathon.
