import { useState } from "react";
import { formatUnits } from "@ausd/sdk";
import { ArrowDownToLine, ArrowUpFromLine, Gift, PiggyBank, Repeat, ShieldCheck, Wallet } from "lucide-react";
import { useApp } from "../lib/store";
import { useI18n } from "../lib/i18n";
import type { BranchView } from "../lib/view";
import { compact, fmtAusd, fmtTok, pct, safeParse } from "../lib/format";
import { AmountInput, Card, Note, Row, SectionTitle, Segmented, Stat, TokenIcon, cx } from "../components/ui";

export function StabilityPoolPage() {
  const { view } = useApp();
  const [branchId, setBranchId] = useState(view.branches[0]?.preset.branchId ?? "ugnot");
  const b = view.branches.find((x) => x.preset.branchId === branchId) ?? view.branches[0]!;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2">
        {view.branches.map((br) => (
          <PoolCard key={br.preset.branchId} b={br} active={br.preset.branchId === branchId} onClick={() => setBranchId(br.preset.branchId)} />
        ))}
      </div>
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
            <div className="font-semibold text-slate-900">{fmt(e.poolTitle, { sym: b.preset.symbol })}</div>
            <div className="text-xs text-slate-500">{fmt(e.poolSub, { branchId: b.preset.branchId })}</div>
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
        onMax={wallet ? () => setAmt(formatUnits(balance, 6, 6, false)) : undefined}
      />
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
      <div className="mt-4">
        <Note>{e.splitNote}</Note>
      </div>
      {!wallet ? (
        <button
          className="btn-primary mt-5 w-full !py-3"
          onClick={() => connect().catch((err: Error) => toast({ kind: "error", title: "Adena", detail: err.message }))}
        >
          <Wallet size={16} /> {tab === "deposit" ? e.connectToDeposit : e.connectToWithdraw}
        </button>
      ) : (
        <button className="btn-primary mt-5 w-full !py-3" disabled={!view.deployed || a === 0n || a > balance} onClick={submit}>
          {tab === "deposit" ? <ArrowDownToLine size={16} /> : <ArrowUpFromLine size={16} />}
          {!view.deployed
            ? fmt(t.common.awaitingDeploy, { chainId: net.chainId })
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
      <div className="grid grid-cols-2 gap-4">
        <Stat label={e.compoundedDeposit} value={fmtAusd(p.compounded)} sub="aUSD" />
        <Stat label={e.collGain} value={fmtTok(p.collGain, b.preset.collateralDecimals, 5)} sub={b.preset.symbol} tone={p.collGain > 0n ? "blue" : undefined} />
        <Stat label={e.ausdYield} value={fmtAusd(p.yieldGain, 4)} sub={e.claimable} tone={p.yieldGain > 0n ? "blue" : undefined} />
        <Stat label={e.usedInLiq} value={fmtAusd(loss)} sub={e.usedInLiqSub} />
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
      <div className="mt-4 rounded-xl border border-[#DBEAFE] bg-[#F4F8FF] p-3">
        <div className="label mb-1">{e.accumulatorLabel}</div>
        <div className="num break-all text-xs text-slate-600">
          P = {b.sp.p} · epoch {b.sp.epoch.toString()} · scale {b.sp.scale.toString()} · ScaleFactor 1e9
        </div>
      </div>
    </Card>
  );
}

function PoolMechanicsCard({ b }: { b: BranchView }) {
  const { t, fmt } = useI18n();
  const e = t.earn;
  return (
    <Card className="card-pad">
      <SectionTitle
        icon={<ShieldCheck size={18} />}
        title={e.mechanicsTitle}
        sub={fmt(e.mechanicsSub, { branchId: b.preset.branchId })}
      />
      <div className="divide-y divide-slate-100 text-sm">
        <Row k={e.branchIsolation} v={fmt(e.onlySuffix, { branchId: b.preset.branchId })} />
        <Row k={e.spLiqBonus} v={`+${pct(b.preset.liqSpBonusBps, 1)}`} tone="ok" />
        <Row k={e.keeperTipGas} v={`${pct(b.preset.liqKeeperTipBps, 1)} + 10 aUSD`} />
        <Row k={e.precisionGuard} v="1e9 <= P <= 1e18 (192-bit)" />
        <Row k={e.emptyDustSweep} v="sweepEmptyPool -> Reserve" />
      </div>
    </Card>
  );
}
