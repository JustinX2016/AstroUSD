import type { ReactNode } from "react";
import { Check, Info, X } from "lucide-react";
import { useI18n } from "../lib/i18n";

export function cx(...xs: (string | false | null | undefined)[]) {
  return xs.filter(Boolean).join(" ");
}

export function Card({
  children,
  className,
  glow,
}: {
  children: ReactNode;
  className?: string;
  glow?: "mint" | "blue" | "rose" | "amber";
}) {
  return (
    <div
      className={cx(
        "card",
        (glow === "mint" || glow === "blue") && "border-[#BFDBFE] shadow-[0_12px_36px_-14px_rgba(11,99,246,0.18)]",
        glow === "rose" && "border-rose-300 shadow-[0_0_0_1px_rgba(244,63,94,0.12),0_16px_36px_-14px_rgba(244,63,94,0.22)]",
        glow === "amber" && "border-amber-300 shadow-[0_12px_32px_-16px_rgba(217,119,6,0.18)]",
        className
      )}
    >
      {children}
    </div>
  );
}

export function SectionTitle({
  icon,
  title,
  sub,
  right,
}: {
  icon?: ReactNode;
  title: string;
  sub?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        {icon && (
          <div className="mt-0.5 rounded-xl border border-[#DBEAFE] bg-[#EFF6FF] p-2 text-[#0B63F6]">
            {icon}
          </div>
        )}
        <div>
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          {sub && <p className="mt-0.5 text-sm text-slate-500">{sub}</p>}
        </div>
      </div>
      {right}
    </div>
  );
}

