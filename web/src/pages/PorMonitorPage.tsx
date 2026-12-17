import { evaluatePoRHealth, ICR_INFINITE } from "@ausd/sdk";
import {
  Activity,
  ArrowUpRight,
  CheckCircle2,
  Coins,
  ExternalLink,
  Globe,
  Landmark,
  Radio,
  ShieldCheck,
  ShieldHalf,
  XCircle,
} from "lucide-react";
import { useApp } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { ago, compact, fmtUsd8, icrTone, pct, shortAddr } from "../lib/format";
import { Badge, Card, Dot, MetricCard, PageIntro, SectionTitle, cx } from "../components/ui";

export function PorMonitorPage() {
  const { view, net } = useApp();
  const { t, fmt } = useI18n();
  const p = t.por;
  const hasInvariants = view.invariants.length > 0;
  const allOk = hasInvariants && view.invariants.every((i) => i.ok);
  const sumDebt = view.branches.reduce((s, b) => s + b.totalDebt, 0n);
  const psmActive = Boolean(view.psm.asset.tokenRealm);
  const ausdSym = net.realms.ausd.includes("astrousd_beta") ? "aUSDb" : "aUSD";
  const gnotPrice = view.prices["GNOT/USD"] ?? 0n;

  return (
    <div className="space-y-6">
      <PageIntro badge={p.introBadge} title={p.introTitle} subtitle={p.introSub} />

      {/* Prominent 4-Card Safety & Solvency Telemetry */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          highlight={allOk}
          tone={!hasInvariants ? "neutral" : allOk ? "ok" : "danger"}
          icon={<ShieldCheck size={15} />}
          label={p.safetyHeader}
          value={!hasInvariants ? p.waitingActivation : allOk ? p.allChecksPassed : p.violation}
          sub={
            hasInvariants
              ? fmt(p.realmsPassing, { ok: view.invariants.filter((i) => i.ok).length, total: view.invariants.length, chainId: net.chainId })
              : fmt(p.liveTarget, { chainId: net.chainId })
          }
        />
        <MetricCard
          icon={<Coins size={15} />}
          label={p.ausdSupply}
          value={view.deployed ? `${compact(view.supply, 6)} ${ausdSym}` : "—"}
          sub={fmt(p.chainPrefix, { chainId: net.chainId })}
        />
        <MetricCard
          icon={<Landmark size={15} />}
          label={p.cdpDebt}
          value={view.deployed ? `${compact(sumDebt, 6)} ${ausdSym}` : "—"}
          sub={view.supply > 0n ? fmt(p.overcollateralized, { pct: pct((sumDebt * 10000n) / view.supply, 1) }) : p.noDebtMinted}
        />
        {psmActive ? (
          <MetricCard
            icon={<ShieldHalf size={15} />}
            label={p.psmBacked}
            value={view.deployed ? `${compact(view.psm.minted, 6)} ${ausdSym}` : "—"}
            sub={view.supply > 0n ? fmt(p.capSupply, { pct: pct((view.psm.minted * 10000n) / view.supply, 1) }) : p.cap25Supply}
          />
        ) : (
          <MetricCard
            tone={gnotPrice > 0n ? "blue" : "neutral"}
            icon={<Activity size={15} />}
            label="GNOT / USD"
            value={gnotPrice > 0n ? fmtUsd8(gnotPrice, 4) : "—"}
            sub={`${view.porMeta.threshold}-of-${view.porMeta.signerCount} Signers · AstroOracle`}
          />
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <PorTable />
          <InvariantTable />
          <RealmExplorerCard />
        </div>
        <div className="space-y-6 lg:col-span-4">
          <ProtectionMatrixCard />
          <PerpCta />
        </div>
      </div>
    </div>
  );
}

function PorTable() {
  const { view, net } = useApp();
  const { t, fmt } = useI18n();
  const p = t.por;
  return (
    <Card className="card-pad">
      <SectionTitle
        icon={<Radio size={18} />}
        title={p.porTitle}
        sub={
          <span className="num text-xs">
            {fmt(p.porSub, {
              realm: net.porRealm.replace("gno.land/r/", "r/"),
              threshold: view.porMeta.threshold,
              count: view.porMeta.signerCount,
            })}
          </span>
        }
        right={<Badge tone={view.porLive ? "ok" : "warn"}>{view.porLive ? p.liveOnChain : p.step0Pending}</Badge>}
      />
      {view.por.length === 0 ? (
        <div className="rounded-xl border border-[#DBEAFE] bg-[#F4F8FF]/70 px-4 py-3 text-xs text-slate-600 sm:text-sm">
          {view.porLive ? p.porEmptyActive : fmt(p.porEmptyAwaiting, { realm: net.porRealm })}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-sm">
            <thead>
              <tr className="text-left">
                {[p.colReserve, p.colAsset, p.colReservesLiabilities, p.colBacking, p.colRound, p.colUpdated, p.colMintGuard].map((h) => (
                  <th key={h} className="label pb-2 pr-3 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.por.map((r) => {
                const h = evaluatePoRHealth(r, view.now, r.reserveId);
                return (
                  <tr key={r.reserveId} className={cx("border-t border-slate-100 transition-colors", !h.healthy && "bg-rose-50/70")}>
                    <td className="py-3 pr-3">
                      <div className="flex items-center gap-2">
                        <Dot ok={h.healthy} />
                        <span className="num font-semibold text-slate-900">{r.reserveId}</span>
                      </div>
                    </td>
                    <td className="py-3 pr-3">
                      <div className="font-medium text-slate-900">{r.assetSymbol}</div>
                      <div className="text-xs text-slate-500">
                        {r.assetType} · {r.custodian}
                      </div>
                    </td>
                    <td className="num py-3 pr-3 text-xs text-slate-600">
                      {compact(r.reservesScaled, r.decimals)} / {compact(r.liabilitiesScaled, r.decimals)}
                    </td>
                    <td className="py-3 pr-3">
                      <div className={cx("num font-bold", h.healthy ? "text-emerald-700" : "text-rose-600")}>{pct(r.backingRatioBps)}</div>
                      <div className="mt-1 h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                        <div className={cx("h-full", h.healthy ? "bg-emerald-500" : "bg-rose-500")} style={{ width: `${Math.min(100, Number(r.backingRatioBps) / 100)}%` }} />
                      </div>
                    </td>
                    <td className="num py-3 pr-3 text-xs text-slate-500">
                      #{r.roundId.toString()} · {r.signerCount} sig
                    </td>
                    <td className="py-3 pr-3 text-xs text-slate-500">{ago(view.now - r.timestamp)}</td>
                    <td className="py-3">
                      {h.healthy ? (
                        <Badge tone="ok">{p.openBadge}</Badge>
                      ) : (
                        <Badge tone="danger" pulse>
                          {fmt(p.blockedBadge, { reason: h.reason })}
                        </Badge>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className={cx("mt-4 grid gap-3", view.branches.filter((b) => b.registered).length > 1 ? "sm:grid-cols-2" : "grid-cols-1")}>
        {view.branches
          .filter((b) => b.registered)
          .map((b) => {
            const hasTcr = b.totalDebt > 0n && b.tcrBps > 0n && b.tcrBps < ICR_INFINITE;
            return (
              <div key={b.preset.branchId} className="rounded-xl border border-[#DBEAFE] bg-[#F4F8FF] p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-900">{fmt(p.branchTcr, { sym: b.preset.symbol })}</span>
                  <span
                    className={cx(
                      "num text-base font-bold",
                      !hasTcr ? "text-emerald-700" : icrTone(b.tcrBps, b.preset.mcrBps, b.preset.ccrBps) === "ok" ? "text-emerald-700" : "text-amber-700"
                    )}
                  >
                    {hasTcr ? pct(b.tcrBps, 1) : t.common.readyNoDebt}
                  </span>
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  {t.common.minShort} {pct(b.preset.mcrBps, 0)} · {t.common.safeTargetShort} {pct(b.preset.ccrBps, 0)} ·{" "}
                  {t.common.emergencyFloorShort} {pct(b.preset.scrBps, 0)} ·{" "}
                  {b.priceUsd8 > 0n ? fmtUsd8(b.priceUsd8, b.priceUsd8 > 10_000_000_000n ? 0 : 4) : p.priceMissing}
                </div>
              </div>
            );
          })}
      </div>
    </Card>
  );
}

function InvariantTable() {
  const { view } = useApp();
  const { t } = useI18n();
  const p = t.por;
  return (
    <Card className="card-pad">
      <SectionTitle icon={<Activity size={18} />} title={p.invariantsTitle} sub={p.invariantsSub} />
      {view.invariants.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-[#F4F8FF]/60 p-5 text-center text-sm text-slate-500">
          {p.invariantsEmpty}
        </div>
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-3">
          {view.invariants.map((i) => (
            <div
              key={i.id}
              className={cx("flex items-start gap-3 rounded-xl border p-3", i.ok ? "border-slate-200 bg-slate-50/60" : "border-rose-200 bg-rose-50")}
            >
              {i.ok ? <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-600" /> : <XCircle size={18} className="mt-0.5 shrink-0 text-rose-600" />}
              <div className="min-w-0">
                <div className="num text-xs font-bold text-slate-900">{i.title}</div>
                <div className="num truncate text-xs text-slate-500" title={i.detail}>
                  {i.detail}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function RealmExplorerCard() {
  const { net } = useApp();
  const { t, fmt } = useI18n();
  const p = t.por;
  const baseWeb = net.gnowebUrl.replace(/\/+$/, "");
  const linkOf = (pkg: string) => `${baseWeb}/${pkg.replace(/^gno\.land\//, "")}`;
  const realms = [
    { name: p.explorerNames[0]!, path: net.realms.ausd },
    { name: p.explorerNames[1]!, path: net.realms.cdpEngine },
    { name: p.explorerNames[2]!, path: net.realms.stabilityPool },
    { name: p.explorerNames[3]!, path: net.realms.psm },
    { name: p.explorerNames[4]!, path: net.realms.oracleAdapter },
    { name: p.explorerNames[5]!, path: net.realms.porGuard },
    { name: p.explorerNames[6]!, path: net.oracleRealm },
    { name: p.explorerNames[7]!, path: net.porRealm },
  ];

  return (
    <Card className="card-pad">
      <SectionTitle
        icon={<Globe size={18} />}
        title={fmt(p.explorerTitle, { chainId: net.chainId })}
        sub={p.explorerSub}
      />
      <div className="grid gap-2 sm:grid-cols-2">
        {realms.map((r) => (
          <a
            key={r.name}
            href={linkOf(r.path)}
            target="_blank"
            rel="noreferrer"
            className="group flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 transition hover:border-[#93C5FD] hover:bg-[#EFF6FF]"
          >
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 group-hover:text-[#0B63F6]">{r.name}</div>
              <div className="num truncate text-[11px] text-slate-500">{r.path.replace("gno.land/", "")}</div>
            </div>
            <ExternalLink size={14} className="shrink-0 text-slate-400 group-hover:text-[#0B63F6]" />
          </a>
        ))}
      </div>
    </Card>
  );
}

function ProtectionMatrixCard() {
  const { view } = useApp();
  const { t } = useI18n();
  const p = t.por;
  const usdcPrice = view.prices["USDC/USD"] ?? 0n;
  return (
    <Card className="card-pad" glow="blue">
      <SectionTitle icon={<ShieldHalf size={18} />} title={p.matrixTitle} sub={p.matrixSub} />
      <div className="space-y-3">
        {p.rules.map((rule) => (
          <div key={rule.trigger} className="rounded-xl border border-[#DBEAFE] bg-[#F4F8FF]/70 p-3.5">
            <div className="num text-xs font-bold text-[#0B63F6]">{rule.trigger}</div>
            <div className="num mt-0.5 text-[11px] font-medium text-slate-500">{rule.guard}</div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-700">{rule.effect}</p>
          </div>
        ))}
      </div>
      <div className="mt-4 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-slate-700">{p.liveUsdcOracle}</span>
          <span className={cx("num font-bold", usdcPrice === 0n ? "text-slate-500" : usdcPrice >= 98_500_000n ? "text-emerald-700" : "text-rose-600")}>
            {usdcPrice > 0n ? fmtUsd8(usdcPrice, 4) : "—"}
          </span>
        </div>
      </div>
    </Card>
  );
}

function PerpCta() {
  const { net, view } = useApp();
  const { t, fmt } = useI18n();
  const p = t.por;
  return (
    <Card className="card-pad border-[#BFDBFE] bg-linear-to-br from-[#F4F8FF] to-white">
      <div className="label text-[#0B63F6]">{p.ecosystemEyebrow}</div>
      <h3 className="mt-1 text-lg font-semibold text-slate-900">{p.ecosystemTitle}</h3>
      <p className="mt-1 text-sm text-slate-600">{p.ecosystemBody}</p>
      {view.caller && (
        <div className="num mt-3 text-xs text-slate-500">
          {fmt(p.yourBalance, {
            bal: compact(view.wallet.ausd, 6),
            addr: shortAddr(view.caller),
          })}
        </div>
      )}
      <a href={net.astroPerpUrl} target="_blank" rel="noreferrer" className="btn-primary mt-4 w-full">
        {p.useAstroPerp} <ArrowUpRight size={16} />
      </a>
    </Card>
  );
}
