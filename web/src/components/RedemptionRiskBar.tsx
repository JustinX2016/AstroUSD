import { useMemo } from "react";
import { redemptionRisk, suggestSafeRateBps, type RedemptionQueueBand } from "@ausd/sdk";
import { ShieldAlert, ShieldCheck, Sparkles } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { compact, pct } from "../lib/format";
import { Badge, cx } from "./ui";

export function RedemptionRiskBar({
  bands,
  rateBps,
  onChange,
  minRateBps,
  maxRateBps,
}: {
  bands: RedemptionQueueBand[];
  rateBps: number;
  onChange: (r: number) => void;
  minRateBps: number;
  maxRateBps: number;
}) {
  const { t, fmt } = useI18n();
  const risk = useMemo(() => redemptionRisk(bands, rateBps), [bands, rateBps]);
  const suggested = useMemo(() => suggestSafeRateBps(bands, 1500, minRateBps, maxRateBps, 10), [bands, minRateBps, maxRateBps]);
  const topBand = bands.length ? bands[bands.length - 1]!.rateBps : 1000;
  const axisMax = Math.min(maxRateBps, Math.max(1200, Math.ceil((topBand + 200) / 100) * 100, rateBps + 100));
  const step = 25;
  const buckets = useMemo(() => {
    const n = Math.ceil((axisMax - minRateBps) / step) + 1;
    const arr = Array.from({ length: n }, (_, i) => ({ rate: minRateBps + i * step, debt: 0n }));
    for (const b of bands) {
      const idx = Math.min(n - 1, Math.max(0, Math.floor((b.rateBps - minRateBps) / step)));
      arr[idx]!.debt += b.debtAusd;
    }
    return arr;
  }, [bands, axisMax, minRateBps]);
  const maxDebt = buckets.reduce((m, b) => (b.debt > m ? b.debt : m), 1n);
  const pos = ((Math.min(rateBps, axisMax) - minRateBps) / (axisMax - minRateBps)) * 100;
  const tone = risk.level === "danger" ? "danger" : risk.level === "caution" ? "warn" : "ok";

  return (
    <div className="rounded-2xl border border-[#DBEAFE] bg-[#F4F8FF] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="label">{t.riskBar.title}</div>
          <div className="mt-1 text-sm text-slate-600">
            {t.riskBar.ratePrefix} <span className="num font-semibold text-slate-900">{pct(rateBps)}</span> —{" "}
            <span
              className={cx(
                "num text-lg font-bold",
                tone === "ok" ? "text-emerald-700" : tone === "warn" ? "text-amber-700" : "text-rose-600"
              )}
            >
              {pct(risk.pctAheadBps, 1)}
            </span>{" "}
            {t.riskBar.aheadSuffix}
          </div>
        </div>
        <Badge tone={tone} pulse={risk.level === "danger"}>
          {risk.level === "safe" ? <ShieldCheck size={12} /> : <ShieldAlert size={12} />}
          {risk.level === "safe" ? t.riskBar.lowRisk : risk.level === "caution" ? t.riskBar.moderateRisk : t.riskBar.firstInLine}
        </Badge>
      </div>

      {/* Debt distribution histogram */}
      <div className="relative mt-4 h-24">
        <div className="absolute inset-0 flex items-end gap-px">
          {buckets.map((b) => {
            const h = b.debt === 0n ? 3 : Math.max(5, Number((b.debt * 100n) / maxDebt));
            const ahead = b.rate <= rateBps;
            return (
              <div
                key={b.rate}
                className={cx(
                  "flex-1 rounded-t-sm transition-colors",
                  ahead ? "bg-linear-to-t from-[#0B63F6] to-[#38BDF8]" : "bg-slate-300/80"
                )}
                style={{ height: `${h}%` }}
                title={`${pct(b.rate)} · ${compact(b.debt, 6)} aUSD`}
              />
            );
          })}
        </div>
        <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-[#0B63F6] shadow-[0_0_8px_rgba(11,99,246,0.4)]" style={{ left: `${pos}%` }}>
          <span className="num absolute -top-1 left-1.5 rounded bg-[#0B63F6] px-1.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
            {t.riskBar.you}
          </span>
        </div>
      </div>
      <input
        type="range"
        className="risk-range -mt-1"
        min={minRateBps}
        max={axisMax}
        step={10}
        value={Math.min(rateBps, axisMax)}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{
          backgroundImage: `linear-gradient(to right, #0B63F6 0%, #0B63F6 ${pos}%, #CBD5E1 ${pos}%, #CBD5E1 100%)`,
          backgroundSize: "100% 6px",
          backgroundRepeat: "no-repeat",
          backgroundPosition: "center",
        }}
      />
      <div className="num flex justify-between text-[11px] text-slate-500">
        <span>{pct(minRateBps)}</span>
        <span>{t.riskBar.leftHint}</span>
        <span>{t.riskBar.rightHint}</span>
        <span>{pct(axisMax)}</span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => onChange(suggested)} className="btn-ghost !px-3 !py-1.5 text-xs">
          <Sparkles size={13} className="text-[#0B63F6]" /> {fmt(t.riskBar.suggestSafe, { rate: pct(suggested) })}
        </button>
        <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 shadow-2xs">
          <input
            type="number"
            min={minRateBps / 100}
            max={maxRateBps / 100}
            step={0.1}
            value={(rateBps / 100).toFixed(2)}
            onChange={(e) => {
              const v = Math.round(Number(e.target.value) * 100);
              if (Number.isFinite(v)) onChange(Math.min(maxRateBps, Math.max(minRateBps, v)));
            }}
            className="num w-16 bg-transparent text-right text-sm font-semibold text-slate-900 focus:outline-none"
          />
          <span className="text-xs text-slate-500">{t.riskBar.aprSuffix}</span>
        </div>
        <span className="text-xs text-slate-500">
          {t.riskBar.debtAhead} <span className="num font-semibold text-slate-800">{compact(risk.debtAheadAusd, 6)}</span> /{" "}
          {compact(risk.totalDebtAusd, 6)} aUSD
        </span>
      </div>
    </div>
  );
}
