import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  AUSDClient,
  executeManifest,
  getNetworkPreset,
  type AdenaProvider,
  type AUSDNetworkConfig,
  type TxManifest,
} from "@ausd/sdk";
import { emptyView, loadLiveView, type ProtocolView } from "./view";
import { useI18n } from "./i18n";

declare global {
  interface Window {
    adena?: AdenaProvider;
  }
}

export type Mode = "mainnet" | "onyx" | "local";

export const MODES: { id: Mode; label: string; sub: string }[] = [
  { id: "mainnet", label: "Gno.land Mainnet (gnoland-1)", sub: "Live Gno.land Mainnet RPC + Adena Wallet" },
  { id: "onyx", label: "Onyx Testnet (onyx-1)", sub: "Live Gno.land Onyx RPC + Adena Wallet" },
  { id: "local", label: "Local Devnet (gnodev)", sub: "Local node · 127.0.0.1:26657" },
];

interface DeploymentManifest {
  chainId?: string;
  rpcUrl?: string;
  gnowebUrl?: string;
  aggregatorUrl?: string;
  namespace?: string;
  tokenSymbol?: string;
  realms?: {
    oracleV2?: string;
    porV2?: string;
    ausd?: string;
    oracleAdapter?: string;
    porGuard?: string;
    stabilityPool?: string;
    cdpEngine?: string;
    psm?: string;
    mockWeth?: string;
    mockIbcUsdc?: string;
  };
  registryKeys?: {
    weth?: string;
    ibcUsdc?: string;
  };
  branchParams?: Record<string, { minDebtAusd?: string; liqGasReserveAusd?: string }>;
}

export interface TxRequest {
  title: string;
  summary: { label: string; value: string }[];
  /** Feed whose fresh M-of-N AstroOracle bundle is fetched before signing. */
  feedId?: string;
  build: (caller: string, packedObs: string) => TxManifest;
  onSuccess?: () => void;
}

export interface Toast {
  id: number;
  kind: "success" | "error" | "info";
  title: string;
  detail?: string;
}

interface Ctx {
  mode: Mode;
  setMode: (m: Mode) => void;
  net: AUSDNetworkConfig;
  client: AUSDClient;
  view: ProtocolView;
  loading: boolean;
  refresh: () => void;
  wallet: { address: string; chainId: string } | null;
  connect: () => Promise<void>;
  disconnect: () => void;
  caller: string;
  pending: TxRequest | null;
  request: (r: TxRequest) => void;
  closeRequest: () => void;
  confirm: (manifest: TxManifest) => Promise<void>;
  toasts: Toast[];
  toast: (t: Omit<Toast, "id">) => void;
  dismissToast: (id: number) => void;
}

const AppContext = createContext<Ctx | null>(null);

const MODE_STORAGE_KEY = "ausd.mode.v2";

function resolveNetwork(
  mode: Mode,
  manifests: Partial<Record<Mode, DeploymentManifest>>
): AUSDNetworkConfig {
  const base = getNetworkPreset(mode);
  const deployOverride = manifests[mode] ?? null;
  if ((mode === "mainnet" || mode === "onyx") && deployOverride) {
    const r = deployOverride.realms ?? {};
    if (deployOverride.chainId) base.chainId = deployOverride.chainId;
    if (deployOverride.rpcUrl) base.rpcUrl = deployOverride.rpcUrl;
    if (deployOverride.gnowebUrl) base.gnowebUrl = deployOverride.gnowebUrl;
    if (deployOverride.aggregatorUrl) base.aggregatorUrl = deployOverride.aggregatorUrl;
    if (deployOverride.namespace) base.namespace = deployOverride.namespace;
    if (r.oracleV2) base.oracleRealm = r.oracleV2;
    if (r.porV2) base.porRealm = r.porV2;
    if (r.ausd) base.realms.ausd = r.ausd;
    if (r.oracleAdapter) base.realms.oracleAdapter = r.oracleAdapter;
    if (r.porGuard) base.realms.porGuard = r.porGuard;
    if (r.stabilityPool) base.realms.stabilityPool = r.stabilityPool;
    if (r.cdpEngine) base.realms.cdpEngine = r.cdpEngine;
    if (r.psm) base.realms.psm = r.psm;
    if (r.mockWeth !== undefined) {
      base.realms.mockWeth = r.mockWeth || undefined;
      const weth = base.branches.find((b) => b.branchId === "weth");
      if (weth) {
        weth.tokenRealm = r.mockWeth;
        weth.tokenRegistryKey = r.mockWeth ? deployOverride.registryKeys?.weth || `${r.mockWeth}.wETH` : "";
      }
    }
    if (r.mockIbcUsdc !== undefined) {
      base.realms.mockIbcUsdc = r.mockIbcUsdc || undefined;
      const usdc = base.psmAssets.find((a) => a.assetId === "ibcUSDC");
      if (usdc) {
        usdc.tokenRealm = r.mockIbcUsdc;
        usdc.tokenRegistryKey = r.mockIbcUsdc ? deployOverride.registryKeys?.ibcUsdc || `${r.mockIbcUsdc}.ibcUSDC` : "";
      }
    }
    if (deployOverride.branchParams) {
      for (const b of base.branches) {
        const bp = deployOverride.branchParams[b.branchId];
        if (bp?.minDebtAusd) b.minDebtAusd = BigInt(bp.minDebtAusd);
        if (bp?.liqGasReserveAusd) b.liqGasReserveAusd = BigInt(bp.liqGasReserveAusd);
      }
    }
  }
  // Route Mainnet & Onyx RPC + AstroOracle Pull-API through same-origin proxy (Vite in dev, Nginx in prod)
  // to avoid browser CORS blocks, keeping direct RPC endpoints in rpcUrls as failover.
  if (typeof window !== "undefined") {
    if (mode === "mainnet") {
      base.rpcUrls = [base.rpcUrl, ...(base.rpcUrls ?? [])];
      base.rpcUrl = "/api/mainnet-rpc";
      base.aggregatorUrl = "/api/mainnet-pull";
    } else if (mode === "onyx") {
      base.rpcUrls = [base.rpcUrl, ...(base.rpcUrls ?? [])];
      base.rpcUrl = "/api/onyx-rpc";
      base.aggregatorUrl = "/api/pull";
    }
  }
  return base;
}

