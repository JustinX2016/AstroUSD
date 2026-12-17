import { useEffect, useMemo, useState } from "react";
import { formatUnits } from "@ausd/sdk";
import { ArrowDownToLine, ArrowUpFromLine, BookOpen, ChevronDown, Coins, Gift, PiggyBank, Repeat, ShieldCheck, Sparkles, TrendingUp, Wallet } from "lucide-react";
import { useApp } from "../lib/store";
import { useI18n } from "../lib/i18n";
import type { BranchView } from "../lib/view";
import { compact, fmtAusd, fmtTok, pct, safeParse } from "../lib/format";
import { AmountInput, Badge, Card, MetricCard, Note, PageIntro, Row, SectionTitle, Segmented, Stat, TokenIcon, cx } from "../components/ui";
import { UserGuide } from "../components/UserGuide";

export function StabilityPoolPage() {
  const { view, net } = useApp();
  const { t, fmt } = useI18n();
  const e = t.earn;
  const [guideOpen, setGuideOpen] = useState(false);

  const activePools = useMemo(() => {
    const reg = view.branches.filter((br) => br.registered);
    return reg.length > 0 ? reg : view.branches;
  }, [view.branches]);
  const upcomingPools = useMemo(() => view.branches.filter((br) => !br.registered), [view.branches]);

  const [branchId, setBranchId] = useState(activePools[0]?.preset.branchId ?? "ugnot");
  useEffect(() => {
    if (activePools.length > 0 && !activePools.some((x) => x.preset.branchId === branchId)) {
      setBranchId(activePools[0]!.preset.branchId);
    }
  }, [activePools, branchId]);

  const b = activePools.find((x) => x.preset.branchId === branchId) ?? activePools[0]!;
  const ausdSym = net.realms.ausd.includes("astrousd_beta") ? "aUSDb" : "aUSD";
  const totalApr = b.sp.interestAprBps + b.sp.liquidationAprBps;
  const hasYield = b.position.yieldGain > 0n || b.position.collGain > 0n;

  return (
    <div className="space-y-6">
      <PageIntro
        badge={e.introBadge}
        title={e.introTitle}
        subtitle={e.introSub}
        right={
          <button
            type="button"
            onClick={() => setGuideOpen((o) => !o)}
            className="btn-ghost !px-3.5 !py-2 text-xs"
          >
            <BookOpen size={14} className="text-[#0B63F6]" />
            {guideOpen ? t.guide.toggleClose : t.guide.toggleOpen}
            <ChevronDown size={13} className={cx("transition-transform", guideOpen && "rotate-180")} />
          </button>
        }
      />

      {guideOpen && <UserGuide variant="compact" initialStep={2} />}

      {/* Prominent 4-Card Stability Pool Telemetry */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          highlight
          tone="blue"
          icon={<TrendingUp size={15} />}
          label={e.totalApr}
          value={totalApr > 0n ? pct(totalApr) : "0.00%"}
          sub={`${e.borrowInterestShare} ${pct(b.sp.interestAprBps)} · +${pct(b.preset.liqSpBonusBps, 1)}`}
        />
        <MetricCard
          icon={<PiggyBank size={15} />}
          label={e.deposits}
          value={`${compact(b.sp.totalDeposits, 6)} ${ausdSym}`}
          sub={
            b.totalDebt > 0n
              ? fmt(e.coversDebt, { pct: pct((b.sp.totalDeposits * 10000n) / b.totalDebt, 0) })
              : t.common.readyNoDebt
          }
        />
        <MetricCard
          icon={<Coins size={15} />}
          label={e.compoundedDeposit}
          value={`${fmtAusd(b.position.compounded)} ${ausdSym}`}
          sub={fmt(e.poolTitle, { sym: b.preset.symbol })}
        />
        <MetricCard
          tone={hasYield ? "ok" : "neutral"}
          icon={<Sparkles size={15} />}
          label={e.ausdYield}
          value={`${fmtAusd(b.position.yieldGain, 4)} ${ausdSym}`}
          sub={`+${fmtTok(b.position.collGain, b.preset.collateralDecimals, 4)} ${b.preset.symbol}`}
        />
      </div>

      {activePools.length > 1 && (
        <div className="grid gap-4 md:grid-cols-2">
          {activePools.map((br) => (
            <PoolCard key={br.preset.branchId} b={br} active={br.preset.branchId === b.preset.branchId} onClick={() => setBranchId(br.preset.branchId)} />
          ))}
        </div>
      )}

      {upcomingPools.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#DBEAFE] bg-[#F4F8FF]/70 px-3.5 py-2 text-xs text-slate-600">
          <Badge tone="info">{t.common.upcomingPhase2}</Badge>
          <span>{upcomingPools.map((u) => fmt(e.poolTitle, { sym: u.preset.symbol })).join(" · ")}</span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <DepositPanel key={b.preset.branchId} b={b} />
        </div>
        <div className="space-y-6 lg:col-span-5">
          <PositionPanel b={b} />
          <PoolMechanicsCard b={b} />
        </div>
      </div>
    </div>
  );
}

function PoolCard({ b, active, onClick }: { b: BranchView; active: boolean; onClick: () => void }) {
  const { t, fmt } = useI18n();
  const e = t.earn;
  const total = b.sp.interestAprBps + b.sp.liquidationAprBps;
  const iShare = total === 0n ? 100 : Number((b.sp.interestAprBps * 1000n) / total) / 10;
  return (
    <button
      onClick={onClick}
      className={cx(
        "card card-pad text-left transition",
        active ? "border-[#0B63F6] ring-2 ring-[#0B63F6]/15" : "hover:border-[#BFDBFE] hover:bg-[#F4F8FF]/50"
      )}
    >
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <TokenIcon symbol={b.preset.symbol} size={34} />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="font-semibold text-slate-900">{fmt(e.poolTitle, { sym: b.preset.symbol })}</div>
              {!b.registered && <Badge tone="info">{t.common.comingSoonPhase2}</Badge>}
            </div>
            <div className="text-xs text-slate-500">{fmt(e.poolSub, { sym: b.preset.symbol, branchId: b.preset.branchId })}</div>
          </div>
        </div>
        <div className="text-right">
          <div className="label">{e.totalApr}</div>
          <div className="num bg-linear-to-r from-[#0B63F6] to-[#0284C7] bg-clip-text text-2xl font-bold text-transparent">
            {total > 0n ? pct(total) : "0.00%"}
          </div>
        </div>
      </div>
      <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100">
        <div className="flex h-full">
          <div className="h-full bg-[#0B63F6]" style={{ width: `${iShare}%` }} />
          <div className="h-full bg-[#38BDF8]" style={{ width: `${100 - iShare}%` }} />
        </div>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-3">
        <Stat
          label={
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#0B63F6]" />
              {e.borrowInterestShare}
            </span>
          }
          value={pct(b.sp.interestAprBps)}
        />
        <Stat
          label={
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#38BDF8]" />
              {e.liqBonus}
            </span>
          }
          value={pct(b.sp.liquidationAprBps)}
          sub={fmt(e.discountSuffix, { pct: pct(b.preset.liqSpBonusBps, 1) })}
        />
        <Stat
          label={e.deposits}
          value={compact(b.sp.totalDeposits, 6)}
          sub={fmt(e.coversDebt, { pct: b.totalDebt === 0n ? "—" : pct((b.sp.totalDeposits * 10000n) / b.totalDebt, 0) })}
        />
      </div>
    </button>
  );
}

function DepositPanel({ b }: { b: BranchView }) {
  const { view, request, client, wallet, connect, toast, net } = useApp();
  const { t, fmt } = useI18n();
  const e = t.earn;
  const [tab, setTab] = useState<"deposit" | "withdraw">("deposit");
  const [amt, setAmt] = useState("");
  const a = safeParse(amt, 6);
  const balance = tab === "deposit" ? view.wallet.ausd : b.position.compounded;
  const total = b.sp.interestAprBps + b.sp.liquidationAprBps;
  const yearly = (a * total) / 10_000n;
  const monthly = yearly / 12n;

  const submit = () =>
    tab === "deposit"
      ? request({
          title: fmt(e.depositTxTitle, { sym: b.preset.symbol }),
          summary: [
            { label: e.amountLabel, value: `${fmtAusd(a)} aUSD` },
            { label: e.estAprLabel, value: pct(total) },
            { label: e.estYearlyLabel, value: `${fmtAusd(yearly)} aUSD` },
          ],
          build: (caller) => client.buildDepositSP({ caller, branchId: b.preset.branchId, amountAusd: a }),
          onSuccess: () => setAmt(""),
        })
      : request({
          title: fmt(e.withdrawTxTitle, { sym: b.preset.symbol }),
          summary: [
            { label: e.withdrawTab, value: `${fmtAusd(a)} aUSD` },
            { label: e.collGainSummary, value: `${fmtTok(b.position.collGain, b.preset.collateralDecimals, 6)} ${b.preset.symbol}` },
            { label: e.yieldSummary, value: `${fmtAusd(b.position.yieldGain, 4)} aUSD` },
          ],
          build: (caller) => client.buildWithdrawSP({ caller, branchId: b.preset.branchId, amountAusd: a }),
          onSuccess: () => setAmt(""),
        });

  return (
    <Card className="card-pad">
      <SectionTitle
        icon={<PiggyBank size={18} />}
        title={e.earnTitle}
        sub={e.earnSub}
        right={
          <Segmented
            value={tab}
            onChange={(tb) => {
              setTab(tb);
              setAmt("");
            }}
            options={[
              { id: "deposit", label: e.depositTab },
              { id: "withdraw", label: e.withdrawTab },
            ]}
          />
        }
      />
      <AmountInput
        label={tab === "deposit" ? e.depositLabel : e.withdrawLabel}
        value={amt}
        onChange={setAmt}
        symbol="aUSD"
        icon={<TokenIcon symbol="aUSD" size={16} />}
        balance={wallet ? fmtAusd(balance) : t.common.connectAdena}
        onQuickPct={wallet && balance > 0n ? (p) => setAmt(formatUnits((balance * BigInt(p)) / 100n, 6, 6, false)) : undefined}
        onMax={wallet ? () => setAmt(formatUnits(balance, 6, 6, false)) : undefined}
      />
      {a > 0n && (
        <div className="mt-3 rounded-xl border border-[#DBEAFE] bg-[#F4F8FF]/70 px-3.5 py-2.5">
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-[#1D4ED8]">{e.estReturnsTitle}</div>
          <div className="grid grid-cols-2 gap-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-500">{e.estMonthly}</span>
              <span className="num font-semibold text-slate-900">{fmtAusd(monthly)} aUSD</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">{e.estYearly}</span>
              <span className="num font-semibold text-emerald-700">{fmtAusd(yearly)} aUSD</span>
            </div>
          </div>
        </div>
      )}
      <div className="mt-4 grid gap-x-8 sm:grid-cols-2">
        <div>
          <Row k={e.borrowAprRow} v={pct(b.sp.interestAprBps)} tone="blue" />
          <Row k={e.liqBonusAprRow} v={pct(b.sp.liquidationAprBps)} />
          <Row k={e.totalAprRow} v={pct(total)} tone="ok" />
        </div>
        <div>
          <Row k={e.branchDebtRow} v={`${compact(b.totalDebt, 6)} aUSD`} />
          <Row k={e.avgRateRow} v={b.avgRateBps > 0 ? pct(b.avgRateBps) : "—"} />
          <Row k={e.minDepositRow} v="10 aUSD" />
        </div>
      </div>
      <div className="mt-4 space-y-2.5">
        {!b.registered && view.deployed && <Note tone="info">{t.common.branchNotActiveNote}</Note>}
        <Note>{e.splitNote}</Note>
      </div>
      {!b.registered ? (
        <button className="btn-primary mt-5 w-full !py-3" disabled>
          {t.common.comingSoonPhase2}
        </button>
      ) : !wallet ? (
        <button
          className="btn-primary mt-5 w-full !py-3"
          onClick={() => connect().catch((err: Error) => toast({ kind: "error", title: "Adena", detail: err.message }))}
        >
          <Wallet size={16} /> {tab === "deposit" ? e.connectToDeposit : e.connectToWithdraw}
        </button>
      ) : (
        <button
          className="btn-primary mt-5 w-full !py-3"
          disabled={!view.deployed || !b.registered || a === 0n || a > balance}
          onClick={submit}
        >
          {tab === "deposit" ? <ArrowDownToLine size={16} /> : <ArrowUpFromLine size={16} />}
          {!view.deployed
            ? fmt(t.common.awaitingDeploy, { chainId: net.chainId })
            : !b.registered
              ? t.common.comingSoonPhase2
              : a > balance
                ? t.common.insufficientBalance
                : tab === "deposit"
                  ? e.depositBtn
                  : e.withdrawBtn}
        </button>
      )}
    </Card>
  );
}

function PositionPanel({ b }: { b: BranchView }) {
  const { request, client, wallet } = useApp();
  const { t, fmt } = useI18n();
  const e = t.earn;
  const p = b.position;
  const loss = p.initial > p.compounded ? p.initial - p.compounded : 0n;
  const hasGains = p.collGain > 0n || p.yieldGain > 0n;
  return (
    <Card className="card-pad" glow={hasGains ? "blue" : undefined}>
      <SectionTitle
        icon={<Gift size={18} />}
        title={e.yourPosition}
        sub={
          wallet
            ? fmt(e.posSubConnected, { sym: b.preset.symbol, epoch: b.sp.epoch.toString(), scale: b.sp.scale.toString() })
            : e.posSubDisconnected
        }
      />
      <div className={cx("grid gap-4", loss > 0n ? "grid-cols-2" : "grid-cols-3")}>
        <Stat label={e.compoundedDeposit} value={fmtAusd(p.compounded)} sub="aUSD" />
        <Stat label={e.collGain} value={fmtTok(p.collGain, b.preset.collateralDecimals, 5)} sub={b.preset.symbol} tone={p.collGain > 0n ? "blue" : undefined} />
        <Stat label={e.ausdYield} value={fmtAusd(p.yieldGain, 4)} sub={e.claimable} tone={p.yieldGain > 0n ? "blue" : undefined} />
        {loss > 0n && <Stat label={e.usedInLiq} value={fmtAusd(loss)} sub={e.usedInLiqSub} />}
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3">
        <button
          className="btn-ghost"
          disabled={!wallet || !hasGains}
          onClick={() =>
            request({
              title: fmt(e.claimTxTitle, { sym: b.preset.symbol }),
              summary: [
                { label: t.vaults.summaryCollateral, value: `${fmtTok(p.collGain, b.preset.collateralDecimals, 6)} ${b.preset.symbol}` },
                { label: e.ausdYield, value: `${fmtAusd(p.yieldGain, 4)} aUSD` },
              ],
              build: (caller) => client.buildClaimSPGains({ caller, branchId: b.preset.branchId }),
            })
          }
        >
          <Gift size={15} /> {e.claimBtn}
        </button>
        <button
          className="btn-ghost"
          disabled={!wallet || p.yieldGain === 0n}
          onClick={() =>
            request({
              title: e.compoundTxTitle,
              summary: [{ label: e.foldedIntoPrincipal, value: `${fmtAusd(p.yieldGain, 4)} aUSD` }],
              build: (caller) => client.buildCompoundSPYield({ caller, branchId: b.preset.branchId }),
            })
          }
        >
          <Repeat size={15} /> {e.compoundBtn}
        </button>
      </div>
      <details className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-600">
        <summary className="cursor-pointer select-none font-medium text-slate-500 hover:text-slate-800">
          {e.technicalStateToggle}
        </summary>
        <div className="num mt-2 break-all text-[11px] text-slate-600">
          {e.accumulatorLabel}: P = {b.sp.p} · epoch {b.sp.epoch.toString()} · scale {b.sp.scale.toString()} · ScaleFactor 1e9
        </div>
      </details>
    </Card>
  );
}

function PoolMechanicsCard({ b }: { b: BranchView }) {
  const { t, fmt } = useI18n();
  const e = t.earn;
  return (
    <details className="card p-4 sm:p-5">
      <summary className="flex cursor-pointer select-none items-center justify-between gap-2 text-sm font-semibold text-slate-900">
        <span className="inline-flex items-center gap-2">
          <ShieldCheck size={16} className="text-[#0B63F6]" />
          {e.mechanicsTitle}
        </span>
        <span className="text-xs font-normal text-slate-500">+{pct(b.preset.liqSpBonusBps, 1)} · 75/15/10</span>
      </summary>
      <div className="mt-3 divide-y divide-slate-100 text-sm">
        <Row k={e.branchIsolation} v={fmt(e.onlySuffix, { sym: b.preset.symbol, branchId: b.preset.branchId })} />
        <Row k={e.spLiqBonus} v={`+${pct(b.preset.liqSpBonusBps, 1)}`} tone="ok" />
        <Row k={e.cooldownRuleLabel} v={e.cooldownRuleVal} />
        <Row k={e.revenueSplitLabel} v={e.revenueSplitVal} />
        <Row k={e.zeroInflationLabel} v={e.zeroInflationVal} />
      </div>
    </details>
  );
}
