import { useEffect, useMemo, useState } from "react";
import {
  evaluatePoRHealth,
  evaluatePsmGates,
  formatUnits,
  psmMintRoomAusd,
  quotePsmSwapIn,
  quotePsmSwapOut,
  quoteRedemption,
} from "@ausd/sdk";
import { Activity, ArrowDownUp, ArrowRightLeft, BookOpen, ChevronDown, Coins, Crown, Droplets, Scale, ShieldCheck, Wallet } from "lucide-react";
import { useApp } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { compact, fmtAusd, fmtTok, fmtUsd8, pct, safeParse } from "../lib/format";
import { AmountInput, Badge, Card, GateLight, InfoTip, MetricCard, Note, PageIntro, Row, SectionTitle, Segmented, TokenIcon, cx } from "../components/ui";
import { UserGuide } from "../components/UserGuide";

export function RedeemPsmPage() {
  const { view, net } = useApp();
  const { t } = useI18n();
  const r = t.redeem;
  const [guideOpen, setGuideOpen] = useState(false);

  const activeBranches = useMemo(() => {
    const reg = view.branches.filter((b) => b.registered);
    return reg.length > 0 ? reg : view.branches;
  }, [view.branches]);
  const primaryBranch = activeBranches[0]!;
  const psmActive = Boolean(view.psm.asset.tokenRealm);
  const showComparison = activeBranches.length + (psmActive ? 1 : 0) > 1;

  const ausdSym = net.realms.ausd.includes("astrousd_beta") ? "aUSDb" : "aUSD";
  const gnotPrice = primaryBranch.priceUsd8;
  const usdcPrice = view.prices[view.psm.asset.oracleFeedId] ?? 0n;
  const activeDebt = activeBranches.reduce((s, b) => s + b.totalDebt, 0n);
  const baseQ = quoteRedemption({
    ausdAmount: 100_000_000n,
    baseRateBps: primaryBranch.baseRateBps,
    secSinceLastRedeem: primaryBranch.secSinceRedeem,
    branchDebtAusd: primaryBranch.totalDebt,
    priceUsd8: primaryBranch.priceUsd8,
    collDecimals: primaryBranch.preset.collateralDecimals,
  });

  return (
    <div className="space-y-6">
      <PageIntro
        badge={r.introBadge}
        title={r.introTitle}
        subtitle={r.introSub}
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

      {guideOpen && <UserGuide variant="compact" initialStep={3} />}

      {/* Prominent 4-Card Peg & Redemption Telemetry */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          highlight
          tone="blue"
          icon={<ArrowRightLeft size={15} />}
          label={r.redemptionFee}
          value={pct(baseQ.feeBps)}
          sub={primaryBranch.preset.symbol}
        />
        <MetricCard
          icon={<Activity size={15} />}
          label={`${primaryBranch.preset.symbol} Oracle`}
          value={gnotPrice > 0n ? fmtUsd8(gnotPrice, gnotPrice > 10_000_000_000n ? 0 : 4) : "—"}
          sub={primaryBranch.preset.oracleFeedId}
        />
        <MetricCard
          icon={<Coins size={15} />}
          label={r.redeemLabel}
          value={`${compact(activeDebt, 6)} ${ausdSym}`}
          sub={activeDebt > 0n ? r.redeemSub : r.noActiveDebt}
        />
        <MetricCard
          tone={usdcPrice >= 98_500_000n ? "ok" : usdcPrice > 0n ? "danger" : "neutral"}
          icon={<Scale size={15} />}
          label="USDC / USD"
          value={usdcPrice > 0n ? fmtUsd8(usdcPrice, 4) : "—"}
          sub={psmActive ? r.psmRoute : t.common.comingSoonPhase2}
        />
      </div>

      {showComparison && <Comparison activeBranches={activeBranches} psmActive={psmActive} />}

      <div className="grid gap-6 lg:grid-cols-2">
        <RedeemPanel activeBranches={activeBranches} />
        <PsmPanel psmActive={psmActive} />
      </div>
    </div>
  );
}

function useGates(requested: bigint) {
  const { view } = useApp();
  const asset = view.psm.asset;
  const por = evaluatePoRHealth(view.por.find((r) => r.reserveId === asset.porReserveId), view.now, asset.porReserveId);
  const psmSupplyRef = view.psm.effectiveSupply > 0n ? view.psm.effectiveSupply : view.supply;
  return evaluatePsmGates({
    paused: view.psm.paused,
    pausedIn: view.psm.pausedIn,
    porHealthy: por.healthy,
    porReason: por.reason,
    backingRatioBps: por.backingRatioBps,
    feedPriceUsd8: view.prices[asset.oracleFeedId] ?? 0n,
    minFeedUsd8: asset.minFeedUsd8,
    mintedAusd: view.psm.minted,
    requestedAusd: requested,
    totalSupplyAusd: psmSupplyRef,
    hardCapAusd: asset.hardCapAusd,
    maxSupplyBps: asset.maxSupplyBps,
  });
}

function Comparison({ activeBranches, psmActive }: { activeBranches: ReturnType<typeof useApp>["view"]["branches"]; psmActive: boolean }) {
  const { view } = useApp();
  const { t, fmt } = useI18n();
  const r = t.redeem;
  const [amtStr, setAmtStr] = useState("1000");
  const amt = safeParse(amtStr, 6);
  const usdc = view.prices["USDC/USD"] ?? 100_000_000n;
  const rows = useMemo(() => {
    const out: { id: string; route: string; venue: string; feeBps: bigint; receive: string; usd8: bigint; available: boolean; note: string }[] = [];
    for (const b of activeBranches) {
      const q = quoteRedemption({
        ausdAmount: amt,
        baseRateBps: b.baseRateBps,
        secSinceLastRedeem: b.secSinceRedeem,
        branchDebtAusd: b.totalDebt,
        priceUsd8: b.priceUsd8,
        collDecimals: b.preset.collateralDecimals,
      });
      out.push({
        id: `redeem-${b.preset.branchId}`,
        route: fmt(r.redeemRoute, { sym: b.preset.symbol }),
        venue: r.venueRedeem,
        feeBps: q.feeBps,
        receive: b.priceUsd8 > 0n ? `${fmtTok(q.collateralOut, b.preset.collateralDecimals, 4)} ${b.preset.symbol}` : "—",
        usd8: q.netAusd * 100n,
        available: amt > 0n && b.totalDebt > 0n && b.priceUsd8 > 0n,
        note: b.totalDebt === 0n ? r.noActiveBranchDebt : r.redeemNote,
      });
    }
    if (psmActive) {
      const so = quotePsmSwapOut(amt, view.psm.asset.tokenDecimals, view.psm.asset.feeOutBps);
      out.push({
        id: "psm",
        route: r.psmRoute,
        venue: r.venuePsm,
        feeBps: BigInt(view.psm.asset.feeOutBps),
        receive: `${fmtTok(so.netOut, 6, 2)} ibcUSDC`,
        usd8: (so.netOut * usdc) / 1_000_000n,
        available: !view.psm.paused && so.netOut > 0n && so.netOut <= view.psm.custody,
        note: so.netOut > view.psm.custody ? r.exceedsCustody : r.psmAlwaysOpen,
      });
    }
    return out;
  }, [activeBranches, psmActive, view.psm, amt, usdc, r, fmt]);

  const best = rows.filter((row) => row.available).reduce<string | null>((m, row) => (m === null || row.usd8 > rows.find((x) => x.id === m)!.usd8 ? row.id : m), null);

  return (
    <Card className="card-pad">
      <SectionTitle
        icon={<Scale size={18} />}
        title={r.comparisonTitle}
        sub={r.comparisonSub}
        right={
          <div className="w-56">
            <AmountInput value={amtStr} onChange={setAmtStr} symbol="aUSD" icon={<TokenIcon symbol="aUSD" size={16} />} />
          </div>
        }
      />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="text-left">
              {[r.colRoute, r.colEntrypoint, r.colFee, r.colReceive, r.colUsdValue, ""].map((h, i) => (
                <th key={i} className="label pb-2 pr-4 font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className={cx("border-t border-slate-100", best === row.id && "bg-[#EFF6FF]/70")}>
                <td className="py-3 pr-4 font-semibold text-slate-900">{row.route}</td>
                <td className="num py-3 pr-4 text-xs text-slate-500">{row.venue}</td>
                <td className="num py-3 pr-4 text-slate-700">{pct(row.feeBps)}</td>
                <td className="num py-3 pr-4 font-medium text-slate-900">{row.receive}</td>
                <td className="num py-3 pr-4 font-medium text-slate-900">{fmtUsd8(row.usd8, 2)}</td>
                <td className="py-3 text-right">
                  {best === row.id ? (
                    <Badge tone="info">
                      <Crown size={11} /> {r.bestBadge}
                    </Badge>
                  ) : (
                    <span className="text-xs text-slate-500">{row.note}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function RedeemPanel({ activeBranches }: { activeBranches: ReturnType<typeof useApp>["view"]["branches"] }) {
  const { view, request, client, wallet, connect, toast, net } = useApp();
  const { t, fmt } = useI18n();
  const r = t.redeem;
  const [branchId, setBranchId] = useState(activeBranches[0]?.preset.branchId ?? "ugnot");

  useEffect(() => {
    if (activeBranches.length > 0 && !activeBranches.some((x) => x.preset.branchId === branchId)) {
      setBranchId(activeBranches[0]!.preset.branchId);
    }
  }, [activeBranches, branchId]);

  const b = activeBranches.find((x) => x.preset.branchId === branchId) ?? activeBranches[0]!;
  const [amtStr, setAmtStr] = useState("500");
  const [maxFee, setMaxFee] = useState(150);
  const amt = safeParse(amtStr, 6);
  const q = quoteRedemption({
    ausdAmount: amt,
    baseRateBps: b.baseRateBps,
    secSinceLastRedeem: b.secSinceRedeem,
    branchDebtAusd: b.totalDebt,
    priceUsd8: b.priceUsd8,
    collDecimals: b.preset.collateralDecimals,
  });
  const lowest = b.bands.slice(0, 3);

  return (
    <Card className="card-pad">
      <SectionTitle
        icon={<ArrowRightLeft size={18} />}
        title={r.redeemTitle}
        sub={r.redeemSub}
        right={
          activeBranches.length > 1 ? (
            <Segmented value={branchId} onChange={setBranchId} options={activeBranches.map((x) => ({ id: x.preset.branchId, label: x.preset.symbol }))} />
          ) : (
            <Badge tone="info">{b.preset.symbol}</Badge>
          )
        }
      />
      <AmountInput
        label={r.redeemLabel}
        value={amtStr}
        onChange={setAmtStr}
        symbol="aUSD"
        icon={<TokenIcon symbol="aUSD" size={16} />}
        balance={wallet ? fmtAusd(view.wallet.ausd) : t.common.connectAdena}
        onQuickPct={wallet && view.wallet.ausd > 0n ? (p) => setAmtStr(formatUnits((view.wallet.ausd * BigInt(p)) / 100n, 6, 6, false)) : undefined}
        onMax={wallet ? () => setAmtStr(formatUnits(view.wallet.ausd, 6, 6, false)) : undefined}
      />
      <div className="mt-4">
        <Row k={r.decayedBaseRate} tip={r.tipBaseRate} v={pct(b.baseRateBps)} />
        <Row k={r.redemptionFee} v={pct(q.feeBps)} tone={q.feeBps > BigInt(maxFee) ? "danger" : undefined} />
        <Row k={r.feeLabel} v={`${fmtAusd(q.feeAusd, 4)} aUSD`} />
        <Row
          k={fmt(r.youReceivePrice, { price: b.priceUsd8 > 0n ? fmtUsd8(b.priceUsd8, b.priceUsd8 > 10_000_000_000n ? 0 : 4) : "—" })}
          v={b.priceUsd8 > 0n ? `${fmtTok(q.collateralOut, b.preset.collateralDecimals, 6)} ${b.preset.symbol}` : "—"}
          tone="blue"
        />
        <div className="flex items-center justify-between py-1.5 text-sm">
          <span className="inline-flex items-center gap-1.5 text-slate-500">
            {r.maxFeeGuard}
            <InfoTip text={r.tipMaxFee} />
          </span>
          <span className="flex items-center gap-1">
            <input
              type="number"
              step={0.1}
              value={maxFee / 100}
              onChange={(e) => setMaxFee(Math.round(Number(e.target.value) * 100))}
              className="num w-16 rounded-md border border-slate-200 bg-[#F8FAFC] px-2 py-0.5 text-right font-semibold text-slate-900"
            />
            <span className="text-slate-500">%</span>
          </span>
        </div>
      </div>
      <div className="mt-3 rounded-xl border border-[#DBEAFE] bg-[#F4F8FF] p-3">
        <div className="label mb-2 inline-flex items-center gap-1.5">
          {r.queueHead}
          <InfoTip text={r.tipQueueHead} />
        </div>
        {lowest.length === 0 ? (
          <div className="text-xs text-slate-500">{fmt(r.noQueueVaults, { sym: b.preset.symbol, branchId: b.preset.branchId })}</div>
        ) : (
          <div className="space-y-1">
            {lowest.map((x) => (
              <div key={x.rateBps} className="num flex justify-between text-xs">
                <span className="font-medium text-slate-700">
                  {fmt(r.bandVaults, { rate: pct(x.rateBps), count: x.vaultCount })}
                </span>
                <span className="text-slate-500">{compact(x.debtAusd, 6)} aUSD</span>
              </div>
            ))}
          </div>
        )}
      </div>
      {!wallet ? (
        <button
          className="btn-primary mt-5 w-full !py-3"
          onClick={() => connect().catch((e: Error) => toast({ kind: "error", title: "Adena", detail: e.message }))}
        >
          <Wallet size={16} /> {r.connectToRedeem}
        </button>
      ) : (
        <button
          className="btn-primary mt-5 w-full !py-3"
          disabled={!view.deployed || !b.registered || amt === 0n || amt > view.wallet.ausd || q.feeBps > BigInt(maxFee) || b.totalDebt === 0n}
          onClick={() =>
            request({
              title: fmt(r.redeemTxTitle, { sym: b.preset.symbol }),
              feedId: b.preset.oracleFeedId,
              summary: [
                { label: r.burnLabel, value: `${fmtAusd(amt)} aUSD` },
                { label: r.colFee, value: pct(q.feeBps) },
                { label: t.vaults.receive, value: `${fmtTok(q.collateralOut, b.preset.collateralDecimals, 6)} ${b.preset.symbol}` },
              ],
              build: (caller, packed) => client.buildRedeem({ caller, branchId: b.preset.branchId, ausdAmount: amt, maxFeeBps: maxFee, maxIterations: 50, packedObs: packed }),
            })
          }
        >
          {!view.deployed
            ? fmt(t.common.awaitingDeploy, { chainId: net.chainId })
            : !b.registered
              ? t.common.comingSoonPhase2
              : amt > view.wallet.ausd
                ? r.insufficientAusd
                : q.feeBps > BigInt(maxFee)
                  ? r.feeAboveMax
                  : b.totalDebt === 0n
                    ? r.noActiveDebt
                    : r.redeemBtn}
        </button>
      )}
    </Card>
  );
}

function PsmPanel({ psmActive }: { psmActive: boolean }) {
  const { view, request, client, net, wallet, connect, toast } = useApp();
  const { t, fmt } = useI18n();
  const r = t.redeem;
  const asset = view.psm.asset;
  const [dir, setDir] = useState<"in" | "out">("in");
  const [amtStr, setAmtStr] = useState("1000");
  const amt = safeParse(amtStr, dir === "in" ? asset.tokenDecimals : 6);
  const feedPriceUsd8 = view.prices[asset.oracleFeedId] ?? 100_000_000n;
  const inQ = quotePsmSwapIn(amt, asset.tokenDecimals, asset.feeInBps, feedPriceUsd8);
  const effInFee = inQ.effectiveFeeBps ?? BigInt(asset.feeInBps);
  const outQ = quotePsmSwapOut(amt, asset.tokenDecimals, asset.feeOutBps);
  const gates = useGates(dir === "in" ? inQ.grossOut : 0n);
  const psmSupplyRef = view.psm.effectiveSupply > 0n ? view.psm.effectiveSupply : view.supply;
  const dynCap = (psmSupplyRef * BigInt(asset.maxSupplyBps)) / 10_000n;
  const cap = dynCap < asset.hardCapAusd ? dynCap : asset.hardCapAusd;
  const room = psmMintRoomAusd(view.psm.minted, psmSupplyRef, asset.hardCapAusd, asset.maxSupplyBps);
  const usedPct = cap === 0n ? 0 : Math.min(100, Number((view.psm.minted * 10000n) / cap) / 100);
  const share = view.supply === 0n ? 0n : (view.psm.minted * 10000n) / view.supply;
  const bal = dir === "in" ? view.wallet.ibcusdc : view.wallet.ausd;

  const claimUsdcFaucet = () => {
    if (!net.realms.mockIbcUsdc) return;
    request({
      title: r.usdcFaucetTitle,
      summary: [
        { label: t.nav.realmLabel, value: "mock_bridged/mock_ibcusdc" },
        { label: t.earn.amountLabel, value: r.usdcFaucetAmount },
      ],
      build: (caller) => client.buildFaucet({ caller, tokenRealm: net.realms.mockIbcUsdc! }),
    });
  };

  // Compact Phase 2 status card on Mainnet before canonical bridged USDC goes live
  if (!psmActive) {
    return (
      <Card className="card-pad flex flex-col justify-between bg-linear-to-br from-[#F4F8FF]/70 via-white to-white">
        <div>
          <SectionTitle
            icon={<ShieldCheck size={18} />}
            title={r.psmTitle}
            sub={r.psmSub}
            right={<Badge tone="info">{t.common.comingSoonPhase2}</Badge>}
          />
          <Note tone="info">{t.common.branchNotActiveNote}</Note>
          <div className="mt-5 divide-y divide-slate-100 rounded-2xl border border-slate-200/80 bg-white px-4 py-1 text-sm">
            <Row k={r.gatePrice} v={fmtUsd8(feedPriceUsd8, 4)} tone={feedPriceUsd8 >= asset.minFeedUsd8 ? "ok" : "warn"} />
            <Row k={r.colFee} v={`${pct(asset.feeInBps)} In · ${pct(asset.feeOutBps)} Out`} />
            <Row k={r.gateHardCap} v={`min(${compact(asset.hardCapAusd, 6)}, ${pct(asset.maxSupplyBps, 0)} supply)`} />
          </div>
        </div>
        <button className="btn-primary mt-6 w-full !py-3" disabled>
          {t.common.comingSoonPhase2}
        </button>
      </Card>
    );
  }

  return (
    <Card className="card-pad" glow={gates.swapInAllowed ? undefined : "rose"}>
      <SectionTitle
        icon={<ShieldCheck size={18} />}
        title={r.psmTitle}
        sub={r.psmSub}
        right={
          <div className="flex items-center gap-2">
            {net.realms.mockIbcUsdc && wallet && (
              <button type="button" onClick={claimUsdcFaucet} className="btn-ghost !px-2.5 !py-1 text-xs">
                <Droplets size={12} /> {t.nav.usdcFaucet}
              </button>
            )}
            <Segmented
              value={dir}
              onChange={(d) => setDir(d)}
              options={[
                { id: "in", label: r.swapIn },
                { id: "out", label: r.swapOut },
              ]}
            />
          </div>
        }
      />
      <div className="grid grid-cols-2 gap-2.5">
        {gates.gates.map((g) => {
          const gateLabels: Record<string, string> = {
            paused: r.gateActive,
            por: r.gateReserve,
            depeg: r.gatePrice,
            supplyCap: r.gateCap,
            hardCap: r.gateHardCap,
          };
          return <GateLight key={g.id} ok={g.ok} label={gateLabels[g.id] ?? g.label} detail={g.detail} />;
        })}
      </div>
      <div className="mt-4">
        <div className="mb-1 flex justify-between text-xs">
          <span className="label">{r.psmUsage}</span>
          <span className="num text-slate-600">
            {compact(view.psm.minted, 6)} / {compact(cap, 6)} aUSD · {fmt(r.ofSupply, { pct: pct(share, 1) })}
          </span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-slate-100">
          <div className={cx("h-full rounded-full", usedPct > 90 ? "bg-rose-500" : "bg-linear-to-r from-[#0B63F6] to-[#0284C7]")} style={{ width: `${usedPct}%` }} />
        </div>
        <div className="num mt-1 text-[11px] text-slate-500">
          {fmt(r.mintRoomLeft, { room: compact(room, 6), cap: compact(asset.hardCapAusd, 6) })}
        </div>
      </div>
      <div className="mt-4">
        <AmountInput
          label={dir === "in" ? `ibcUSDC (${r.inLabel})` : `aUSD (${r.inLabel})`}
          value={amtStr}
          onChange={setAmtStr}
          symbol={dir === "in" ? "ibcUSDC" : "aUSD"}
          icon={<TokenIcon symbol={dir === "in" ? "ibcUSDC" : "aUSD"} size={16} />}
          balance={wallet ? fmtTok(bal, 6, 2) : t.common.connectAdena}
          onQuickPct={wallet && bal > 0n ? (p) => setAmtStr(formatUnits((bal * BigInt(p)) / 100n, 6, 6, false)) : undefined}
          onMax={wallet ? () => setAmtStr(formatUnits(bal, 6, 6, false)) : undefined}
        />
        <div className="my-2 flex justify-center text-slate-400">
          <ArrowDownUp size={16} />
        </div>
        <Row k={r.youReceive} v={dir === "in" ? `${fmtAusd(inQ.netOut)} aUSD` : `${fmtTok(outQ.netOut, 6, 2)} ibcUSDC`} tone="blue" />
        <Row
          k={`${r.colFee} (${pct(dir === "in" ? effInFee : asset.feeOutBps)})`}
          v={dir === "in" ? `${fmtAusd(inQ.feeOut, 4)} aUSD` : `${fmtTok(outQ.feeOut, 6, 4)} ibcUSDC`}
        />
      </div>
      {dir === "in" && effInFee > BigInt(asset.feeInBps) && (
        <div className="mt-3">
          <Note tone="info">
            {fmt(r.dynamicDepegFeeNote, {
              price: fmtUsd8(feedPriceUsd8, 4),
              fee: pct(effInFee),
            })}
          </Note>
        </div>
      )}
      {dir === "in" && !gates.swapInAllowed && (
        <div className="mt-3">
          <Note tone="danger">{r.swapBlockedNote}</Note>
        </div>
      )}
      {!wallet ? (
        <button
          className="btn-primary mt-4 w-full !py-3"
          onClick={() => connect().catch((e: Error) => toast({ kind: "error", title: "Adena", detail: e.message }))}
        >
          <Wallet size={16} /> {r.connectToSwap}
        </button>
      ) : (
        <button
          className="btn-primary mt-4 w-full !py-3"
          disabled={!view.deployed || amt === 0n || amt > bal || (dir === "in" && !gates.swapInAllowed)}
          onClick={() =>
            dir === "in"
              ? request({
                  title: r.psmInTitle,
                  feedId: asset.oracleFeedId,
                  summary: [
                    { label: r.inLabel, value: `${fmtTok(amt, 6, 2)} ibcUSDC` },
                    { label: r.outMinLabel, value: `${fmtAusd(inQ.netOut)} aUSD` },
                    { label: r.gatesLabel, value: r.gatesGreen },
                  ],
                  build: (caller, packed) => client.buildSwapInToAUSD({ caller, assetId: asset.assetId, amountIn: amt, minAusdOut: inQ.netOut, packedFeedObs: packed }),
                })
              : request({
                  title: r.psmOutTitle,
                  summary: [
                    { label: r.inLabel, value: `${fmtAusd(amt)} aUSD` },
                    { label: r.outMinLabel, value: `${fmtTok(outQ.netOut, 6, 2)} ibcUSDC` },
                  ],
                  build: (caller) => client.buildSwapOutFromAUSD({ caller, assetId: asset.assetId, ausdIn: amt, minAssetOut: outQ.netOut }),
                })
          }
        >
          {!view.deployed
            ? fmt(t.common.awaitingDeploy, { chainId: net.chainId })
            : amt > bal
              ? t.common.insufficientBalance
              : dir === "in"
                ? gates.swapInAllowed
                  ? r.swapInBtn
                  : r.swapInBlockedBtn
                : r.swapOutBtn}
        </button>
      )}
    </Card>
  );
}
