# Triển khai aUSD trên Gno.land Onyx Testnet (`onyx-1`)

Tài liệu này ghi nhận toàn bộ 12 package & realm đã được đẩy lên mạng **Gno.land Onyx Testnet (`onyx-1`)** dưới namespace `g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x`, bao gồm **Step 0 (`por_v2`)** và toàn bộ **11 package/realm aUSD (Levels 1–4)**.

---

## 1. Thông tin Mạng & Trạng thái Kích hoạt (`inert`)

| Thông số | Giá trị xác thực |
| :--- | :--- |
| **Chain ID** | `onyx-1` |
| **Chính sách nộp code (`vm:p:code_submission_policy`)** | `inert` *(đã ghi nhận on-chain; chờ bot kích hoạt `m_enable_pkg` `g1yaee4f2qt8yyzse54wq7r897ndupnvxcyl6adz` xử lý hàng đợi)* |
| **RPC Broadcast đã xác thực** | `https://gnoland-testnet-rpc.itrocket.net` *(RPC dự phòng; `https://rpc.onyx.testnets.gno.land:443` và `https://gno.rpc.testnet.cumulo.me:443` làm fallback)* |
| **GnoWeb Explorer** | `https://onyx.testnets.gno.land` |
| **Ví Deployer & Admin khởi tạo** | `g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x` *(Số dư còn lại sau deploy: `541,779,023 ugnot` = `541.78 GNOT`)* |
| **Manifest Web Runtime** | [web/public/deployment-onyx.json](../web/public/deployment-onyx.json) |
| **AstroOracle `oracle_v2` Live** | `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/oracle_v2` ([GnoWeb](https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/oracle_v2)) |

---

## 2. Danh sách 12 Package & Realm đã nộp On-Chain (`onyx-1`)

### Pre-Flight Step 0 (`AstroOracle PoR v2`)

| Thành phần | Đường dẫn On-Chain | Block Height | TX Hash | Gas Used | Trạng thái |
| :--- | :--- | :---: | :--- | :---: | :---: |
| `por_v2` | `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/por_v2` | `1818878` | `fDybbTjAFa3+PJcb3nGXwfxIHdkdXp6bhsQVMPRhiG8=` | `24,486,705` | `INERT` *(chờ `m_enable_pkg`)* |

### Core aUSD Stack (DAG Levels 1–4)

| Level | Thành phần | Đường dẫn On-Chain | Block Height | TX Hash | Gas Used | Trạng thái |
| :---: | :--- | :--- | :---: | :--- | :---: | :---: |
| **L1** | `fp` | `gno.land/p/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd/fp` | `1819056` | `/iVbwiKUjpu0yazNe5UQeGPC7NmLgyLLuCi8YdtNcig=` | `15,969,876` | `INERT` |
| **L1** | `types` | `gno.land/p/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd/types` | `1819062` | `FoZb0kNxcgF++Pd0bzUIEH/ybA0Ff9mhK4n+vyR/sB4=` | `24,321,783` | `INERT` |
| **L1** | `math` | `gno.land/p/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd/math` | `1819068` | `Es+jmFf0VlxbSFBuV52gX6m1GtWR6fQH1tVEGsXaKFA=` | `34,152,113` | `INERT` |
| **L2** | `ausd` | [`r/.../ausd/ausd`](https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd/ausd) | `1819075` | `JJ88IVvcXxK1Xb3BdzW3MTmJOVPi7K7udXmvQ9iUbuA=` | `14,373,788` | `INERT` |
| **L2** | `oracle_adapter` | [`r/.../ausd/oracle_adapter`](https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd/oracle_adapter) | `1819082` | `LG5BsYLChB+oAmP+LoAz4UP8WDVv4zl//WyAAYqJ8Pk=` | `28,943,786` | `INERT` |
| **L2** | `por_guard` | [`r/.../ausd/por_guard`](https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd/por_guard) | `1819088` | `0QHWuauypJ3ldVxXJtKADeh5uIxT6h2hqny0SUk9xHE=` | `8,600,768` | `INERT` |
| **L2** | `mock_weth` | [`r/.../ausd/mock_bridged/mock_weth`](https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd/mock_bridged/mock_weth) | `1819095` | `ql+yBxiujkaelrpFEzCLqmQBV8e9NiAlSPO+RxR+HGE=` | `9,067,332` | `INERT` |
| **L2** | `mock_ibcusdc` | [`r/.../ausd/mock_bridged/mock_ibcusdc`](https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd/mock_bridged/mock_ibcusdc) | `1819101` | `I4siRi5YVSDxMfDrM186uzWKcFPg21mF6sVL1vMQmnA=` | `9,036,927` | `INERT` |
| **L3** | `stability_pool` | [`r/.../ausd/stability_pool`](https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd/stability_pool) | `1819108` | `XdVEvwmfjz57s253yGQHi0gN2lo2wwlPi2gJ56lnZo8=` | `47,814,204` | `INERT` |
| **L4** | `cdp_engine` | [`r/.../ausd/cdp_engine`](https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd/cdp_engine) | `1819125` | `EvpKSGmqOFaC+seRVRQWJ2o7oua9/PHjXI9Qxc5NhEE=` | `101,289,318` | `INERT` |
| **L4** | `psm` | [`r/.../ausd/psm`](https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd/psm) | `1819127` | `NDc8kkqQH9eOTz8FvkByfD3MMtURuIjLOaqX7/DtgEQ=` | `32,454,844` | `INERT` |