export function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  tone?: "ok" | "warn" | "danger" | "mint" | "blue";
}) {
  return (
    <div className="min-w-0">
      <div className="label">{label}</div>
      <div
        className={cx(
          "num mt-1 truncate text-xl font-semibold",
          tone === "ok" && "text-emerald-700",
          (tone === "mint" || tone === "blue") && "text-[#0B63F6]",
          tone === "warn" && "text-amber-700",
          tone === "danger" && "text-rose-600",
          !tone && "text-slate-900"
        )}
      >
        {value}
      </div>
      {sub && <div className="mt-0.5 truncate text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

export function Badge({
  tone,
  children,
  pulse,
}: {
  tone: "ok" | "warn" | "danger" | "info" | "muted";
  children: ReactNode;
  pulse?: boolean;
}) {
  return (
    <span
      className={cx(
        "chip",
        tone === "ok" && "border-emerald-200 bg-emerald-50 text-emerald-700",
        tone === "warn" && "border-amber-200 bg-amber-50 text-amber-800",
        tone === "danger" && "border-rose-200 bg-rose-50 text-rose-700",
        tone === "info" && "border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]",
        tone === "muted" && "border-slate-200 bg-slate-100 text-slate-600",
        pulse && "pulse-danger"
      )}
    >
      {children}
    </span>
  );
}

export function Dot({ ok }: { ok: boolean }) {
  return (
    <span className="relative inline-flex h-2.5 w-2.5">
      {!ok && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400/70" />}
      <span
        className={cx(
          "relative inline-flex h-2.5 w-2.5 rounded-full",
          ok ? "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]" : "bg-rose-500"
        )}
      />
    </span>
  );
}

export function AmountInput({
  value,
  onChange,
  symbol,
  icon,
  balance,
  onMax,
  placeholder = "0.00",
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  symbol: string;
  icon?: ReactNode;
  balance?: string;
  onMax?: () => void;
  placeholder?: string;
  label?: string;
}) {
  const { t } = useI18n();
  return (
    <div>
      {(label || balance) && (
        <div className="mb-1.5 flex items-center justify-between text-xs">
          <span className="label">{label}</span>
          {balance !== undefined && (
            <span className="text-slate-500">
              {t.common.balance} <span className="num font-medium text-slate-800">{balance}</span>
              {onMax && (
                <button
                  type="button"
                  onClick={onMax}
                  className="ml-2 rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] font-bold text-[#0B63F6] hover:bg-[#DBEAFE]"
                >
                  MAX
                </button>
              )}
            </span>
          )}
        </div>
      )}
      <div className="input-shell">
        <input
          inputMode="decimal"
          className="input-bare"
          value={value}
          placeholder={placeholder}
          onChange={(e) => {
            const v = e.target.value.replace(/,/g, ".");
            if (/^\d*\.?\d*$/.test(v)) onChange(v);
          }}
        />
        <span className="flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-sm font-semibold text-slate-800 shadow-2xs">
          {icon}
          {symbol}
        </span>
      </div>
    </div>
  );
}

export function Toggle({
  on,
  onChange,
  label,
  sub,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
  sub?: ReactNode;
}) {
  return (
    <button type="button" onClick={() => onChange(!on)} className="flex w-full items-center justify-between gap-4 text-left">
      <div>
        <div className="text-sm font-semibold text-slate-900">{label}</div>
        {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
      </div>
      <span className={cx("relative h-6 w-11 shrink-0 rounded-full transition", on ? "bg-[#0B63F6]" : "bg-slate-300")}>
        <span className={cx("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", on ? "left-[22px]" : "left-0.5")} />
      </span>
    </button>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { id: T; label: ReactNode }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="inline-flex rounded-xl border border-slate-200 bg-[#F4F8FF] p-1">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          className={cx(
            "rounded-lg px-3.5 py-1.5 text-sm font-semibold transition",
            value === o.id ? "bg-white text-[#0B63F6] shadow-xs ring-1 ring-[#DBEAFE]" : "text-slate-500 hover:text-slate-900"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Row({
  k,
  v,
  tone,
}: {
  k: ReactNode;
  v: ReactNode;
  tone?: "ok" | "warn" | "danger" | "mint" | "blue";
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-1.5 text-sm">
      <span className="text-slate-500">{k}</span>
      <span
        className={cx(
          "num text-right font-medium",
          tone === "ok" && "text-emerald-700",
          tone === "warn" && "text-amber-700",
          tone === "danger" && "text-rose-600",
          (tone === "mint" || tone === "blue") && "text-[#0B63F6]",
          !tone && "text-slate-900"
        )}
      >
        {v}
      </span>
    </div>
  );
}

export function GateLight({ ok, label, detail }: { ok: boolean; label: string; detail: string }) {
  return (
    <div
      className={cx(
        "flex items-center gap-3 rounded-xl border px-3.5 py-3 transition",
        ok ? "border-emerald-200 bg-emerald-50/70" : "border-rose-200 bg-rose-50"
      )}
    >
      <div
        className={cx(
          "grid h-7 w-7 shrink-0 place-items-center rounded-full",
          ok ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700 pulse-danger"
        )}
      >
        {ok ? <Check size={15} strokeWidth={3} /> : <X size={15} strokeWidth={3} />}
      </div>
      <div className="min-w-0">
        <div className="text-sm font-semibold text-slate-900">{label}</div>
        <div className="num truncate text-xs text-slate-600">{detail}</div>
      </div>
    </div>
  );
}

export function Note({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "warn" | "danger" }) {
  return (
    <div
      className={cx(
        "flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed",
        tone === "info" && "border-[#DBEAFE] bg-[#F4F8FF] text-slate-700",
        tone === "warn" && "border-amber-200 bg-amber-50 text-amber-900",
        tone === "danger" && "border-rose-200 bg-rose-50 text-rose-800"
      )}
    >
      <Info
        size={14}
        className={cx(
          "mt-0.5 shrink-0",
          tone === "info" && "text-[#0B63F6]",
          tone === "warn" && "text-amber-600",
          tone === "danger" && "text-rose-600"
        )}
      />
      <div>{children}</div>
    </div>
  );
}

const TOKEN_COLORS: Record<string, string> = {
  GNOT: "from-slate-700 to-slate-900 text-white",
  wETH: "from-[#1D4ED8] to-[#0284C7] text-white",
  aUSD: "from-[#0B63F6] to-[#0284C7] text-white",
  ibcUSDC: "from-sky-500 to-blue-600 text-white",
};

export function TokenIcon({ symbol, size = 20 }: { symbol: string; size?: number }) {
  const glyph = symbol === "wETH" ? "Ξ" : symbol === "GNOT" ? "G" : symbol === "aUSD" ? "a" : symbol === "ibcUSDC" ? "$" : symbol[0];
  return (
    <span
      className={cx(
        "inline-grid shrink-0 place-items-center rounded-full bg-linear-to-br font-bold shadow-2xs",
        TOKEN_COLORS[symbol] ?? "from-slate-500 to-slate-600 text-white"
      )}
      style={{ width: size, height: size, fontSize: size * 0.55 }}
    >
      {glyph}
    </span>
  );
}

/** Horizontal ICR meter with MCR / CCR ticks. */
export function HealthMeter({ icrBps, mcrBps, ccrBps }: { icrBps: bigint; mcrBps: number; ccrBps: number }) {
  const max = 40000;
  const v = Math.min(Number(icrBps > BigInt(max) ? BigInt(max) : icrBps), max);
  const pctOf = (x: number) => `${(Math.min(x, max) / max) * 100}%`;
  const tone = icrBps < BigInt(mcrBps) ? "bg-rose-500" : icrBps < BigInt(ccrBps) ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div className="relative h-2 w-full rounded-full bg-slate-200">
      <div className={cx("absolute inset-y-0 left-0 rounded-full transition-all", tone)} style={{ width: pctOf(v) }} />
      <div className="absolute -top-1 h-4 w-px bg-rose-500" style={{ left: pctOf(mcrBps) }} title="MCR" />
      <div className="absolute -top-1 h-4 w-px bg-amber-500" style={{ left: pctOf(ccrBps) }} title="CCR" />
    </div>
  );
}
