// ausd-solvency periodically verifies protocol solvency (ExportSolvencyStatelessJSON
// with fresh AstroOracle bundles), CheckInvariants() across core realms, branch
// TCR/SCR headroom, and por_v2 bridge backing ratios, exposing /health, /solvency,
// and Prometheus /metrics (or printing a one-shot report with -once).
package main

import (
	"context"
	"encoding/json"
	"flag"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/AstroTeam/aUSD/offchain/pkg/gno"
	"github.com/AstroTeam/aUSD/offchain/pkg/oracle"
	"github.com/AstroTeam/aUSD/offchain/pkg/solvency"
)

const (
	defaultRPCCSV      = "https://rpc.onyx.testnets.gno.land:443,https://gno.rpc.testnet.cumulo.me:443"
	defaultNS          = "g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x"
	defaultEngineRealm = "gno.land/r/" + defaultNS + "/ausd_v2/cdp_engine"
	defaultSPRealm     = "gno.land/r/" + defaultNS + "/ausd_v2/stability_pool"
	defaultPSMRealm    = "gno.land/r/" + defaultNS + "/ausd_v2/psm"
	defaultPoRRealm    = "gno.land/r/" + defaultNS + "/astrooracle/por_v2"
)

func envOr(k, def string) string {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		return v
	}
	return def
}

func main() {
	rpcCSV := flag.String("rpc", envOr("AUSD_GNO_RPC", defaultRPCCSV), "Comma-separated Gno RPC endpoints")
	chainID := flag.String("chain-id", envOr("AUSD_CHAIN_ID", "onyx-1"), "Gno chain ID")
	reserveID := flag.String("reserve-id", envOr("AUSD_POR_RESERVE_ID", "AUSD-PROTOCOL"), "Reserve ID for ASTRO_POR_V1 digest")
	engineRealm := flag.String("engine", envOr("AUSD_ENGINE_REALM", defaultEngineRealm), "aUSD cdp_engine realm")
	spRealm := flag.String("sp", envOr("AUSD_SP_REALM", defaultSPRealm), "aUSD stability_pool realm")
	psmRealm := flag.String("psm", envOr("AUSD_PSM_REALM", defaultPSMRealm), "aUSD psm realm")
	porRealm := flag.String("por-realm", envOr("AUSD_POR_REALM", defaultPoRRealm), "AstroOracle por_v2 realm")
	pullURLs := flag.String("pull-url", envOr("ASTRO_PULL_URL", oracle.DefaultPullURL), "Comma-separated AstroOracle /api/pull URLs")
	minHeadroomBps := flag.Uint64("min-scr-headroom-bps", 2000, "Minimum TCR headroom above SCR before low-TCR alert (bps)")
	listen := flag.String("listen", envOr("AUSD_SOLVENCY_LISTEN", "127.0.0.1:8093"), "HTTP /health, /solvency and /metrics address")
	poll := flag.Duration("poll", 15*time.Second, "Check interval")
	once := flag.Bool("once", false, "Run a single check, print JSON to stdout, and exit")
	flag.Parse()

	rpcCli, err := gno.NewClient(strings.Split(*rpcCSV, ","), 8*time.Second)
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

	svc := solvency.NewService(solvency.Config{
		ChainID:            *chainID,
		ReserveID:          *reserveID,
		EngineRealm:        *engineRealm,
		StabilityPoolRealm: *spRealm,
		PSMRealm:           *psmRealm,
		PoRRealm:           *porRealm,
		ExtraFeeds:         []string{"USDC/USD"},
		PollInterval:       *poll,
		MinSCRHeadroomBps:  *minHeadroomBps,
	}, rpcCli, oraCli, nil)

	if *once {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		snap, err := svc.Check(ctx)
		if err != nil {
			log.Fatal(err)
		}
		enc := json.NewEncoder(os.Stdout)
		enc.SetIndent("", "  ")
		if err := enc.Encode(snap); err != nil {
			log.Fatal(err)
		}
		if !snap.Healthy {
			os.Exit(2)
		}
		return
	}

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
		log.Printf("ausd-solvency listening on %s (engine=%s, por=%s)", *listen, *engineRealm, *porRealm)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Printf("ausd-solvency http error: %v", err)
			stop()
		}
	}()

	svc.Run(ctx)
	shutCtx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutCtx)
}