---

## 3. Địa chỉ Derived Realm (`DerivePkgCryptoAddr`)

| Realm | Địa chỉ (`g1...`) |
| :--- | :--- |
| `ausd` | `g15r9tz25a8tz782s04rxm9453n6zenndqtvh6ne` |
| `stability_pool` | `g18nd3vqsw73npdv52c3zduq4vem2vvja5xdw47g` |
| `cdp_engine` | `g1ss2htvgjgqk9mlutfah386nrmjra8u8898834s` |
| `psm` | `g1fdcsqmp5stj9eyssjwf0gk9gadq7nk2ehme60q` |

*(Khóa `grc20reg` cho `ausd`, `mock_weth`, `mock_ibcusdc` sẽ được điền tự động khi `r/ausd/ausd` và các mock token được `m_enable_pkg` kích hoạt chạy `init()`.)*

---

## 4. Lệnh Bootstrap & Kiểm thử Hậu Kích hoạt (Chạy ngay khi Onyx Bot `m_enable_pkg` hoàn tất)

Kiểm tra xem Onyx đã kích hoạt gói hay chưa:
```powershell
gnokey query -remote="https://gnoland-testnet-rpc.itrocket.net" -data="gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd/cdp_engine/gnomod.toml" vm/qfile
```

Khi `vm/qfile` trả về `module = ...`, chạy tuần tự 2 lệnh sau (đã idempotent — tự bỏ qua `addpkg` cho các package đã active và chỉ chạy phần cấu hình):

```powershell
# 1. Cấu hình WETH_BRIDGE và IBCUSDC_BRIDGE trên por_v2
powershell -ExecutionPolicy Bypass -File .\scripts\deploy-por-v2-onyx.ps1 `
  -Remote "https://gnoland-testnet-rpc.itrocket.net" `
  -HomeDir "<your-gnokey-home>" `
  -KeyName "<your-key>"

# 2. Bootstrap minters, Stability Pools ("ugnot", "weth"), oracle_adapter feeds, cdp_engine branches, PSM "ibcUSDC", và verify CheckInvariants()
powershell -ExecutionPolicy Bypass -File .\scripts\deploy-onyx.ps1 `
  -Remote "https://gnoland-testnet-rpc.itrocket.net" `
  -HomeDir "<your-gnokey-home>" `
  -KeyName "<your-key>" `
  -Bootstrap
```
