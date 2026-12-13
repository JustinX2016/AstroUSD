import {
  ArrowRight,
  BookOpen,
  Bot,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Landmark,
  Layers,
  Lock,
  PiggyBank,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { useApp } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { compact, pct } from "../lib/format";

export type AppTab = "overview" | "vaults" | "earn" | "redeem" | "por" | "docs";

const PROBLEM_ICONS = [Layers, ShieldAlert, Scale, Bot] as const;
const ECO_ICONS = [Cpu, Sparkles, TrendingUp, Lock] as const;

export function OverviewPage({ onNavigate }: { onNavigate: (tab: AppTab) => void }) {
  const { view, net } = useApp();
  const { t, fmt } = useI18n();
  const o = t.overview;
  const gnot = view.branches.find((b) => b.preset.branchId === "ugnot");
  const wethPor = view.por.find((r) => r.reserveId === "WETH_BRIDGE");
  const invOk = view.invariants.filter((i) => i.ok).length;
  const gnotPrice = view.prices["GNOT/USD"] ?? 0n;

  return (
    <div className="w-full">
      {/* ==================== BAND 1: HERO (#FFFFFF) ==================== */}
      <section className="relative overflow-hidden border-b border-slate-200/80 bg-white">
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-96"
          style={{
            backgroundImage: "radial-gradient(900px 360px at 50% -20%, rgba(11, 99, 246, 0.08), transparent 70%)",
          }}
        />
        <div className="relative mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:py-20">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            {/* Left column */}
            <div className="lg:col-span-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-1.5 text-xs font-semibold text-[#1D4ED8]">
                <span className="h-2 w-2 rounded-full bg-[#0B63F6]" />
                {fmt(o.hero.badge, { chainId: net.chainId })}
              </div>

              <h1 className="mt-5 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl sm:leading-[1.1]">
                {o.hero.titleStart}
                <span className="bg-linear-to-r from-[#0B63F6] to-[#0284C7] bg-clip-text text-transparent">
                  {o.hero.titleHighlight}
                </span>
              </h1>

              <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
                {o.hero.leadPrefix}
                <strong className="font-semibold text-slate-900">GNOT</strong>
                {o.hero.leadMid}
                <strong className="font-semibold text-slate-900">ETH</strong>
                {o.hero.leadSuffix}
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <button className="btn-primary !px-6 !py-3 text-base" onClick={() => onNavigate("vaults")}>
                  <Landmark size={18} /> {o.hero.ctaBorrow} <ArrowRight size={16} />
                </button>
                <button className="btn-ghost !px-6 !py-3 text-base" onClick={() => onNavigate("docs")}>
                  <BookOpen size={17} /> {o.hero.ctaDocs}
                </button>
              </div>

              {/* 4 Live onyx-1 KPI tiles */}
              <div className="mt-9 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <KpiTile
                  label={o.hero.kpiSupply}
                  value={view.deployed ? compact(view.supply, 6) : "—"}
                  sub={view.deployed ? t.common.liveOnChain : t.common.pendingActivation}
                />
                <KpiTile
                  label={gnot && gnot.tcrBps > 0n ? o.hero.kpiGnotBacking : o.hero.kpiGnotPrice}
                  value={
                    gnot && gnot.tcrBps > 0n
                      ? pct(gnot.tcrBps, 0)
                      : gnotPrice > 0n
                        ? `$${(Number(gnotPrice) / 1e8).toFixed(4)}`
                        : "—"
                  }
                  sub={
                    gnot && gnot.tcrBps > 0n
                      ? o.hero.kpiMinColl
                      : view.pricesLive
                        ? o.hero.kpiLiveFeed
                        : o.hero.kpiOracleFeed
                  }
                  tone="blue"
                />
                <KpiTile
                  label={o.hero.kpiWethReserve}
                  value={wethPor ? pct(wethPor.backingRatioBps, 1) : "—"}
                  sub={wethPor ? (wethPor.autoPaused ? o.hero.kpiMintPaused : o.hero.kpiVerified) : o.hero.kpiPor}
                  tone={wethPor ? (wethPor.autoPaused ? "danger" : "ok") : undefined}
                />
                <KpiTile
                  label={o.hero.kpiHealth}
                  value={
                    view.invariants.length > 0
                      ? fmt(o.hero.kpiPassed, { ok: invOk, total: view.invariants.length })
                      : "—"
                  }
                  sub={o.hero.kpiSafetyChecks}
                  tone={view.invariants.length > 0 ? (invOk === view.invariants.length ? "ok" : "danger") : undefined}
                />
              </div>
            </div>

            {/* Right column — framed visual */}
            <div className="lg:col-span-6">
              <div className="overflow-hidden rounded-3xl border border-[#DBEAFE] bg-[#F4F8FF] p-2.5 shadow-[0_24px_60px_-20px_rgba(11,99,246,0.22)]">
                <img
                  src="/assets/ausd-hero.jpg"
                  alt={o.hero.heroAlt}
                  className="w-full rounded-2xl border border-white/80 object-cover"
                />
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-2 text-xs text-slate-500">
                <span>{o.hero.captionFlow}</span>
                <span className="num text-[#0B63F6]">{fmt(o.hero.captionNetwork, { chainId: net.chainId })}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ==================== BAND 2: PROBLEMS WE SOLVE (#F4F8FF) ==================== */}
      <section className="border-b border-[#DBEAFE] bg-[#F4F8FF] py-16 lg:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="max-w-2xl">
            <div className="label text-[#0B63F6]">{o.problems.eyebrow}</div>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{o.problems.title}</h2>
            <p className="mt-3 text-base text-slate-600">{o.problems.subtitle}</p>
          </div>

          <div className="mt-10 grid gap-5 md:grid-cols-2">
            {o.problems.items.map((p, idx) => {
              const Icon = PROBLEM_ICONS[idx]!;
              return (
                <div
                  key={idx}
                  className="group rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs transition hover:border-[#93C5FD] hover:shadow-[0_16px_36px_-18px_rgba(11,99,246,0.2)]"
                >
                  <div className="flex items-start gap-4">
                    <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-[#DBEAFE] bg-[#EFF6FF] text-[#0B63F6] transition group-hover:bg-[#0B63F6] group-hover:text-white">
                      <Icon size={20} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold uppercase tracking-wider text-rose-600">
                        {o.problems.problemBadge}
                      </div>
                      <h3 className="mt-0.5 text-base font-bold text-slate-900">{p.problem}</h3>
                      <p className="mt-1 text-sm text-slate-500">{p.cause}</p>

                      <div className="mt-4 rounded-xl border border-[#DBEAFE] bg-[#F4F8FF] p-3.5">
                        <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#0B63F6]">
                          <CheckCircle2 size={13} /> {o.problems.solutionPrefix}
                          {p.solution}
                        </div>
                        <p className="mt-1 text-sm leading-relaxed text-slate-700">{p.detail}</p>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ==================== BAND 3: ARCHITECTURE & 4 PILLARS (#FFFFFF) ==================== */}
      <section className="border-b border-slate-200/80 bg-white py-16 lg:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl">
              <div className="label text-[#0B63F6]">{o.arch.eyebrow}</div>
              <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{o.arch.title}</h2>
              <p className="mt-3 text-base text-slate-600">{o.arch.subtitle}</p>
            </div>
            <button className="btn-ghost" onClick={() => onNavigate("docs")}>
              {o.arch.cta} <ArrowRight size={15} />
            </button>
          </div>

          <div className="mt-10 grid items-center gap-10 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <div className="overflow-hidden rounded-3xl border border-[#DBEAFE] bg-[#F4F8FF] p-2.5 shadow-[0_20px_48px_-20px_rgba(11,99,246,0.18)]">
                <img
                  src="/assets/ausd-architecture.jpg"
                  alt={o.arch.imgAlt}
                  className="w-full rounded-2xl border border-white object-cover"
                />
              </div>
            </div>
            <div className="space-y-3.5 lg:col-span-6">
              {o.arch.layers.map((layer) => (
                <div
                  key={layer.step}
                  className="rounded-2xl border border-slate-200 bg-white p-4 transition hover:border-[#93C5FD] hover:bg-[#F4F8FF]/50"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#0B63F6]">{layer.step}</span>
                    <span className="rounded-md border border-[#DBEAFE] bg-[#EFF6FF] px-2 py-0.5 text-[11px] font-medium text-[#1D4ED8]">
                      {layer.tag}
                    </span>
                  </div>
                  <h3 className="mt-1.5 text-base font-bold text-slate-900">{layer.title}</h3>
                  <p className="mt-1 text-sm text-slate-600">{layer.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ==================== BAND 4: SPOTLIGHT A — POR CIRCUIT BREAKER (#F4F8FF) ==================== */}
      <section className="border-b border-[#DBEAFE] bg-[#F4F8FF] py-16 lg:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="grid items-center gap-10 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <div className="overflow-hidden rounded-3xl border border-[#DBEAFE] bg-white p-2.5 shadow-[0_20px_50px_-20px_rgba(11,99,246,0.2)]">
                <img
                  src="/assets/ausd-por-shield.jpg"
                  alt={o.porShield.imgAlt}
                  className="w-full rounded-2xl object-cover"
                />
              </div>
            </div>
            <div className="lg:col-span-6">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-[#BFDBFE] bg-white px-3 py-1 text-xs font-semibold text-[#1D4ED8]">
                <ShieldCheck size={14} /> {o.porShield.badge}
              </div>
              <h2 className="mt-3 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{o.porShield.title}</h2>
              <p className="mt-3 text-base leading-relaxed text-slate-600">
                {o.porShield.bodyPrefix}
                <strong className="text-slate-900">wETH</strong>
                {o.porShield.bodyMid1}
                <strong className="text-slate-900">USDC</strong>
                {o.porShield.bodyMid2}
                <strong className="text-slate-900">GNOT</strong>
                {o.porShield.bodySuffix}
              </p>

              <ul className="mt-5 space-y-2.5 text-sm text-slate-700">
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-[#0B63F6]" />
                  <span>
                    <b>{o.porShield.bullet1Title}</b> {o.porShield.bullet1Body}
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-[#0B63F6]" />
                  <span>
                    <b>{o.porShield.bullet2Title}</b> {o.porShield.bullet2Body}
                  </span>
                </li>
              </ul>

              <div className="mt-7 flex flex-wrap gap-3">
                <button className="btn-primary !px-5 !py-3" onClick={() => onNavigate("por")}>
                  <ShieldCheck size={16} /> {o.porShield.ctaMonitor}
                </button>
                <button className="btn-ghost !px-5 !py-3" onClick={() => onNavigate("redeem")}>
                  {o.porShield.ctaPsm}
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ==================== BAND 5: SPOTLIGHT B — PEG & REAL YIELD (#FFFFFF) ==================== */}
      <section className="border-b border-slate-200/80 bg-white py-16 lg:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="grid items-center gap-10 lg:grid-cols-12">
            <div className="order-2 lg:order-1 lg:col-span-6">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-1 text-xs font-semibold text-[#1D4ED8]">
                <TrendingUp size={14} /> {o.pegYield.badge}
              </div>
              <h2 className="mt-3 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{o.pegYield.title}</h2>
              <p className="mt-3 text-base leading-relaxed text-slate-600">
                {o.pegYield.bodyPrefix}
                <strong className="text-slate-900">{o.pegYield.bodyHighlight}</strong>
                {o.pegYield.bodySuffix}
              </p>

              <div className="mt-5 grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-[#DBEAFE] bg-[#F4F8FF] p-3.5 text-center">
                  <div className="num text-2xl font-extrabold text-[#0B63F6]">75%</div>
                  <div className="mt-0.5 text-xs font-semibold text-slate-700">{o.pegYield.splitSp}</div>
                  <div className="text-[11px] text-slate-500">{o.pegYield.splitSpSub}</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-center">
                  <div className="num text-2xl font-extrabold text-slate-900">15%</div>
                  <div className="mt-0.5 text-xs font-semibold text-slate-700">{o.pegYield.splitReserve}</div>
                  <div className="text-[11px] text-slate-500">{o.pegYield.splitReserveSub}</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-center">
                  <div className="num text-2xl font-extrabold text-slate-900">10%</div>
                  <div className="mt-0.5 text-xs font-semibold text-slate-700">{o.pegYield.splitOracle}</div>
                  <div className="text-[11px] text-slate-500">{o.pegYield.splitOracleSub}</div>
                </div>
              </div>

              <div className="mt-7 flex flex-wrap gap-3">
                <button className="btn-primary !px-5 !py-3" onClick={() => onNavigate("earn")}>
                  <PiggyBank size={16} /> {o.pegYield.ctaPool}
                </button>
                <button className="btn-ghost !px-5 !py-3" onClick={() => onNavigate("vaults")}>
                  {o.pegYield.ctaVault}
                </button>
              </div>
            </div>

            <div className="order-1 lg:order-2 lg:col-span-6">
              <div className="overflow-hidden rounded-3xl border border-[#DBEAFE] bg-[#F4F8FF] p-2.5 shadow-[0_20px_50px_-20px_rgba(11,99,246,0.18)]">
                <img
                  src="/assets/ausd-peg-flywheel.jpg"
                  alt={o.pegYield.imgAlt}
                  className="w-full rounded-2xl border border-white object-cover"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ==================== BAND 6: SCORECARD & ASTRO ECOSYSTEM (#F4F8FF) ==================== */}
      <section className="bg-[#F4F8FF] py-16 lg:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="text-center">
            <div className="label text-[#0B63F6]">{o.scorecard.eyebrow}</div>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{o.scorecard.title}</h2>
          </div>

          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {o.scorecard.items.map((item) => (
              <div
                key={item.label}
                className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs transition hover:border-[#93C5FD]"
              >
                <div className="num text-3xl font-extrabold text-[#0B63F6]">{item.value}</div>
                <div className="mt-1 text-sm font-bold text-slate-900">{item.label}</div>
                <div className="mt-0.5 text-xs text-slate-500">{item.sub}</div>
              </div>
            ))}
          </div>

          {/* Astro Flywheel Strip */}
          <div className="mt-10 rounded-2xl border border-[#DBEAFE] bg-white p-6 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="label text-[#0B63F6]">{o.ecosystem.eyebrow}</div>
                <h3 className="mt-1 text-lg font-bold text-slate-900">{o.ecosystem.title}</h3>
              </div>
              <a
                href={net.astroPerpUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0B63F6] hover:text-[#1D4ED8]"
              >
                {o.ecosystem.openAstroPerp} <ExternalLink size={14} />
              </a>
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-4">
              {o.ecosystem.nodes.map((node, idx) => {
                const I = ECO_ICONS[idx]!;
                const active = idx === 1;
                return (
                  <div
                    key={idx}
                    className={`rounded-xl border p-4 ${
                      active ? "border-[#0B63F6] bg-[#EFF6FF] shadow-xs" : "border-slate-200 bg-slate-50/60"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <I size={16} className={active ? "text-[#0B63F6]" : "text-slate-600"} />
                      <span className="text-sm font-bold text-slate-900">{node.name}</span>
                    </div>
                    <div className="mt-1 text-xs text-slate-600">{node.role}</div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Bottom Royal Blue Gradient CTA Banner */}
          <div className="mt-10 overflow-hidden rounded-3xl bg-linear-to-r from-[#0B63F6] via-[#1D4ED8] to-[#0284C7] p-8 text-white shadow-[0_24px_60px_-20px_rgba(11,99,246,0.55)] sm:p-10">
            <div className="flex flex-wrap items-center justify-between gap-6">
              <div className="max-w-xl">
                <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{o.cta.title}</h2>
                <p className="mt-2 text-sm text-blue-100 sm:text-base">
                  {o.cta.bodyPrefix}
                  <span className="num font-semibold text-white">{net.chainId}</span>
                  {o.cta.bodySuffix}
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <button
                  onClick={() => onNavigate("vaults")}
                  className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3 text-sm font-bold text-[#0B63F6] shadow-md transition hover:bg-blue-50"
                >
                  {o.cta.btnVaults} <ArrowRight size={16} />
                </button>
                <button
                  onClick={() => onNavigate("docs")}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/35 bg-white/10 px-6 py-3 text-sm font-bold text-white backdrop-blur-xs transition hover:bg-white/20"
                >
                  <BookOpen size={16} /> {o.cta.btnDocs}
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function KpiTile({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub: string;
  tone?: "ok" | "blue" | "danger";
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-[#F4F8FF]/70 p-3">
      <div className="label !text-[10px]">{label}</div>
      <div
        className={`num mt-1 truncate text-lg font-bold ${
          tone === "ok"
            ? "text-emerald-700"
            : tone === "blue"
              ? "text-[#0B63F6]"
              : tone === "danger"
                ? "text-rose-600"
                : "text-slate-900"
        }`}
      >
        {value}
      </div>
      <div className="truncate text-[11px] text-slate-500">{sub}</div>
    </div>
  );
}
