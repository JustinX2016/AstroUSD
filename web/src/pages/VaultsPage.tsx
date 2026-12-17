import { useEffect, useMemo, useRef, useState } from "react";
import {
  maxMintableAusd,
  vaultIcrBps,
  liquidationPriceUsd8,
  collValueUsd8,
  rateChangeFeeAusd,
  formatUnits,
  ICR_INFINITE,
  ONYX_NAMESPACE,
} from "@ausd/sdk";
import { Activity, BookOpen, Bot, ChevronDown, Coins, Droplets, Landmark, Lock, ShieldAlert, ShieldCheck, Sliders, Wallet, X } from "lucide-react";
import { useApp } from "../lib/store";
import { useI18n } from "../lib/i18n";
import type { BranchView, UserVault } from "../lib/view";
import { fmtAusd, fmtTok, fmtUsd8, icrTone, pct, safeParse, compact, shortAddr } from "../lib/format";
import { RedemptionRiskBar } from "../components/RedemptionRiskBar";
import { AmountInput, Badge, Card, HealthMeter, InfoTip, MetricCard, Note, PageIntro, Row, SectionTitle, Stat, Toggle, TokenIcon, cx, Segmented } from "../components/ui";
import { UserGuide } from "../components/UserGuide";

const KEEPER_ADDRESS: string = (import.meta.env.VITE_AUSD_KEEPER_ADDR as string | undefined) || ONYX_NAMESPACE;

function walletBal(view: ReturnType<typeof useApp>["view"], b: BranchView) {
  return b.preset.kind === "NATIVE_UGNOT" ? view.wallet.ugnot : view.wallet.weth;
}

