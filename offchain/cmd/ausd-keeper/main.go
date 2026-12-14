// ausd-keeper monitors aUSD vaults on Gno.land, submits batched liquidations
// with fresh M-of-N AstroOracle price proofs, and runs the Auto-Rate Delegate
// bot for vaults that have delegated rate adjustments.
package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"runtime"
	"strings"
	"syscall"
	"time"

	"github.com/AstroTeam/aUSD/offchain/pkg/gno"
	"github.com/AstroTeam/aUSD/offchain/pkg/keeper"
	"github.com/AstroTeam/aUSD/offchain/pkg/oracle"
)

const (
	defaultRPCCSV      = "https://rpc.onyx.testnets.gno.land:443,https://gno.rpc.testnet.cumulo.me:443"
	defaultEngineRealm = "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd_v2/cdp_engine"
	defaultPoRRealm    = "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/por_v2"
)

func envOr(k, def string) string {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		return v
	}
	return def
}

func readPasswordFile(path string) (string, error) {
	info, err := os.Stat(path)
	if err != nil {
		return "", err
	}
	if !info.Mode().IsRegular() {
		return "", fmt.Errorf("password-file %s is not a regular file", path)
	}
	if runtime.GOOS != "windows" && info.Mode().Perm()&0o077 != 0 {
		return "", fmt.Errorf("password-file %s permissions %04o too permissive (require 0600)", path, info.Mode().Perm())
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(string(raw)), nil
}

func main() {
	rpcCSV := flag.String("rpc", envOr("AUSD_GNO_RPC", defaultRPCCSV), "Comma-separated Gno RPC endpoints")
	chainID := flag.String("chain-id", envOr("AUSD_CHAIN_ID", "onyx-1"), "Gno chain ID")
	engineRealm := flag.String("engine", envOr("AUSD_ENGINE_REALM", defaultEngineRealm), "aUSD cdp_engine realm path")
	porRealm := flag.String("por-realm", envOr("AUSD_POR_REALM", defaultPoRRealm), "AstroOracle por_v2 realm path")
	pullURLs := flag.String("pull-url", envOr("ASTRO_PULL_URL", oracle.DefaultPullURL), "Comma-separated AstroOracle /api/pull URLs")
	gnokeyBin := flag.String("gnokey-bin", envOr("AUSD_GNOKEY_BIN", "gnokey"), "Path to gnokey binary")
	keyName := flag.String("key", envOr("AUSD_KEEPER_KEY", ""), "gnokey key name (empty forces dry-run)")
	keeperAddr := flag.String("keeper-addr", envOr("AUSD_KEEPER_ADDR", ""), "Keeper bech32 address for Auto-Rate Delegate loop")
	password := flag.String("password", os.Getenv("AUSD_KEEPER_PASSWORD"), "gnokey password (prefer -password-file)")
	passwordFile := flag.String("password-file", envOr("AUSD_KEEPER_PASSWORD_FILE", ""), "Path to 0600 file containing gnokey password")
	homeDir := flag.String("home", os.Getenv("GNOHOME"), "gnokey home directory")
	gasFee := flag.String("gas-fee", envOr("AUSD_GAS_FEE", "1000000ugnot"), "Transaction gas fee")
	gasWanted := flag.Uint64("gas-wanted", 120_000_000, "Transaction gas wanted")
	maxDeposit := flag.String("max-deposit", envOr("AUSD_MAX_DEPOSIT", "10000000ugnot"), "Transaction max storage deposit")
	dryRun := flag.Bool("dry-run", true, "Dry-run mode (no broadcast; default true)")
	listen := flag.String("listen", envOr("AUSD_KEEPER_LISTEN", "127.0.0.1:8091"), "HTTP /health and /metrics address")
	poll := flag.Duration("poll", 3*time.Second, "Poll interval")
	failBackoff := flag.Duration("fail-backoff", 15*time.Second, "Per-vault failure backoff duration")
	maxBatch := flag.Int("max-batch", 5, "Max vaults per LiquidateBatch (<= 50)")
	minDelegateDebt := flag.Uint64("min-delegate-debt", 50_000_000, "Minimum live vault debt (micro-aUSD) for Auto-Rate Delegate updates")
	maxRateUpdates := flag.Int("max-rate-updates", 10, "Max UpdateDelegatedRate tx per branch per cycle")
	bufferBps := flag.Uint64("redemption-buffer-bps", 1500, "Target % of branch debt ahead in redemption queue (bps)")
	rateStepBps := flag.Uint64("rate-step-bps", 25, "Safety cushion added above redemption buffer cutoff (bps)")
	flag.Parse()

	resolvedPassword := *password
	if pf := strings.TrimSpace(*passwordFile); pf != "" {
		p, err := readPasswordFile(pf)
		if err != nil {
			log.Fatal(err)
		}
		resolvedPassword = p
	}
	isDryRun := *dryRun || strings.TrimSpace(*keyName) == ""

	eps := strings.Split(*rpcCSV, ",")
	rpcCli, err := gno.NewClient(eps, 8*time.Second)
	if err != nil {
		log.Fatal(err)
	}
	oraCli, err := oracle.NewClient(oracle.Config{
		PullURLs:    oracle.SplitURLs(*pullURLs),
		Timeout:     5 * time.Second,
		MaxPriceAge: 60 * time.Second,
		Fresh:       true,
	})
	if err != nil {
		log.Fatal(err)
	}
	tx, err := gno.NewBroadcaster(gno.BroadcasterConfig{
		GnokeyBin:  *gnokeyBin,
		KeyName:    *keyName,
		Password:   resolvedPassword,
		HomeDir:    *homeDir,
		ChainID:    *chainID,
		Remotes:    eps,
		GasFee:     *gasFee,
		GasWanted:  *gasWanted,
		MaxDeposit: *maxDeposit,
		DryRun:     isDryRun,
	})
	if err != nil {
		log.Fatal(err)
	}

	kcfg := keeper.Config{
		EngineRealm:            *engineRealm,
		PoRRealm:               *porRealm,
		KeeperAddress:          *keeperAddr,
		PollInterval:           *poll,
		FailBackoff:            *failBackoff,
		MaxBatchSize:           *maxBatch,
		MinDelegatedDebtAusd:   *minDelegateDebt,
		MaxRateUpdatesPerCycle: *maxRateUpdates,
		TargetRedemptionBufBps: *bufferBps,
		RateStepBps:            *rateStepBps,
		DryRun:                 isDryRun,
	}
	if err := keeper.ValidateConfig(kcfg); err != nil {
		log.Fatal(err)
	}
	svc := keeper.NewService(kcfg, rpcCli, oraCli, tx)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	srv := &http.Server{
		Addr:              *listen,
		Handler:           svc.Handler(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      10 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    1 << 20,
	}
	go func() {
		log.Printf("ausd-keeper listening on %s (dry_run=%v, engine=%s)", *listen, isDryRun, *engineRealm)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Printf("ausd-keeper http error: %v", err)
			stop()
		}
	}()

	svc.Run(ctx)
	shutCtx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutCtx)
}
