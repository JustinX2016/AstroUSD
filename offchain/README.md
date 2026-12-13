# aUSD Off-Chain Stack (`offchain/`)

Pure Go, **zero CGO (`CGO_ENABLED=0`), zero third-party Go modules** (stdlib only).
Module: `github.com/AstroTeam/aUSD/offchain`.

## Packages & Binaries

| Component | Purpose |
| :--- | :--- |
| `pkg/mathfuzz` | Independent reference of `gno/p/ausd/{fp,math}` + unit tests + 13 `Fuzz*` targets (`math/big` oracles): 64/128/192-bit `MulDiv`, decimals normalization, ICR/TCR/interest/rate-fee rounding, Stability Pool `P/S/B/Epoch/Scale` conservation simulator (`PoolSim`), `L_Coll/L_Debt` redistribution, pure-integer BaseRate decay. |
| `pkg/gno` | Tendermint2 JSON-RPC client with sticky failover (`status`, `vm/qeval`, `vm/qrender`, `block_results` skipping failed txs) and serialized `gnokey maketx call` broadcaster (30s per-attempt timeout, `-flag=value` + `--` key terminator, strict regex/dash/NUL hardening, stdin-only password). |
| `pkg/oracle` | AstroOracle Pull (`/api/pull/v1/prices[/{feed}]`) & PoR (`/api/por/v1/reserves[/{id}]`) HTTP client with multi-endpoint failover, 2MB cap, `Decimals == 8`, quorum/freshness validation, and `por_v2.ExportPoRJSON` + `AssertBridgeHealthy` mirror. |
| `pkg/store` | Thread-safe persistent JSON snapshot (`snapshot.json`, atomic temp+fsync+rename, `0600`) + append-only JSONL event log (`events.jsonl`, deduplicated, bounded to 10,000 events) + in-memory mode. |
| `pkg/keeper` + `cmd/ausd-keeper` | Permissionless liquidation batcher (`LiquidateBatch`, exact 128/192-bit ICR via `pkg/mathfuzz`) + Auto-Rate Delegate loop (`UpdateDelegatedRate` targeting >15% redemption-queue buffer, clamped to `[minRateBps, maxRateBps]`, honoring 7-day cooldown). Defaults to `-dry-run=true`, serves `/health` & Prometheus `/metrics` (`127.0.0.1:8091`). |
| `pkg/indexer` + `cmd/ausd-indexer` | ABCI `BlockEvents` indexer with strict `ev.PkgPath` anti-spoofing allow-list + periodic `vm/qeval` snapshots into `pkg/store`. Serves CORS-enabled REST API (`/branches`, `/vaults`, `/rate-curve`, `/sp`, `/psm`, `/por`, `/solvency`, `/events`, `/health`, `/metrics` on `127.0.0.1:8092`). |
| `pkg/solvency` + `cmd/ausd-solvency` | Periodic solvency & PoR monitor calling `ExportSolvencyStatelessJSON` with fresh AstroOracle bundles, `CheckInvariants()` across core realms, per-branch TCR/SCR headroom, `por_v2` backing ratios, and `ASTRO_POR_V1` canonical digest. Supports `-once` JSON CLI or daemon mode (`/health`, `/solvency`, `/metrics` on `127.0.0.1:8093`). |
| `deploy/` | Multi-stage `CGO_ENABLED=0` static `Dockerfile` (`keeper`, `indexer`, `solvency`), `docker-compose.yml` (loopback-bound ports), `prometheus.yml`, `alerts.yml` (low TCR, SCR breach, `PoRCircuitBreakerTripped`, `PSMDepegGuardTripped`, invariant breach, bad debt), and `.env.onyx.example`. |

## Verify

```powershell
cd offchain
$env:CGO_ENABLED = "0"
gofmt -l .
go list -m all
go vet ./...
go test -v -count=1 ./...
go build ./...
```

## Stability Pool semantics note

`StabilityPool.Offset` mirrors `p/ausd/math.SPOffset` bit-for-bit: `loss = ceil(debt*1e18/TD)`
with no Liquity `LastDebtError` refund (spec §2.3.3 primary formula). The refund is still
available as an opt-in (`DebtErrorRefund=true`) only to reproduce the fuzz-found bug: it lets the
product factor exceed the exact `TD'/TD` ratio by up to `1/npf` on deep offsets, so summed
virtual deposits exceed `TD` and the next `S` credit over-distributes collateral
(`TestSPDebtErrorRefundOverDistributes`; fixed upstream as `TestSPDeepOffsetNoRefundRegression`).
