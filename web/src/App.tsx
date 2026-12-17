import { useEffect, useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  Droplets,
  ExternalLink,
  Home,
  Info,
  Landmark,
  PiggyBank,
  Scale,
  ShieldCheck,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import { AppProvider, useApp } from "./lib/store";
import { I18nProvider, useI18n } from "./lib/i18n";
import { Header } from "./components/Header";
import { TxModal } from "./components/TxModal";
import { Note, cx } from "./components/ui";
import { OverviewPage, type AppTab } from "./pages/OverviewPage";
import { VaultsPage } from "./pages/VaultsPage";
import { StabilityPoolPage } from "./pages/StabilityPoolPage";
import { RedeemPsmPage } from "./pages/RedeemPsmPage";
import { PorMonitorPage } from "./pages/PorMonitorPage";
import { DocsPage } from "./pages/DocsPage";
import { fmtAusd, fmtTok } from "./lib/format";

const TAB_IDS: { id: AppTab; icon: typeof Landmark }[] = [
  { id: "overview", icon: Home },
  { id: "vaults", icon: Landmark },
  { id: "earn", icon: PiggyBank },
  { id: "redeem", icon: Scale },
  { id: "por", icon: ShieldCheck },
  { id: "docs", icon: BookOpen },
];

function tabFromHash(): AppTab {
  const h = window.location.hash.replace("#", "");
  return (TAB_IDS.find((t) => t.id === h)?.id ?? "overview") as AppTab;
}

function Shell() {
  const { view, net, client, wallet, connect, request, toasts, toast, dismissToast } = useApp();
  const { t, fmt } = useI18n();
  const [tab, setTab] = useState<AppTab>(tabFromHash);

  const tabs: { id: AppTab; label: string; sub: string; icon: typeof Landmark }[] = [
    { id: "overview", label: t.nav.overview, sub: t.nav.overviewSub, icon: Home },
    { id: "vaults", label: t.nav.vaults, sub: t.nav.vaultsSub, icon: Landmark },
    { id: "earn", label: t.nav.earn, sub: t.nav.earnSub, icon: PiggyBank },
    { id: "redeem", label: t.nav.redeem, sub: t.nav.redeemSub, icon: Scale },
    { id: "por", label: t.nav.por, sub: t.nav.porSub, icon: ShieldCheck },
    { id: "docs", label: t.nav.docs, sub: t.nav.docsSub, icon: BookOpen },
  ];

  useEffect(() => {
    const on = () => setTab(tabFromHash());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  const go = (tb: AppTab) => {
    window.location.hash = tb;
    setTab(tb);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const isEditorial = tab === "overview" || tab === "docs";
  const ausdSym = net.realms.ausd.includes("astrousd_beta") ? "aUSDb" : "aUSD";
  const wethDec = view.branches.find((b) => b.preset.branchId === "weth")?.preset.collateralDecimals ?? 8;

  const claimToken = (label: string, realmPath: string | undefined, desc: string) => {
    if (!realmPath) return;
    request({
      title: fmt(t.nav.claimFaucetTitle, { label }),
      summary: [
        { label: t.nav.realmLabel, value: realmPath.replace("gno.land/", "") },
        { label: t.nav.faucetLabel, value: desc },
      ],
      build: (caller) => client.buildFaucet({ caller, tokenRealm: realmPath }),
    });
  };

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <Header onLogoClick={() => go("overview")} />

      {/* Clean White & Royal Blue navigation bar */}
      <div className="border-b border-slate-200/80 bg-[#F4F8FF]/70">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <nav className="flex gap-1 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-1 shadow-2xs">
            {tabs.map((tb) => {
              const I = tb.icon;
              const active = tab === tb.id;
              return (
                <button
                  key={tb.id}
                  onClick={() => go(tb.id)}
                  className={cx(
                    "flex items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-semibold transition",
                    active ? "bg-[#0B63F6] text-white shadow-xs" : "text-slate-600 hover:bg-[#F4F8FF] hover:text-[#0B63F6]"
                  )}
                >
                  <I size={15} className={active ? "text-white" : "text-slate-400"} />
                  {tb.label}
                  <span className={cx("hidden text-xs font-normal xl:inline", active ? "text-blue-100" : "text-slate-400")}>
                    {tb.sub}
                  </span>
                </button>
              );
            })}
          </nav>

          {/* On-chain Wallet & Testnet Faucets bar (interactive dApp tabs) */}
          {!isEditorial && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {wallet ? (
                <span className="num rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-slate-700 shadow-2xs">
                  {fmtTok(view.wallet.ugnot, 6, 1)} GNOT
                  {net.realms.mockWeth ? ` · ${fmtTok(view.wallet.weth, wethDec, 2)} wETH` : ""}
                  {net.realms.mockIbcUsdc ? ` · ${fmtTok(view.wallet.ibcusdc, 6, 0)} ibcUSDC` : ""}
                  {` · ${fmtAusd(view.wallet.ausd, 2)} ${ausdSym}`}
                </span>
              ) : (
                <button
                  className="btn-ghost !px-2.5 !py-1.5 text-xs"
                  onClick={() => connect().catch((e: Error) => toast({ kind: "error", title: "Adena", detail: e.message }))}
                >
                  <Wallet size={13} /> {t.common.connectAdena}
                </button>
              )}
              {net.faucetUrl || net.realms.mockWeth || net.realms.mockIbcUsdc ? (
                <span className="hidden text-[11px] font-medium text-slate-400 md:inline">· {t.nav.faucetsHint}</span>
              ) : null}
              {net.faucetUrl && (
                <a
                  href={net.faucetUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-ghost !px-2.5 !py-1.5 text-xs"
                >
                  {t.nav.gnotFaucet} <ExternalLink size={12} />
                </a>
              )}
              {net.realms.mockWeth && (
                <button
                  className="btn-ghost !px-2.5 !py-1.5 text-xs"
                  onClick={() => claimToken("wETH", net.realms.mockWeth, t.nav.wethFaucetDesc)}
                >
                  <Droplets size={13} className="text-[#0B63F6]" /> {t.nav.wethFaucet}
                </button>
              )}
              {net.realms.mockIbcUsdc && (
                <button
                  className="btn-ghost !px-2.5 !py-1.5 text-xs"
                  onClick={() => claimToken("ibcUSDC", net.realms.mockIbcUsdc, t.nav.usdcFaucetDesc)}
                >
                  <Droplets size={13} className="text-[#0284C7]" /> {t.nav.usdcFaucet}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {tab === "overview" ? (
        <main className="fade-up">
          <OverviewPage onNavigate={go} />
        </main>
      ) : tab === "docs" ? (
        <main className="fade-up bg-[#F4F8FF]/40">
          <DocsPage />
        </main>
      ) : (
        <main className="mx-auto max-w-7xl px-4 pb-20 pt-6 sm:px-6">
          {view.notices.length > 0 && (() => {
            const topNotice = view.notices.includes("oracle_offline")
              ? "oracle_offline"
              : view.notices.includes("awaiting_activation")
                ? "awaiting_activation"
                : "por_pending";
            const message =
              topNotice === "oracle_offline"
                ? t.common.statusOracleOffline
                : topNotice === "awaiting_activation"
                  ? fmt(t.common.statusAwaitingActivation, { chainId: net.chainId })
                  : t.common.statusPorPending;
            return (
              <div className="mb-5">
                <Note tone={topNotice === "oracle_offline" ? "warn" : "info"}>{message}</Note>
              </div>
            );
          })()}
          <div key={tab} className="fade-up">
            {tab === "vaults" && <VaultsPage />}
            {tab === "earn" && <StabilityPoolPage />}
            {tab === "redeem" && <RedeemPsmPage />}
            {tab === "por" && <PorMonitorPage />}
          </div>
        </main>
      )}

      <footer className="border-t border-slate-200 bg-white py-8 text-center text-xs text-slate-500">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <span className="font-semibold text-slate-800">{t.footer.brand}</span> · {t.footer.tagline}
        </div>
      </footer>

      <TxModal />

      <div className="fixed bottom-4 right-4 z-[60] flex w-[min(92vw,380px)] flex-col gap-2">
        {toasts.map((toastItem) => (
          <div
            key={toastItem.id}
            className={cx(
              "card fade-up flex items-start gap-3 p-3.5",
              toastItem.kind === "success" && "border-emerald-200 bg-white",
              toastItem.kind === "error" && "border-rose-200 bg-rose-50",
              toastItem.kind === "info" && "border-[#BFDBFE] bg-[#F4F8FF]"
            )}
          >
            {toastItem.kind === "success" ? (
              <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-600" />
            ) : toastItem.kind === "error" ? (
              <XCircle size={18} className="mt-0.5 shrink-0 text-rose-600" />
            ) : (
              <Info size={18} className="mt-0.5 shrink-0 text-[#0B63F6]" />
            )}
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-slate-900">{toastItem.title}</div>
              {toastItem.detail && <div className="num mt-0.5 break-all text-xs text-slate-600">{toastItem.detail}</div>}
            </div>
            <button onClick={() => dismissToast(toastItem.id)} className="text-slate-400 hover:text-slate-700">
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <I18nProvider>
      <AppProvider>
        <Shell />
      </AppProvider>
    </I18nProvider>
  );
}
