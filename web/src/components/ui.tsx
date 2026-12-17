import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, HelpCircle, Info, X } from "lucide-react";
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
          "num mt-1 truncate text-xl font-bold tracking-tight sm:text-2xl",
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

export function MetricCard({
  label,
  value,
  sub,
  icon,
  badge,
  tone = "neutral",
  highlight = false,
  children,
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  icon?: ReactNode;
  badge?: ReactNode;
  tone?: "neutral" | "blue" | "ok" | "warn" | "danger";
  highlight?: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      className={cx(
        "card p-4 sm:p-5 transition",
        highlight &&
          "border-[#93C5FD] bg-linear-to-br from-[#EFF6FF] via-white to-[#F4F8FF] shadow-[0_14px_34px_-16px_rgba(11,99,246,0.22)]",
        tone === "danger" && !highlight && "border-rose-200 bg-rose-50/40"
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="label">{label}</div>
        {badge ? (
          badge
        ) : icon ? (
          <span
            className={cx(
              "grid h-7 w-7 shrink-0 place-items-center rounded-lg border",
              highlight || tone === "blue"
                ? "border-[#BFDBFE] bg-[#EFF6FF] text-[#0B63F6]"
                : tone === "ok"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : tone === "warn"
                    ? "border-amber-200 bg-amber-50 text-amber-700"
                    : tone === "danger"
                      ? "border-rose-200 bg-rose-50 text-rose-600"
                      : "border-slate-200 bg-slate-50 text-slate-500"
            )}
          >
            {icon}
          </span>
        ) : null}
      </div>
      <div
        className={cx(
          "num mt-2 truncate text-2xl font-extrabold tracking-tight sm:text-3xl",
          tone === "ok" && "text-emerald-700",
          tone === "blue" && "text-[#0B63F6]",
          tone === "warn" && "text-amber-700",
          tone === "danger" && "text-rose-600",
          tone === "neutral" && "text-slate-900"
        )}
      >
        {value}
      </div>
      {sub && <div className="mt-1 truncate text-xs font-medium text-slate-500">{sub}</div>}
      {children}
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

export function InfoTip({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <span
      ref={ref}
      className="relative inline-flex items-center align-middle"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        aria-label={text}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((x) => !x);
        }}
        onBlur={(e) => {
          if (!ref.current?.contains(e.relatedTarget as Node | null)) setOpen(false);
        }}
        className="inline-flex h-4 w-4 items-center justify-center rounded-full text-slate-400 transition hover:bg-[#EFF6FF] hover:text-[#0B63F6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B63F6]/30"
      >
        <HelpCircle size={13} />
      </button>
      {open && (
        <span
          role="tooltip"
          className="fade-up absolute bottom-full left-1/2 z-50 mb-2 w-64 -translate-x-1/2 rounded-xl border border-[#BFDBFE] bg-white p-2.5 text-left text-xs font-normal leading-relaxed text-slate-700 shadow-lg"
        >
          {text}
        </span>
      )}
    </span>
  );
}

export function PageIntro({
  badge,
  title,
  subtitle,
  steps,
  right,
}: {
  badge?: string;
  title: string;
  subtitle: string;
  steps?: [string, string, string];
  right?: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-[#DBEAFE] bg-linear-to-r from-[#F4F8FF] via-white to-[#F4F8FF]/60 p-5 shadow-2xs">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-2xl">
          {badge && (
            <div className="mb-1.5 inline-flex items-center gap-1.5 rounded-full border border-[#BFDBFE] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#1D4ED8]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#0B63F6]" />
              {badge}
            </div>
          )}
          <h1 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">{title}</h1>
          <p className="mt-1 text-sm text-slate-600">{subtitle}</p>
        </div>
        {right ? (
          <div className="shrink-0">{right}</div>
        ) : steps ? (
          <ol className="grid gap-2 sm:grid-cols-3 lg:max-w-xl">
            {steps.map((step, i) => (
              <li
                key={i}
                className="flex items-start gap-2 rounded-xl border border-[#DBEAFE]/90 bg-white/90 px-3 py-2 text-xs text-slate-700 shadow-2xs"
              >
                <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[#EFF6FF] text-[11px] font-bold text-[#0B63F6] ring-1 ring-[#BFDBFE]">
                  {i + 1}
                </span>
                <span className="leading-snug">{step}</span>
              </li>
            ))}
          </ol>
        ) : null}
      </div>
    </div>
  );
}

export function AmountInput({
  value,
  onChange,
  symbol,
  icon,
  balance,
  onMax,
  tip,
  usdHint,
  quickPcts = [25, 50, 75],
  onQuickPct,
  placeholder = "0.00",
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  symbol: string;
  icon?: ReactNode;
  balance?: string;
  onMax?: () => void;
  tip?: string;
  usdHint?: string;
  quickPcts?: number[];
  onQuickPct?: (pct: number) => void;
  placeholder?: string;
  label?: string;
}) {
  const { t } = useI18n();
  return (
    <div>
      {(label || balance !== undefined) && (
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="label inline-flex items-center gap-1.5">
            {label}
            {tip && <InfoTip text={tip} />}
          </span>
          {balance !== undefined && (
            <span className="text-slate-500">
              {t.common.balance} <span className="num font-medium text-slate-800">{balance}</span>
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
      {(usdHint || onQuickPct || onMax) && (
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="num text-slate-500">{usdHint ?? ""}</span>
          {(onQuickPct || onMax) && (
            <div className="ml-auto flex items-center gap-1">
              {onQuickPct &&
                quickPcts.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => onQuickPct(p)}
                    className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 transition hover:border-[#BFDBFE] hover:bg-[#EFF6FF] hover:text-[#0B63F6]"
                  >
                    {p}%
                  </button>
                ))}
              {onMax && (
                <button
                  type="button"
                  onClick={onMax}
                  className="rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] font-bold text-[#0B63F6] hover:bg-[#DBEAFE]"
                >
                  MAX
                </button>
              )}
            </div>
          )}
        </div>
      )}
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
  tip,
  tone,
}: {
  k: ReactNode;
  v: ReactNode;
  tip?: string;
  tone?: "ok" | "warn" | "danger" | "mint" | "blue";
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-1.5 text-sm">
      <span className="inline-flex items-center gap-1.5 text-slate-500">
        {k}
        {tip && <InfoTip text={tip} />}
      </span>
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
  if (symbol === "aUSD") {
    return (
      <img
        src="/ausd.svg"
        alt="aUSD"
        style={{ width: size, height: size }}
        className="shrink-0 rounded-md"
      />
    );
  }
  const glyph = symbol === "wETH" ? "Ξ" : symbol === "GNOT" ? "G" : symbol === "ibcUSDC" ? "$" : symbol[0];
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

/** Horizontal safety meter with minimum & safe thresholds + plain-language status pill. */
export function HealthMeter({
  icrBps,
  mcrBps,
  ccrBps,
  minLabel,
  safeLabel,
  statusLabel,
}: {
  icrBps: bigint;
  mcrBps: number;
  ccrBps: number;
  minLabel?: string;
  safeLabel?: string;
  statusLabel?: string;
}) {
  const max = 40000;
  const v = Math.min(Number(icrBps > BigInt(max) ? BigInt(max) : icrBps), max);
  const pctOf = (x: number) => `${(Math.min(x, max) / max) * 100}%`;
  const level = icrBps < BigInt(mcrBps) ? "danger" : icrBps < BigInt(ccrBps) ? "warn" : "ok";
  const tone = level === "danger" ? "bg-rose-500" : level === "warn" ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div>
      <div className="relative h-2 w-full rounded-full bg-slate-200">
        <div className={cx("absolute inset-y-0 left-0 rounded-full transition-all", tone)} style={{ width: pctOf(v) }} />
        <div className="absolute -top-1 h-4 w-px bg-rose-500" style={{ left: pctOf(mcrBps) }} title={minLabel ?? "Min"} />
        <div className="absolute -top-1 h-4 w-px bg-amber-500" style={{ left: pctOf(ccrBps) }} title={safeLabel ?? "Safe"} />
      </div>
      {(minLabel || safeLabel || statusLabel) && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <div className="flex flex-wrap items-center gap-3">
            {minLabel && (
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-0.5 bg-rose-500" />
                {minLabel}
              </span>
            )}
            {safeLabel && (
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-0.5 bg-amber-500" />
                {safeLabel}
              </span>
            )}
          </div>
          {statusLabel && (
            <span
              className={cx(
                "rounded-full border px-2 py-0.5 font-semibold",
                level === "ok" && "border-emerald-200 bg-emerald-50 text-emerald-700",
                level === "warn" && "border-amber-200 bg-amber-50 text-amber-800",
                level === "danger" && "border-rose-200 bg-rose-50 text-rose-700"
              )}
            >
              {statusLabel}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
