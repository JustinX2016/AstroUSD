import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, FlaskConical, Globe, Languages, Laptop, LogOut, RefreshCw, ShieldCheck, Wallet } from "lucide-react";
import { MODES, useApp, type Mode } from "../lib/store";
import { LOCALES, useI18n } from "../lib/i18n";
import { shortAddr, compact, fmtUsd8 } from "../lib/format";
import { Badge, cx } from "./ui";

const MODE_ICON: Record<Mode, typeof Globe> = { mainnet: ShieldCheck, onyx: FlaskConical, local: Laptop };

export function Header({ onLogoClick }: { onLogoClick?: () => void }) {
  const { mode, setMode, wallet, connect, disconnect, view, loading, refresh, toast, net } = useApp();
  const { locale, setLocale, t } = useI18n();
  const [netOpen, setNetOpen] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  const netRef = useRef<HTMLDivElement>(null);
  const langRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (netRef.current && !netRef.current.contains(target)) setNetOpen(false);
      if (langRef.current && !langRef.current.contains(target)) setLangOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setNetOpen(false);
        setLangOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const curLocale = LOCALES.find((l) => l.code === locale) ?? LOCALES[0]!;
  const modeMeta: Record<Mode, { label: string; sub: string }> = {
    mainnet: { label: t.common.networkMainnetLabel, sub: t.common.networkMainnetSub },
    onyx: { label: t.common.networkOnyxLabel, sub: t.common.networkOnyxSub },
    local: { label: t.common.networkLocalLabel, sub: t.common.networkLocalSub },
  };
  const Icon = MODE_ICON[mode];
  const gnotBranch = view.branches.find((b) => b.preset.branchId === "ugnot");
  const gnotPrice = gnotBranch && gnotBranch.priceUsd8 > 0n ? gnotBranch.priceUsd8 : view.prices["GNOT/USD"] ?? 0n;
  const wethBranch = view.branches.find((b) => b.registered && b.preset.branchId === "weth");
  const wethActive = Boolean(wethBranch);
  const ethPrice = wethBranch && wethBranch.priceUsd8 > 0n ? wethBranch.priceUsd8 : view.prices["ETH/USD"] ?? 0n;
  const ausdSym = net.realms.ausd.includes("astrousd_beta") ? "aUSDb" : "aUSD";

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3 sm:gap-4 sm:px-6">
        <button
          type="button"
          onClick={onLogoClick}
          className="group flex items-center gap-2.5 text-left focus-visible:outline-none"
        >
          <img src="/ausd.svg" alt="aUSD logo" className="h-9 w-9 rounded-xl shadow-xs transition group-hover:scale-[1.03]" />
          <div className="leading-tight">
            <div className="text-[15px] font-bold tracking-tight text-slate-900">
              aUSD <span className="font-medium text-[#0B63F6]">by Astro</span>
            </div>
            <div className="text-[11px] text-slate-500">{t.header.subtitle}</div>
          </div>
        </button>

        <div className="ml-auto hidden items-center gap-2.5 text-xs lg:flex">
          <div className="flex items-center gap-2 rounded-xl border border-slate-200/90 bg-[#F8FAFC] px-3 py-1.5">
            <span className="label !text-[10px]">{t.header.ausdSupply}</span>
            <span className="num text-sm font-bold text-slate-900">
              {view.deployed ? `${compact(view.supply, 6)} ${ausdSym}` : "—"}
            </span>
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-[#DBEAFE] bg-[#F4F8FF] px-3 py-1.5">
            {gnotPrice > 0n && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
            <span className="label !text-[10px] text-[#1D4ED8]">GNOT</span>
            <span className="num text-sm font-bold text-[#0B63F6]">
              {gnotPrice > 0n ? fmtUsd8(gnotPrice, 4) : "—"}
            </span>
          </div>
          {wethActive && (
            <div className="flex items-center gap-2 rounded-xl border border-slate-200/90 bg-[#F8FAFC] px-3 py-1.5">
              <span className="label !text-[10px]">ETH</span>
              <span className="num text-sm font-bold text-slate-900">
                {ethPrice > 0n ? fmtUsd8(ethPrice, 0) : "—"}
              </span>
            </div>
          )}
        </div>

        {/* Language switcher */}
        <div ref={langRef} className="relative ml-auto lg:ml-0">
          <button
            type="button"
            aria-label={t.common.languageLabel}
            aria-expanded={langOpen}
            onClick={() => {
              setLangOpen((x) => !x);
              setNetOpen(false);
            }}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-sm font-semibold text-slate-700 transition hover:border-[#BFDBFE] hover:text-[#0B63F6]"
          >
            <Languages size={15} className="text-[#0B63F6]" />
            <span>{curLocale.short}</span>
            <ChevronDown size={14} className={cx("transition-transform", langOpen && "rotate-180")} />
          </button>
          {langOpen && (
            <div className="card fade-up absolute right-0 mt-2 w-48 p-1.5 shadow-lg">
              {LOCALES.map((l) => {
                const active = l.code === locale;
                return (
                  <button
                    key={l.code}
                    type="button"
                    onClick={() => {
                      setLocale(l.code);
                      setLangOpen(false);
                    }}
                    className={cx(
                      "flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm transition hover:bg-[#F4F8FF]",
                      active ? "bg-[#EFF6FF] font-semibold text-[#0B63F6]" : "text-slate-700"
                    )}
                  >
                    <span>{l.native}</span>
                    <span className="flex items-center gap-1.5 text-xs text-slate-400">
                      <span>{l.short}</span>
                      {active && <Check size={14} className="text-[#0B63F6]" />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Network switcher */}
        <div ref={netRef} className="relative">
          <button
            type="button"
            aria-expanded={netOpen}
            onClick={() => {
              setNetOpen((x) => !x);
              setLangOpen(false);
            }}
            className="flex items-center gap-2 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2 text-sm font-semibold text-[#1D4ED8] transition hover:bg-[#DBEAFE]"
          >
            <Icon size={15} />
            <span className="hidden sm:inline">{modeMeta[mode].label}</span>
            <ChevronDown size={14} className={cx("transition-transform", netOpen && "rotate-180")} />
          </button>
          {netOpen && (
            <div className="card fade-up absolute right-0 mt-2 w-72 p-1.5 shadow-lg">
              {MODES.map((m) => {
                const I = MODE_ICON[m.id];
                const meta = modeMeta[m.id];
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setMode(m.id);
                      setNetOpen(false);
                    }}
                    className={cx(
                      "flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-[#F4F8FF]",
                      mode === m.id && "bg-[#EFF6FF]"
                    )}
                  >
                    <I size={16} className="mt-0.5 text-[#0B63F6]" />
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{meta.label}</div>
                      <div className="text-xs text-slate-500">{meta.sub}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          onClick={refresh}
          className="rounded-xl border border-slate-200 bg-white p-2 text-slate-500 hover:border-[#BFDBFE] hover:text-[#0B63F6]"
          title={t.common.refreshTip}
        >
          <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
        </button>

        {wallet ? (
          <button
            onClick={disconnect}
            className="group flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 hover:border-[#BFDBFE]"
            title={t.common.disconnectTip}
          >
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <span className="num">{shortAddr(wallet.address)}</span>
            {wallet.chainId && wallet.chainId !== net.chainId && <Badge tone="warn">{wallet.chainId}</Badge>}
            <LogOut size={14} className="text-slate-400 group-hover:text-slate-700" />
          </button>
        ) : (
          <button
            className="btn-primary !py-2"
            onClick={() => connect().catch((e: Error) => toast({ kind: "error", title: "Adena", detail: e.message }))}
          >
            <Wallet size={15} /> {t.common.connectAdena}
          </button>
        )}
      </div>
    </header>
  );
}
