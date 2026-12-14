// ausd-indexer indexes aUSD ABCI events (with strict PkgPath anti-spoofing) and
// vm/qeval state snapshots into a zero-CGO persistent FileStore, serving the
// CORS-enabled REST API (/branches, /vaults, /rate-curve, /sp, /psm, /por,
// /solvency, /health, /metrics).
package main

import (
	"context"
	"flag"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/AstroTeam/aUSD/offchain/pkg/gno"
	"github.com/AstroTeam/aUSD/offchain/pkg/indexer"
	"github.com/AstroTeam/aUSD/offchain/pkg/store"
)

const (
	defaultRPCCSV      = "https://rpc.onyx.testnets.gno.land:443,https://gno.rpc.testnet.cumulo.me:443"
	defaultNS          = "g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x"
	defaultEngineRealm = "gno.land/r/" + defaultNS + "/ausd_v3/cdp_engine"
	defaultSPRealm     = "gno.land/r/" + defaultNS + "/ausd_v3/stability_pool"
	defaultPSMRealm    = "gno.land/r/" + defaultNS + "/ausd_v3/psm"
	defaultAUSDRealm   = "gno.land/r/" + defaultNS + "/ausd_v3/ausd"
	defaultGuardRealm  = "gno.land/r/" + defaultNS + "/ausd_v3/por_guard"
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
	engineRealm := flag.String("engine", envOr("AUSD_ENGINE_REALM", defaultEngineRealm), "aUSD cdp_engine realm")
	spRealm := flag.String("sp", envOr("AUSD_SP_REALM", defaultSPRealm), "aUSD stability_pool realm")
	psmRealm := flag.String("psm", envOr("AUSD_PSM_REALM", defaultPSMRealm), "aUSD psm realm")
	ausdRealm := flag.String("ausd", envOr("AUSD_TOKEN_REALM", defaultAUSDRealm), "aUSD token realm")
	porGuardRealm := flag.String("por-guard", envOr("AUSD_POR_GUARD_REALM", defaultGuardRealm), "aUSD por_guard realm")
	porRealm := flag.String("por-realm", envOr("AUSD_POR_REALM", defaultPoRRealm), "AstroOracle por_v2 realm")
	dataDir := flag.String("data", envOr("AUSD_DATA_DIR", "./data/indexer"), "Persistent snapshot/event store directory")
	startHeight := flag.Int64("start-height", 0, "Optional starting block height")
	corsOrigin := flag.String("cors-origin", envOr("AUSD_CORS_ORIGIN", "*"), "CORS Access-Control-Allow-Origin header")
	listen := flag.String("listen", envOr("AUSD_INDEXER_LISTEN", "127.0.0.1:8092"), "HTTP REST API listen address")
	poll := flag.Duration("poll", 3*time.Second, "Poll interval")
	flag.Parse()

	rpcCli, err := gno.NewClient(strings.Split(*rpcCSV, ","), 8*time.Second)
	if err != nil {
		log.Fatal(err)
	}
	st, err := store.NewFileStore(*dataDir)
	if err != nil {
		log.Fatal(err)
	}

	svc := indexer.NewService(indexer.Config{
		EngineRealm:        *engineRealm,
		StabilityPoolRealm: *spRealm,
		PSMRealm:           *psmRealm,
		AUSDRealm:          *ausdRealm,
		PoRGuardRealm:      *porGuardRealm,
		PoRRealm:           *porRealm,
		PollInterval:       *poll,
		StartHeight:        *startHeight,
		CORSOrigin:         *corsOrigin,
	}, rpcCli, st)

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
		log.Printf("ausd-indexer listening on %s (data=%s, engine=%s)", *listen, *dataDir, *engineRealm)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Printf("ausd-indexer http error: %v", err)
			stop()
		}
	}()

	svc.Run(ctx)
	shutCtx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutCtx)
}