async function fetchManifest(url: string): Promise<DeploymentManifest | null> {
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok || !res.headers.get("content-type")?.includes("json")) return null;
    const data = (await res.json()) as DeploymentManifest;
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [mode, setModeState] = useState<Mode>(() => {
    const saved = typeof localStorage !== "undefined" ? localStorage.getItem(MODE_STORAGE_KEY) : null;
    return saved === "onyx" || saved === "local" ? saved : "mainnet";
  });
  const [manifests, setManifests] = useState<Partial<Record<Mode, DeploymentManifest>>>({});

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchManifest("/deployment-mainnet.json"), fetchManifest("/deployment-onyx.json")]).then(
      ([mainnet, onyx]) => {
        if (cancelled) return;
        const next: Partial<Record<Mode, DeploymentManifest>> = {};
        if (mainnet) next.mainnet = mainnet;
        if (onyx) next.onyx = onyx;
        setManifests(next);
      }
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const net = useMemo(() => resolveNetwork(mode, manifests), [mode, manifests]);
  const client = useMemo(() => new AUSDClient(net), [net]);
  const [live, setLive] = useState<ProtocolView | null>(null);
  const [loading, setLoading] = useState(true);
  const [wallet, setWallet] = useState<{ address: string; chainId: string } | null>(null);
  const [pending, setPending] = useState<TxRequest | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(1);
  const loadSeq = useRef(0);

  const toast = useCallback((t: Omit<Toast, "id">) => {
    const id = toastId.current++;
    setToasts((xs) => [...xs, { ...t, id }]);
    setTimeout(() => setToasts((xs) => xs.filter((x) => x.id !== id)), 6000);
  }, []);
  const dismissToast = useCallback((id: number) => setToasts((xs) => xs.filter((x) => x.id !== id)), []);

  const setMode = useCallback((m: Mode) => {
    setModeState(m);
    setLive(null);
    localStorage.setItem(MODE_STORAGE_KEY, m);
  }, []);

  const caller = wallet?.address ?? "";

  const refresh = useCallback(() => {
    const seq = ++loadSeq.current;
    setLoading(true);
    loadLiveView(client, wallet?.address ?? null)
      .then((v) => {
        if (seq === loadSeq.current) setLive(v);
      })
      .catch((e: unknown) => toast({ kind: "error", title: t.toasts.rpcFailed, detail: String(e) }))
      .finally(() => {
        if (seq === loadSeq.current) setLoading(false);
      });
  }, [client, wallet?.address, toast, t.toasts.rpcFailed]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 20_000);
    return () => clearInterval(timer);
  }, [refresh]);

  const view = useMemo<ProtocolView>(() => live ?? emptyView(net, caller), [live, net, caller]);

  const connect = useCallback(async () => {
    const adena = window.adena;
    if (!adena) {
      window.open("https://adena.app", "_blank", "noopener");
      throw new Error(t.toasts.adenaNotInstalled);
    }
    const est = await adena.AddEstablish("aUSD — Astro Stablecoin");
    if (est.status !== "success" && est.code !== 4001) throw new Error(est.message || t.toasts.connectionRejected);
    const acc = await adena.GetAccount();
    if (!acc.data?.address) throw new Error(acc.message || t.toasts.noActiveAccount);
    if (acc.data.chainId && acc.data.chainId !== net.chainId && adena.SwitchNetwork) {
      await adena.SwitchNetwork(net.chainId).catch(() => undefined);
    }
    setWallet({ address: acc.data.address, chainId: acc.data.chainId });
    toast({ kind: "success", title: t.toasts.adenaConnected, detail: acc.data.address });
  }, [net.chainId, toast, t.toasts]);

  const disconnect = useCallback(() => setWallet(null), []);

  const request = useCallback((r: TxRequest) => setPending(r), []);
  const closeRequest = useCallback(() => setPending(null), []);

  const confirm = useCallback(
    async (manifest: TxManifest) => {
      const req = pending;
      if (!req) return;
      if (!window.adena) throw new Error(t.toasts.adenaNotDetected);
      if (!wallet) throw new Error(t.toasts.connectFirst);
      const res = await executeManifest(window.adena, manifest, {
        expectedChainId: net.chainId,
        expectedCaller: wallet.address,
      });
      toast({ kind: "success", title: req.title, detail: res.hash ? `tx ${res.hash.slice(0, 16)}…` : t.toasts.broadcastOk });
      setPending(null);
      req.onSuccess?.();
      setTimeout(refresh, 2500);
    },
    [pending, wallet, net.chainId, toast, refresh, t.toasts]
  );

  const value: Ctx = {
    mode,
    setMode,
    net,
    client,
    view,
    loading,
    refresh,
    wallet,
    connect,
    disconnect,
    caller,
    pending,
    request,
    closeRequest,
    confirm,
    toasts,
    toast,
    dismissToast,
  };
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): Ctx {
  const c = useContext(AppContext);
  if (!c) throw new Error("useApp outside AppProvider");
  return c;
}