export function VaultsPage() {
  const { view, net } = useApp();
  const { t, fmt } = useI18n();
  const v = t.vaults;
  const [guideOpen, setGuideOpen] = useState(false);

  const activeBranches = useMemo(() => {
    const reg = view.branches.filter((b) => b.registered);
    return reg.length > 0 ? reg : view.branches;
  }, [view.branches]);
  const upcomingBranches = useMemo(() => view.branches.filter((b) => !b.registered), [view.branches]);

  const [branchId, setBranchId] = useState(activeBranches[0]?.preset.branchId ?? "ugnot");
  useEffect(() => {
    if (activeBranches.length > 0 && !activeBranches.some((x) => x.preset.branchId === branchId)) {
      setBranchId(activeBranches[0]!.preset.branchId);
    }
  }, [activeBranches, branchId]);

  const b = activeBranches.find((x) => x.preset.branchId === branchId) ?? activeBranches[0]!;
  const ausdSym = net.realms.ausd.includes("astrousd_beta") ? "aUSDb" : "aUSD";
  const hasTcr = b.totalDebt > 0n && b.tcrBps > 0n && b.tcrBps < ICR_INFINITE;

  return (
    <div className="space-y-6">
      <PageIntro
        badge={v.introBadge}
        title={v.introTitle}
        subtitle={v.introSub}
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

      {guideOpen && <UserGuide variant="compact" initialStep={1} />}

      {/* Prominent 4-Card Selected Branch Metrics */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          highlight
          tone="blue"
          icon={<Activity size={15} />}
          label={`${b.preset.symbol} · ${v.price}`}
          value={b.priceUsd8 > 0n ? fmtUsd8(b.priceUsd8, b.priceUsd8 > 100_000_000_00n ? 0 : 4) : "—"}
          sub={b.preset.oracleFeedId}
        />
        <MetricCard
          icon={<Coins size={15} />}
          label={v.debt}
          value={`${compact(b.totalDebt, 6)} ${ausdSym}`}
          sub={fmt(v.capPrefix, { cap: `${compact(b.preset.debtCapAusd, 6)} ${ausdSym}` })}
        >
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-linear-to-r from-[#0B63F6] to-[#0284C7]"
              style={{ width: `${Math.min(100, Number((b.totalDebt * 10000n) / (b.preset.debtCapAusd || 1n)) / 100)}%` }}
            />
          </div>
        </MetricCard>
        <MetricCard
          tone={hasTcr ? icrTone(b.tcrBps, b.preset.mcrBps, b.preset.ccrBps) === "ok" ? "ok" : "warn" : "ok"}
          icon={<ShieldCheck size={15} />}
          label={v.tcr}
          value={hasTcr ? pct(b.tcrBps, 0) : t.common.readyNoDebt}
          sub={`${t.common.minShort} ${pct(b.preset.mcrBps, 0)} · ${t.common.safeTargetShort} ${pct(b.preset.ccrBps, 0)}`}
        />
        <MetricCard
          icon={<Landmark size={15} />}
          label={v.avgRate}
          value={b.avgRateBps > 0 ? pct(b.avgRateBps) : t.common.readyNoDebt}
          sub={fmt(v.vaultsCount, { count: b.vaultCount })}
        />
      </div>

      {activeBranches.length > 1 && (
        <div className="grid gap-4 md:grid-cols-2">
          {activeBranches.map((br) => (
            <BranchCard key={br.preset.branchId} b={br} active={br.preset.branchId === b.preset.branchId} onClick={() => setBranchId(br.preset.branchId)} />
          ))}
        </div>
      )}

      {upcomingBranches.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#DBEAFE] bg-[#F4F8FF]/70 px-3.5 py-2 text-xs text-slate-600">
          <Badge tone="info">{t.common.upcomingPhase2}</Badge>
          <span>{upcomingBranches.map((u) => `${u.preset.symbol} (${u.preset.branchId})`).join(" · ")}</span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <OpenVaultForm key={b.preset.branchId} b={b} />
        </div>
        <div className="space-y-6 lg:col-span-5">
          <MyVaults />
        </div>
      </div>
    </div>
  );
}

function BranchCard({ b, active, onClick }: { b: BranchView; active: boolean; onClick: () => void }) {
  const { t, fmt } = useI18n();
  const v = t.vaults;
  const bridged = b.preset.kind === "BRIDGED_GRC20";
  const blocked = b.porHealth && !b.porHealth.healthy;
  return (
    <button
      onClick={onClick}
      className={cx(
        "card card-pad text-left transition",
        active ? "border-[#0B63F6] ring-2 ring-[#0B63F6]/15" : "hover:border-[#BFDBFE] hover:bg-[#F4F8FF]/50",
        blocked && "border-rose-300 bg-rose-50/30"
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <TokenIcon symbol={b.preset.symbol} size={36} />
          <div>
            <div className="text-base font-semibold text-slate-900">{bridged ? v.wethBridged : v.gnotNative}</div>
            <div className="text-xs text-slate-500">
              {fmt(bridged ? v.wethSub : v.gnotSub, { mcr: pct(b.preset.mcrBps, 0) })}
            </div>
          </div>
        </div>
        {bridged ? (
          !b.registered ? (
            <Badge tone="info">{t.common.comingSoonPhase2}</Badge>
          ) : b.porHealth === null ? (
            <Badge tone="muted">{v.porPending}</Badge>
          ) : blocked ? (
            <Badge tone="danger" pulse>
              <ShieldAlert size={12} /> {v.blocked}
            </Badge>
          ) : (
            <Badge tone="ok">
              <ShieldCheck size={12} /> PoR {pct(b.porHealth.backingRatioBps, 1)}
            </Badge>
          )
        ) : (
          <Badge tone="info">{v.isolated}</Badge>
        )}
      </div>
      <div className="mt-4 grid grid-cols-4 gap-3">
        <Stat label={v.price} value={b.priceUsd8 > 0n ? fmtUsd8(b.priceUsd8, b.priceUsd8 > 100_000_000_00n ? 0 : 4) : "—"} />
        <Stat label={v.debt} value={compact(b.totalDebt, 6)} sub={fmt(v.capPrefix, { cap: compact(b.preset.debtCapAusd, 6) })} />
        <Stat
          label={v.tcr}
          value={b.tcrBps > 0n ? pct(b.tcrBps, 0) : "—"}
          tone={b.tcrBps > 0n ? icrTone(b.tcrBps, b.preset.mcrBps, b.preset.ccrBps) : undefined}
        />
        <Stat label={v.avgRate} value={b.avgRateBps > 0 ? pct(b.avgRateBps) : "—"} sub={fmt(v.vaultsCount, { count: b.vaultCount })} />
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div
          className="h-full rounded-full bg-linear-to-r from-[#0B63F6] to-[#0284C7]"
          style={{ width: `${Math.min(100, Number((b.totalDebt * 10000n) / (b.preset.debtCapAusd || 1n)) / 100)}%` }}
        />
      </div>
    </button>
  );
}

function OpenVaultForm({ b }: { b: BranchView }) {
  const { view, request, net, client, wallet, connect, toast } = useApp();
  const { t, fmt } = useI18n();
  const v = t.vaults;
  const dec = b.preset.collateralDecimals;
  const sym = b.preset.symbol;
  const [collStr, setCollStr] = useState(b.preset.kind === "NATIVE_UGNOT" ? "1000" : "1");
  const [mintStr, setMintStr] = useState(b.preset.kind === "NATIVE_UGNOT" ? "15" : "650");
  const mintTouched = useRef(false);
  const initialRate = useMemo(() => {
    const total = b.bands.reduce((s, x) => s + x.debtAusd, 0n);
    let acc = 0n;
    for (const band of b.bands) {
      acc += band.debtAusd;
      if (total > 0n && acc * 100n >= total * 40n) return Math.max(b.preset.minRateBps, band.rateBps + 10);
    }
    return 450;
  }, [b.bands, b.preset.minRateBps]);
  const [rate, setRate] = useState(initialRate);
  const [delegateOn, setDelegateOn] = useState(false);
  const [dMin, setDMin] = useState(100);
  const [dMax, setDMax] = useState(1500);

  const coll = safeParse(collStr, dec);
  const hasPrice = b.priceUsd8 > 0n;
  const maxMint = hasPrice ? maxMintableAusd(coll, b.priceUsd8, dec, b.preset.mcrBps, b.preset.liqGasReserveAusd) : 0n;

  const mintForTargetRatio = (targetBps: number) => {
    if (!hasPrice || coll === 0n) return 0n;
    const raw = maxMintableAusd(coll, b.priceUsd8, dec, targetBps, b.preset.liqGasReserveAusd);
    const minPrincipal = b.preset.minDebtAusd > b.preset.liqGasReserveAusd ? b.preset.minDebtAusd - b.preset.liqGasReserveAusd : 0n;
    if (raw < minPrincipal && maxMint >= minPrincipal) return minPrincipal;
    return raw;
  };

  useEffect(() => {
    if (mintTouched.current || !hasPrice || coll === 0n) return;
    const targetMint = mintForTargetRatio(22000);
    if (targetMint > 0n) {
      setMintStr(formatUnits(targetMint, 6, 0, false));
    }
  }, [hasPrice, b.preset.branchId, b.priceUsd8]);

  const mint = safeParse(mintStr, 6);
  const debt = mint > 0n ? mint + b.preset.liqGasReserveAusd : 0n;
  const icr = debt > 0n && hasPrice ? vaultIcrBps(coll, b.priceUsd8, dec, debt) : 0n;
  const liqPrice = debt > 0n ? liquidationPriceUsd8(coll, dec, debt, b.preset.mcrBps) : 0n;
  const value = hasPrice ? collValueUsd8(coll, b.priceUsd8, dec) : 0n;
  const dropBufferBps = hasPrice && liqPrice > 0n && liqPrice < b.priceUsd8 ? ((b.priceUsd8 - liqPrice) * 10_000n) / b.priceUsd8 : 0n;
  const annualInterest = (debt * BigInt(rate)) / 10_000n;
  const bal = walletBal(view, b);
  const blocked = !!b.porHealth && !b.porHealth.healthy;

  const safetyPresets =
    b.preset.kind === "NATIVE_UGNOT"
      ? [
          { label: fmt(v.presetSafe, { ratio: "250%" }), bps: 25000 },
          { label: fmt(v.presetBalanced, { ratio: "200%" }), bps: 20000 },
          { label: fmt(v.presetHigher, { ratio: "170%" }), bps: 17000 },
        ]
      : [
          { label: fmt(v.presetSafe, { ratio: "220%" }), bps: 22000 },
          { label: fmt(v.presetBalanced, { ratio: "180%" }), bps: 18000 },
          { label: fmt(v.presetHigher, { ratio: "150%" }), bps: 15000 },
        ];

  const meterTone = icrTone(icr, b.preset.mcrBps, b.preset.ccrBps);
  const meterStatus = meterTone === "ok" ? t.common.safe : meterTone === "warn" ? t.common.caution : t.common.highRisk;

  const branchReady = b.registered && (b.preset.kind === "NATIVE_UGNOT" || Boolean(b.preset.tokenRealm));
  const minDebtDec = b.preset.minDebtAusd % 1_000_000n === 0n ? 0 : 2;
  const gasResDec = b.preset.liqGasReserveAusd % 1_000_000n === 0n ? 0 : 2;

  let error: string | null = null;
  if (!view.deployed) error = fmt(t.common.awaitingDeploy, { chainId: net.chainId });
  else if (!branchReady) error = t.common.comingSoonPhase2;
  else if (!hasPrice) error = fmt(v.waitingOracle, { feed: b.preset.oracleFeedId });
  else if (coll === 0n) error = v.enterCollateral;
  else if (wallet && coll > bal) error = fmt(v.insufficientSym, { sym });
  else if (debt < b.preset.minDebtAusd)
    error = fmt(v.minDebtErr, { minDebt: fmtAusd(b.preset.minDebtAusd, minDebtDec), gas: fmtAusd(b.preset.liqGasReserveAusd, gasResDec) });
  else if (icr < BigInt(b.preset.mcrBps)) error = fmt(v.icrBelowMcr, { icr: pct(icr), mcr: pct(b.preset.mcrBps, 0) });

  const submit = () =>
    request({
      title: fmt(v.openVaultTitle, { sym }),
      feedId: b.preset.oracleFeedId,
      summary: [
        { label: v.summaryCollateral, value: `${fmtTok(coll, dec, 4)} ${sym}` },
        { label: v.summaryBorrow, value: `${fmtAusd(mint)} aUSD` },
        { label: v.summaryRate, value: pct(rate) },
        { label: v.summaryIcr, value: pct(icr) },
        { label: v.summaryLiqPrice, value: fmtUsd8(liqPrice, 4) },
        { label: v.summaryAutoRate, value: delegateOn ? `${pct(dMin)}–${pct(dMax)}` : t.common.off },
      ],
      build: (caller, packed) =>
        b.preset.kind === "NATIVE_UGNOT"
          ? client.buildOpenVaultUgnot({ caller, collateralUgnot: coll, mintAusd: mint, annualRateBps: rate, packedObs: packed })
          : client.buildOpenVaultGRC20({ caller, branchId: b.preset.branchId, collAmount: coll, mintAusd: mint, annualRateBps: rate, packedObs: packed }),
    });

  const claimWethFaucet = () => {
    if (!net.realms.mockWeth) return;
    request({
      title: v.wethFaucetTitle,
      summary: [
        { label: t.nav.realmLabel, value: "mock_bridged/mock_weth" },
        { label: t.earn.amountLabel, value: v.wethFaucetAmount },
      ],
      build: (caller) => client.buildFaucet({ caller, tokenRealm: net.realms.mockWeth! }),
    });
  };

  return (
    <Card className="card-pad">
      <SectionTitle
        icon={<Landmark size={18} />}
        title={fmt(v.borrowTitle, { sym })}
        sub={b.preset.kind === "NATIVE_UGNOT" ? v.nativeSub : v.bridgedSub}
        right={
          <div className="flex items-center gap-2">
            {b.preset.kind === "BRIDGED_GRC20" && net.realms.mockWeth && wallet && (
              <button type="button" onClick={claimWethFaucet} className="btn-ghost !px-2.5 !py-1 text-xs">
                <Droplets size={12} /> {t.nav.wethFaucet}
              </button>
            )}
            <Badge tone="muted">{b.preset.branchId}</Badge>
          </div>
        }
      />
      {!branchReady && view.deployed && (
        <div className="mb-4">
          <Note tone="info">{t.common.branchNotActiveNote}</Note>
        </div>
      )}
      {branchReady && blocked && (
        <div className="mb-4">
          <Note tone="danger">
            {fmt(v.porBlockedNote, {
              reason: b.porHealth!.reason,
              reserveId: b.preset.porReserveId,
              backing: pct(b.porHealth!.backingRatioBps),
            })}
          </Note>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <AmountInput
          label={v.collateral}
          value={collStr}
          onChange={setCollStr}
          symbol={sym}
          icon={<TokenIcon symbol={sym} size={16} />}
          balance={wallet ? fmtTok(bal, dec, 4) : t.common.connectAdena}
          usdHint={hasPrice && coll > 0n ? `≈ ${fmtUsd8(value, 2)}` : undefined}
          onQuickPct={wallet && bal > 0n ? (p) => setCollStr(formatUnits((bal * BigInt(p)) / 100n, dec, 6, false)) : undefined}
          onMax={wallet ? () => setCollStr(formatUnits(bal, dec, 6, false)) : undefined}
        />
        <AmountInput
          label={v.borrow}
          value={mintStr}
          onChange={(val) => {
            mintTouched.current = true;
            setMintStr(val);
          }}
          symbol="aUSD"
          icon={<TokenIcon symbol="aUSD" size={16} />}
          balance={hasPrice ? fmt(v.maxPrefix, { max: fmtAusd(maxMint, 2) }) : "—"}
          onMax={
            hasPrice
              ? () => {
                  mintTouched.current = true;
                  setMintStr(formatUnits((maxMint * 95n) / 100n, 6, 2, false));
                }
              : undefined
          }
        />
      </div>

      {hasPrice && coll > 0n && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium text-slate-500">{v.safetyPresetsLabel}</span>
          {safetyPresets.map((preset) => (
            <button
              key={preset.bps}
              type="button"
              onClick={() => {
                mintTouched.current = true;
                const amt = mintForTargetRatio(preset.bps);
                setMintStr(amt > 0n ? formatUnits(amt, 6, 0, false) : "0");
              }}
              className="rounded-lg border border-[#DBEAFE] bg-[#F4F8FF] px-2.5 py-1 font-semibold text-[#1D4ED8] transition hover:border-[#0B63F6] hover:bg-[#EFF6FF]"
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}

      <div className="mt-4">
        <RedemptionRiskBar bands={b.bands} rateBps={rate} onChange={setRate} minRateBps={b.preset.minRateBps} maxRateBps={b.preset.maxRateBps} />
      </div>

      <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
        <Toggle
          on={delegateOn}
          onChange={setDelegateOn}
          label={
            <span className="inline-flex items-center gap-2">
              <Bot size={15} className="text-[#0B63F6]" /> {v.autoRateLabel}
              <InfoTip text={v.tipAutoRate} />
            </span>
          }
          sub={v.autoRateSub}
        />
        {delegateOn && (
          <div className="mt-3 grid grid-cols-2 gap-3 fade-up">
            <label className="text-xs font-medium text-slate-600">
              {v.minRate}
              <input
                type="number"
                step={0.1}
                value={dMin / 100}
                onChange={(e) => setDMin(Math.max(b.preset.minRateBps, Math.round(Number(e.target.value) * 100)))}
                className="input-shell num mt-1 w-full !bg-white !py-2 text-sm text-slate-900"
              />
            </label>
            <label className="text-xs font-medium text-slate-600">
              {v.maxRate}
              <input
                type="number"
                step={0.1}
                value={dMax / 100}
                onChange={(e) => setDMax(Math.min(b.preset.maxRateBps, Math.round(Number(e.target.value) * 100)))}
                className="input-shell num mt-1 w-full !bg-white !py-2 text-sm text-slate-900"
              />
            </label>
            <div className="col-span-2 text-xs text-slate-500">
              {fmt(v.delegateHintBefore, { addr: shortAddr(KEEPER_ADDRESS) })}
              <b>{v.delegateHintBold}</b>
              {v.delegateHintAfter}
            </div>
          </div>
        )}
      </div>

      {/* Prominent 3-Tile Live Position Quote Banner */}
      <div className="mt-4 grid grid-cols-3 gap-2.5 rounded-2xl border border-[#DBEAFE] bg-[#F4F8FF]/80 p-3.5">
        <div>
          <div className="label flex items-center gap-1 !text-[10px]">
            {v.collateralRatio}
            <InfoTip text={v.tipCollateralRatio} />
          </div>
          <div
            className={cx(
              "num mt-1 text-lg font-extrabold sm:text-xl",
              debt > 0n && hasPrice
                ? meterTone === "ok"
                  ? "text-emerald-700"
                  : meterTone === "warn"
                    ? "text-amber-700"
                    : "text-rose-600"
                : "text-slate-400"
            )}
          >
            {debt > 0n && hasPrice ? pct(icr) : "—"}
          </div>
        </div>
        <div>
          <div className="label flex items-center gap-1 !text-[10px]">
            {fmt(v.liqPrice, { mcr: pct(b.preset.mcrBps, 0) })}
            <InfoTip text={v.tipLiqPrice} />
          </div>
          <div className="num mt-1 text-lg font-extrabold text-slate-900 sm:text-xl">
            {debt > 0n ? fmtUsd8(liqPrice, 4) : "—"}
          </div>
        </div>
        <div>
          <div className="label !text-[10px]">{v.totalDebt}</div>
          <div className="num mt-1 text-lg font-extrabold text-[#0B63F6] sm:text-xl">
            {debt > 0n ? fmtAusd(debt) : "—"}
          </div>
        </div>
      </div>

      <div className="mt-3 grid gap-x-8 text-xs sm:grid-cols-2">
        <Row k={v.collateralValue} v={hasPrice ? fmtUsd8(value, 2) : "—"} />
        <Row k={v.gasReserveRefund} tip={v.tipGasReserve} v={`${fmtAusd(b.preset.liqGasReserveAusd, gasResDec)} aUSD`} />
        <Row k={v.annualInterest} v={`${fmtAusd(annualInterest)} aUSD`} />
      </div>
      {debt > 0n && hasPrice && (
        <div className="mt-3 space-y-2">
          <HealthMeter
            icrBps={icr}
            mcrBps={b.preset.mcrBps}
            ccrBps={b.preset.ccrBps}
            minLabel={`${t.common.minShort} ${pct(b.preset.mcrBps, 0)}`}
            safeLabel={`${t.common.safeTargetShort} ${pct(b.preset.ccrBps, 0)}`}
            statusLabel={meterStatus}
          />
          {dropBufferBps > 0n && (
            <div className="text-xs text-slate-500">{fmt(v.priceDropBuffer, { pct: pct(dropBufferBps, 1) })}</div>
          )}
        </div>
      )}

      {!branchReady ? (
        <button className="btn-primary mt-5 w-full !py-3 text-base" disabled>
          {t.common.comingSoonPhase2}
        </button>
      ) : !wallet ? (
        <button
          className="btn-primary mt-5 w-full !py-3 text-base"
          onClick={() => connect().catch((e: Error) => toast({ kind: "error", title: "Adena", detail: e.message }))}
        >
          <Wallet size={16} /> {v.connectToOpen}
        </button>
      ) : (
        <button className="btn-primary mt-5 w-full !py-3 text-base" disabled={!!error || blocked} onClick={submit}>
          {blocked ? (
            <>
              <Lock size={16} /> {v.mintingBlocked}
            </>
          ) : error ? (
            error
          ) : (
            <>
              <Coins size={16} /> {v.openVaultBtn}
            </>
          )}
        </button>
      )}
      <p className="mt-2 text-center text-xs text-slate-500">
        {b.preset.kind === "NATIVE_UGNOT" ? v.atomicUgnotHint : v.atomicGrc20Hint}
      </p>
    </Card>
  );
}

function MyVaults() {
  const { view, wallet, connect, toast } = useApp();
  const { t, fmt } = useI18n();
  const v = t.vaults;
  return (
    <Card className="card-pad">
      <SectionTitle
        icon={<Sliders size={18} />}
        title={v.myVaults}
        sub={wallet ? fmt(v.myVaultsSubConnected, { addr: shortAddr(wallet.address) }) : v.myVaultsSubDisconnected}
      />
      {!wallet ? (
        <div className="rounded-xl border border-dashed border-[#BFDBFE] bg-[#F4F8FF]/60 p-6 text-center">
          <p className="text-sm text-slate-600">{v.connectPrompt}</p>
          <button
            className="btn-primary mt-3"
            onClick={() => connect().catch((e: Error) => toast({ kind: "error", title: "Adena", detail: e.message }))}
          >
            <Wallet size={15} /> {t.common.connectAdena}
          </button>
        </div>
      ) : view.vaults.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-[#F4F8FF]/60 p-6 text-center text-sm text-slate-500">
          {view.deployed ? v.noOpenVaults : v.awaitingOnyx}
        </div>
      ) : (
        <div className="space-y-3">
          {view.vaults.map((vaultItem) => (
            <VaultRow key={vaultItem.id.toString()} v={vaultItem} />
          ))}
        </div>
      )}
    </Card>
  );
}

function VaultRow({ v: vaultItem }: { v: UserVault }) {
  const { view, request, client } = useApp();
  const { t, fmt } = useI18n();
  const vt = t.vaults;
  const b = view.branches.find((x) => x.preset.branchId === vaultItem.branchId)!;
  const [open, setOpen] = useState(false);
  const tone = icrTone(vaultItem.icrBps, b.preset.mcrBps, b.preset.ccrBps);
  const sym = b.preset.symbol;

  const toggleDelegate = (enabled: boolean) =>
    request({
      title: enabled ? vt.enableDelegate : vt.disableDelegate,
      summary: [
        { label: vt.vaultLabel, value: `#${vaultItem.id}` },
        { label: vt.boundsLabel, value: `${pct(vaultItem.delegate.minRateBps || 100)}–${pct(vaultItem.delegate.maxRateBps || 1500)}` },
      ],
      build: (caller) =>
        client.buildSetRateDelegate({
          caller,
          vaultId: vaultItem.id,
          delegate: KEEPER_ADDRESS,
          minRateBps: vaultItem.delegate.minRateBps || 100,
          maxRateBps: vaultItem.delegate.maxRateBps || 1500,
          enabled,
        }),
    });

  const close = () => {
    const netDebt = vaultItem.debt - vaultItem.gasReserve;
    const allowance = netDebt + netDebt / 1000n + 1n;
    request({
      title: fmt(vt.closeVaultTitle, { id: vaultItem.id.toString() }),
      feedId: b.preset.oracleFeedId,
      summary: [
        { label: vt.repayNet, value: `${fmtAusd(netDebt)} aUSD` },
        { label: vt.gasReserveRefundSummary, value: `${fmtAusd(vaultItem.gasReserve, 0)} aUSD` },
        { label: vt.receive, value: `${fmtTok(vaultItem.collateral, b.preset.collateralDecimals)} ${sym}` },
      ],
      build: (caller, packed) => client.buildCloseVault({ caller, vaultId: vaultItem.id, repayAllowanceAusd: allowance, packedObs: packed }),
    });
  };

  return (
    <div className={cx("rounded-xl border bg-slate-50/70 p-4", tone === "danger" ? "border-rose-300 bg-rose-50/40" : "border-slate-200")}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <TokenIcon symbol={sym} size={26} />
          <div>
            <div className="text-sm font-semibold text-slate-900">
              {fmt(vt.vaultNum, { id: vaultItem.id.toString() })} <span className="text-slate-400">· {b.preset.branchId}</span>
            </div>
            <div className="num text-xs text-slate-500">
              {fmtTok(vaultItem.collateral, b.preset.collateralDecimals, 4)} {sym} · {fmtAusd(vaultItem.debt)} aUSD
            </div>
          </div>
        </div>
        <div className="text-right">
          <div className={cx("num text-sm font-bold", tone === "ok" ? "text-emerald-700" : tone === "warn" ? "text-amber-700" : "text-rose-600")}>
            {pct(vaultItem.icrBps)}
          </div>
          <div className="num text-xs text-slate-500">{fmt(vt.aprLabel, { rate: pct(vaultItem.rateBps) })}</div>
        </div>
      </div>
      <div className="mt-3">
        <HealthMeter
          icrBps={vaultItem.icrBps}
          mcrBps={b.preset.mcrBps}
          ccrBps={b.preset.ccrBps}
          minLabel={`${t.common.minShort} ${pct(b.preset.mcrBps, 0)}`}
          safeLabel={`${t.common.safeTargetShort} ${pct(b.preset.ccrBps, 0)}`}
          statusLabel={tone === "ok" ? t.common.safe : tone === "warn" ? t.common.caution : t.common.highRisk}
        />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          className={cx(
            "chip cursor-pointer",
            vaultItem.delegate.enabled ? "border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]" : "border-slate-200 bg-white text-slate-500 hover:text-slate-800"
          )}
          onClick={() => toggleDelegate(!vaultItem.delegate.enabled)}
        >
          <Bot size={12} /> {fmt(vt.autoRateStatus, { state: vaultItem.delegate.enabled ? t.common.on : t.common.off.toUpperCase() })}
        </button>
        <span className="text-xs text-slate-500">{fmt(vt.redemptionAhead, { pct: pct(redemptionAhead(b, vaultItem.rateBps), 1) })}</span>
        <div className="ml-auto flex gap-2">
          <button className="btn-ghost !px-3 !py-1.5 text-xs" onClick={() => setOpen((x) => !x)}>
            {vt.adjustBtn} <ChevronDown size={12} className={open ? "rotate-180" : ""} />
          </button>
          <button className="btn-danger !px-3 !py-1.5 text-xs" onClick={close}>
            <X size={12} /> {vt.closeBtn}
          </button>
        </div>
      </div>
      {open && <AdjustPanel v={vaultItem} b={b} onDone={() => setOpen(false)} />}
    </div>
  );
}

function redemptionAhead(b: BranchView, rate: number): number {
  const total = b.bands.reduce((s, x) => s + x.debtAusd, 0n);
  const ahead = b.bands.filter((x) => x.rateBps < rate).reduce((s, x) => s + x.debtAusd, 0n);
  return total === 0n ? 10000 : Number((ahead * 10000n) / total);
}

function AdjustPanel({ v: vaultItem, b, onDone }: { v: UserVault; b: BranchView; onDone: () => void }) {
  const { view, request, client } = useApp();
  const { t, fmt } = useI18n();
  const vt = t.vaults;
  const dec = b.preset.collateralDecimals;
  const [collMode, setCollMode] = useState<"add" | "withdraw">("add");
  const [debtMode, setDebtMode] = useState<"mint" | "repay">("repay");
  const [collStr, setCollStr] = useState("");
  const [debtStr, setDebtStr] = useState("");
  const [rate, setRate] = useState(vaultItem.rateBps);
  const c = safeParse(collStr, dec);
  const d = safeParse(debtStr, 6);
  const newColl = collMode === "add" ? vaultItem.collateral + c : vaultItem.collateral - (c > vaultItem.collateral ? vaultItem.collateral : c);
  const fee = rate !== vaultItem.rateBps ? rateChangeFeeAusd(vaultItem.debt, rate, view.now - vaultItem.lastRateChange, undefined, vaultItem.rateBps) : 0n;
  const newDebt = vaultItem.debt + fee + (debtMode === "mint" ? d : -(d > vaultItem.debt ? vaultItem.debt : d));
  const newIcr = b.priceUsd8 > 0n ? vaultIcrBps(newColl, b.priceUsd8, dec, newDebt) : 0n;
  const isUgnot = b.preset.kind === "NATIVE_UGNOT";

  const submit = () =>
    request({
      title: fmt(vt.adjustTitle, { id: vaultItem.id.toString() }),
      feedId: b.preset.oracleFeedId,
      summary: [
        { label: collMode === "add" ? vt.addCollSummary : vt.withdrawSummary, value: `${fmtTok(c, dec)} ${b.preset.symbol}` },
        { label: debtMode === "mint" ? vt.mintSummary : vt.repaySummary, value: `${fmtAusd(d)} aUSD` },
        { label: vt.newRate, value: pct(rate) },
        { label: vt.cooldownFee, value: fee > 0n ? `${fmtAusd(fee, 4)} aUSD` : t.common.none },
        { label: vt.newIcr, value: pct(newIcr) },
      ],
      build: (caller, packed) =>
        client.buildAdjustVault({
          caller,
          vaultId: vaultItem.id,
          branchId: b.preset.branchId,
          addColl: collMode === "add" ? c : 0n,
          withdrawColl: collMode === "withdraw" ? c : 0n,
          mintAusd: debtMode === "mint" ? d : 0n,
          repayAusd: debtMode === "repay" ? d : 0n,
          newRateBps: rate,
          packedObs: packed,
        }),
      onSuccess: onDone,
    });

  return (
    <div className="fade-up mt-4 space-y-3 border-t border-slate-200 pt-4">
      <div className="flex items-center justify-between">
        <Segmented value={collMode} onChange={setCollMode} options={[{ id: "add", label: vt.addBtn }, { id: "withdraw", label: vt.withdrawBtn }]} />
        <span className="text-xs text-slate-500">{isUgnot ? vt.ugnotSendHint : vt.autoApproveHint}</span>
      </div>
      <AmountInput value={collStr} onChange={setCollStr} symbol={b.preset.symbol} />
      <Segmented value={debtMode} onChange={setDebtMode} options={[{ id: "repay", label: vt.repayBtn }, { id: "mint", label: vt.mintBtn }]} />
      <AmountInput value={debtStr} onChange={setDebtStr} symbol="aUSD" />
      <div>
        <div className="mb-1 flex justify-between text-xs">
          <span className="label">{vt.interestRate}</span>
          <span className="num font-semibold text-slate-800">{pct(rate)}</span>
        </div>
        <input
          type="range"
          className="risk-range"
          min={b.preset.minRateBps}
          max={b.preset.maxRateBps}
          step={10}
          value={rate}
          onChange={(e) => setRate(Number(e.target.value))}
          style={{
            backgroundImage: `linear-gradient(to right, #0B63F6 0%, #0B63F6 ${((rate - b.preset.minRateBps) / (b.preset.maxRateBps - b.preset.minRateBps)) * 100}%, #CBD5E1 ${((rate - b.preset.minRateBps) / (b.preset.maxRateBps - b.preset.minRateBps)) * 100}%, #CBD5E1 100%)`,
            backgroundSize: "100% 6px",
            backgroundRepeat: "no-repeat",
            backgroundPosition: "center",
          }}
        />
        {fee > 0n && <Note tone="warn">{fmt(vt.cooldownWarn, { fee: fmtAusd(fee, 4) })}</Note>}
      </div>
      <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm">
        <span className="text-slate-500">{vt.resultingIcr}</span>
        <span
          className={cx(
            "num font-semibold",
            icrTone(newIcr, b.preset.mcrBps, b.preset.ccrBps) === "ok"
              ? "text-emerald-700"
              : icrTone(newIcr, b.preset.mcrBps, b.preset.ccrBps) === "warn"
                ? "text-amber-700"
                : "text-rose-600"
          )}
        >
          {pct(vaultItem.icrBps)} → {pct(newIcr)}
        </span>
      </div>
      <button className="btn-primary w-full" disabled={c === 0n && d === 0n && rate === vaultItem.rateBps} onClick={submit}>
        {vt.reviewAdjustment}
      </button>
    </div>
  );
}
