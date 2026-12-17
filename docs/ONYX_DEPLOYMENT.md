# aUSD Deployment on Gno.land Onyx Testnet (`onyx-1`)

This document records the **aUSD** deployment on **Gno.land Onyx Testnet (`onyx-1`)** under namespace `g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x`, covering the current live **`ausd_v3` (`11/11` `ACTIVE` packages and realms)** as well as the upstream `AstroOracle` realms (`oracle_v2` & `por_v2`).

> For the production **Gno.land Mainnet (`gnoland-1`)** Beta deployment (`nym-astro000/astrousd_beta/*`), see [`MAINNET_DEPLOYMENT.md`](./MAINNET_DEPLOYMENT.md).

---

## 1. Network & Runtime Summary (`ausd_v3` — Active)

| Parameter | Verified Value |
| :--- | :--- |
| **Chain ID** | `onyx-1` |
| **Submission Policy & Status** | `ausd_v3` `ACTIVE` (Deployed `2026-12-14T08:20:20Z`, heights `1850327–1850427`) |
| **Verified RPC Endpoint** | `https://gnoland-testnet-rpc.itrocket.net:443` *(proxied at `https://stable.astroteam.site/api/onyx-rpc`)* |
| **GnoWeb Explorer** | [https://onyx.testnets.gno.land](https://onyx.testnets.gno.land) |
| **Deployer & Admin Namespace** | `g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x` (`prefix: ausd_v3`) |
| **Web Runtime Manifest** | [web/public/deployment-onyx.json](../web/public/deployment-onyx.json) |
| **Upstream `oracle_v2`** | [`gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/oracle_v2`](https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/oracle_v2) |
| **Upstream `por_v2`** | [`gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/por_v2`](https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/por_v2) |

---

## 2. Active `ausd_v3` Stack (`11/11` Modules, DAG Levels 1–4)

`ausd_v3` includes all P0/P1 audit & economic hardening patches plus `mock_weth` (`wETH`) and `mock_ibcusdc` (`ibcUSDC`) testnet faucets for testing isolated bridged collateral branches, `por_v2` circuit-breaker isolation, and the 4-Gate Capped PSM.

| Level | Module | On-Chain Path & GnoWeb URL | Height | Gas Used | TX Hash | Status |
| :---: | :--- | :--- | :---: | :---: | :--- | :---: |
| **L1** | `fp` | [`gno.land/p/.../ausd_v3/fp`](https://onyx.testnets.gno.land/p/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd_v3/fp) | `1850327` | `16,927,717` | `6WWL0tJFG8UCooUTa062ligpPK4WhbGuUm7Kf1YlL1M=` | `ACTIVE` |
| **L1** | `types` | [`gno.land/p/.../ausd_v3/types`](https://onyx.testnets.gno.land/p/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd_v3/types) | `1850336` | `26,884,813` | `QFAIZPFM4MItJlOmB5YSuBWuTU7cqQW1Ide+jZXfzCc=` | `ACTIVE` |
| **L1** | `math` | [`gno.land/p/.../ausd_v3/math`](https://onyx.testnets.gno.land/p/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd_v3/math) | `1850345` | `37,154,431` | `Fz0LY3/RSLRxG3oEqHYHiiSVue7wdJ7VULdaPkPl2Wk=` | `ACTIVE` |
| **L2** | `ausd` | [`gno.land/r/.../ausd_v3/ausd`](https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd_v3/ausd) | `1850356` | `19,467,832` | `zpV7znUy2Bs5pzzy8akWrhvtf3xmcStAs4ugNdBm7Eo=` | `ACTIVE` |
| **L2** | `oracle_adapter` | [`gno.land/r/.../ausd_v3/oracle_adapter`](https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd_v3/oracle_adapter) | `1850364` | `28,959,201` | `oGrVyjOE21tABvJ/2CCTn+IfoJLqy9SrYOpI1ik/Lg4=` | `ACTIVE` |
| **L2** | `por_guard` | [`gno.land/r/.../ausd_v3/por_guard`](https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd_v3/por_guard) | `1850374` | `13,312,989` | `JCwVytyy42JBS+4beiSR7J8/Alttj25HAaHuFvHbJcA=` | `ACTIVE` |
| **L2** | `mock_weth` | [`gno.land/r/.../ausd_v3/mock_bridged/mock_weth`](https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd_v3/mock_bridged/mock_weth) | `1850385` | `9,075,085` | `FBqqugc1C4+mOwiqlOqicT2X/E8gPbFLNgnvAdOUI94=` | `ACTIVE` |
| **L2** | `mock_ibcusdc` | [`gno.land/r/.../ausd_v3/mock_bridged/mock_ibcusdc`](https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd_v3/mock_bridged/mock_ibcusdc) | `1850396` | `9,044,680` | `rObDswmuArAYbvmnDdfthlwqtlJlYAwdNDP2a/e5XdQ=` | `ACTIVE` |
| **L3** | `stability_pool` | [`gno.land/r/.../ausd_v3/stability_pool`](https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd_v3/stability_pool) | `1850407` | `51,788,319` | `KbdBGDTm56ncevCKDm8LD7AwXHQtCsbWgD57VoucMS4=` | `ACTIVE` |
| **L4** | `cdp_engine` | [`gno.land/r/.../ausd_v3/cdp_engine`](https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd_v3/cdp_engine) | `1850416` | `122,930,718` | `A90x2+dARAq0oswOhnK+TRniuuHklKC6cv0Qo8tigys=` | `ACTIVE` |
| **L4** | `psm` | [`gno.land/r/.../ausd_v3/psm`](https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd_v3/psm) | `1850427` | `39,034,029` | `8SpuIt1rs7NtKuttGbFzQdK2yP1cgvPAsP2HuYuh/gc=` | `ACTIVE` |

*(Historical note: Initial unpatched prototype submissions under prefixes `ausd/*` at blocks `1819056–1819127` and `ausd_v2/*` at blocks `1826335–1826401` were superseded by the fully active `ausd_v3/*` stack above.)*

---

## 3. Derived Realm Addresses & GRC-20 Registry Keys (`ausd_v3`)

| Realm / Token | Derived Address (`g1...`) or GRC-20 Registry Key |
| :--- | :--- |
| `ausd` (`r/ausd_v3/ausd`) | `g1npghw4axhrea26k3m4k93g832lfv5yl67rcdcw` |
| `stability_pool` | `g1m7ws8snp7d9nn298efq49m8spps76ejvgt8j83` |
| `cdp_engine` | `g12kaf8930rre8hgt2fzcl46ke7hju6qsvfuujml` |
| `psm` | `g16tmv8u8xv5mtdt5g8a875g224597pjdtrqhyuk` |
| `aUSD` Registry Key | `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd_v3/ausd.aUSD` |
| `wETH` Registry Key | `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd_v3/mock_bridged/mock_weth.wETH` |
| `ibcUSDC` Registry Key | `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd_v3/mock_bridged/mock_ibcusdc.ibcUSDC` |

---

## 4. Verification & Reproducible Bootstrap Commands (`onyx-1`)

Check active status on-chain via `vm/qfile` and `CheckInvariants()`:

```powershell
gnokey query -remote="https://gnoland-testnet-rpc.itrocket.net:443" -data="gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd_v3/cdp_engine/gnomod.toml" vm/qfile
gnokey query -remote="https://gnoland-testnet-rpc.itrocket.net:443" -data="gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd_v3/cdp_engine.CheckInvariants()" vm/qeval
```

Re-run idempotent PoR configuration or protocol bootstrap using `scripts/deploy-por-v2-onyx.ps1` and `scripts/deploy-onyx.ps1`:

```powershell
# 1. Configure WETH_BRIDGE and IBCUSDC_BRIDGE reserve feeds on por_v2
powershell -ExecutionPolicy Bypass -File .\scripts\deploy-por-v2-onyx.ps1 `
  -Remote "https://gnoland-testnet-rpc.itrocket.net:443" `
  -HomeDir "<your-gnokey-home>" `
  -KeyName "<your-key>"

# 2. Idempotently deploy/bootstrap minters, Stability Pools ("ugnot", "weth"), oracle_adapter feeds, cdp_engine branches, PSM "ibcUSDC", and verify CheckInvariants()
powershell -ExecutionPolicy Bypass -File .\scripts\deploy-onyx.ps1 `
  -Remote "https://gnoland-testnet-rpc.itrocket.net:443" `
  -HomeDir "<your-gnokey-home>" `
  -KeyName "<your-key>" `
  -PackagePrefix "ausd_v3" `
  -Bootstrap
```
