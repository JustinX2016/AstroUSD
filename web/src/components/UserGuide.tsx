import { useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, Lightbulb } from "lucide-react";
import { useI18n } from "../lib/i18n";
import type { AppTab } from "../pages/OverviewPage";
import { Card, cx } from "./ui";

const STEP_IMAGES = [
  "/assets/guide-step-1-wallet.jpg",
  "/assets/guide-step-2-vault.jpg",
  "/assets/guide-step-3-earn.jpg",
  "/assets/guide-step-4-manage.jpg",
] as const;

export function UserGuide({
  variant = "interactive",
  initialStep = 0,
  onNavigate,
}: {
  variant?: "interactive" | "compact";
  initialStep?: number;
  onNavigate?: (tab: AppTab) => void;
}) {
  const { t, fmt } = useI18n();
  const g = t.guide;
  const [step, setStep] = useState<number>(() => Math.max(0, Math.min(3, initialStep)));
  const cur = g.steps[step]!;
  const img = STEP_IMAGES[step]!;

  if (variant === "compact") {
    return (
      <Card className="fade-up border-[#BFDBFE] bg-linear-to-br from-[#F4F8FF] via-white to-white p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {g.steps.map((s, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setStep(idx)}
                className={cx(
                  "rounded-lg border px-2.5 py-1 text-xs font-semibold transition",
                  idx === step
                    ? "border-[#0B63F6] bg-[#0B63F6] text-white shadow-2xs"
                    : "border-slate-200 bg-white text-slate-600 hover:border-[#93C5FD] hover:text-[#0B63F6]"
                )}
              >
                0{idx + 1} · {s.shortTitle}
              </button>
            ))}
          </div>
          <span className="num text-xs font-semibold text-[#0B63F6]">
            {fmt(g.stepOf, { n: step + 1, total: g.steps.length })}
          </span>
        </div>

        <div className="grid items-center gap-5 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <div className="relative overflow-hidden rounded-xl border border-[#DBEAFE] bg-white p-1.5 shadow-2xs">
              <img src={img} alt={cur.title} className="aspect-video w-full rounded-lg object-cover" />
              <span className="num absolute left-3 top-3 rounded-full bg-white/95 px-2.5 py-0.5 text-[11px] font-bold text-[#0B63F6] ring-1 ring-[#BFDBFE] backdrop-blur-xs">
                0{step + 1}
              </span>
            </div>
          </div>

          <div className="space-y-3 lg:col-span-7">
            <div>
              <h3 className="text-base font-bold text-slate-900">{cur.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 sm:text-sm">{cur.summary}</p>
            </div>
            <ol className="space-y-1.5">
              {cur.bullets.map((b, i) => (
                <li key={i} className="flex items-start gap-2 text-xs text-slate-700 sm:text-sm">
                  <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-[#0B63F6]" />
                  <span>{b}</span>
                </li>
              ))}
            </ol>
            <div className="flex items-start gap-2 rounded-xl border border-[#DBEAFE] bg-[#EFF6FF]/70 px-3 py-2 text-xs text-slate-700">
              <Lightbulb size={14} className="mt-0.5 shrink-0 text-[#0B63F6]" />
              <span>
                <b className="text-[#1D4ED8]">{g.proTipLabel}:</b> {cur.tip}
              </span>
            </div>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <div className="label text-[#0B63F6]">{g.eyebrow}</div>
          <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{g.title}</h2>
          <p className="mt-2 text-sm text-slate-600 sm:text-base">{g.subtitle}</p>
        </div>
        <span className="chip border-[#BFDBFE] bg-white px-3 py-1 text-xs text-[#1D4ED8]">
          {fmt(g.stepOf, { n: step + 1, total: g.steps.length })}
        </span>
      </div>

      {/* 4 Interactive Step Tabs */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {g.steps.map((s, idx) => {
          const active = idx === step;
          return (
            <button
              key={idx}
              type="button"
              onClick={() => setStep(idx)}
              className={cx(
                "flex items-center gap-2.5 rounded-2xl border px-3.5 py-3 text-left transition",
                active
                  ? "border-[#0B63F6] bg-white shadow-[0_10px_28px_-14px_rgba(11,99,246,0.35)] ring-2 ring-[#0B63F6]/15"
                  : "border-slate-200 bg-white/80 hover:border-[#93C5FD] hover:bg-white"
              )}
            >
              <span
                className={cx(
                  "num grid h-7 w-7 shrink-0 place-items-center rounded-lg text-xs font-bold",
                  active ? "bg-[#0B63F6] text-white" : "bg-[#EFF6FF] text-[#0B63F6]"
                )}
              >
                0{idx + 1}
              </span>
              <span className={cx("truncate text-xs font-semibold sm:text-sm", active ? "text-slate-900" : "text-slate-600")}>
                {s.shortTitle}
              </span>
            </button>
          );
        })}
      </div>

      {/* Main 2-Column Interactive Showcase */}
      <div className="overflow-hidden rounded-3xl border border-[#DBEAFE] bg-white p-5 shadow-[0_18px_46px_-22px_rgba(11,99,246,0.2)] sm:p-7">
        <div className="grid items-center gap-8 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <div className="relative overflow-hidden rounded-2xl border border-[#DBEAFE] bg-[#F4F8FF] p-2">
              <img
                src={img}
                alt={cur.title}
                className="aspect-video w-full rounded-xl border border-white object-cover"
              />
              <div className="num absolute left-4 top-4 rounded-full border border-[#BFDBFE] bg-white/95 px-3 py-1 text-xs font-bold text-[#0B63F6] shadow-xs">
                {fmt(g.stepOf, { n: step + 1, total: g.steps.length })}
              </div>
            </div>
          </div>

          <div className="flex flex-col justify-between space-y-5 lg:col-span-6">
            <div>
              <h3 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">{cur.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600 sm:text-base">{cur.summary}</p>
            </div>

            <ol className="space-y-2.5">
              {cur.bullets.map((b, i) => (
                <li
                  key={i}
                  className="flex items-start gap-3 rounded-xl border border-slate-200/80 bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-slate-700"
                >
                  <span className="num grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[#EFF6FF] text-xs font-bold text-[#0B63F6] ring-1 ring-[#BFDBFE]">
                    {i + 1}
                  </span>
                  <span>{b}</span>
                </li>
              ))}
            </ol>

            <div className="flex items-start gap-2.5 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-3 text-xs leading-relaxed text-slate-700 sm:text-sm">
              <Lightbulb size={16} className="mt-0.5 shrink-0 text-[#0B63F6]" />
              <div>
                <span className="font-bold text-[#1D4ED8]">{g.proTipLabel}: </span>
                {cur.tip}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={step === 0}
                  onClick={() => setStep((s) => Math.max(0, s - 1))}
                  className="btn-ghost !px-3.5 !py-2 text-xs"
                >
                  <ArrowLeft size={14} /> {g.prev}
                </button>
                <button
                  type="button"
                  disabled={step === g.steps.length - 1}
                  onClick={() => setStep((s) => Math.min(g.steps.length - 1, s + 1))}
                  className="btn-ghost !px-3.5 !py-2 text-xs"
                >
                  {g.next} <ArrowRight size={14} />
                </button>
              </div>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate(cur.targetTab)}
                  className="btn-primary !px-5 !py-2.5 text-sm"
                >
                  {cur.ctaLabel} <ArrowRight size={15} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 4-Card Thumbnail Overview Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {g.steps.map((s, idx) => {
          const active = idx === step;
          return (
            <button
              key={idx}
              type="button"
              onClick={() => setStep(idx)}
              className={cx(
                "group overflow-hidden rounded-2xl border bg-white text-left transition",
                active ? "border-[#0B63F6] ring-2 ring-[#0B63F6]/15" : "border-slate-200 hover:border-[#93C5FD]"
              )}
            >
              <div className="overflow-hidden bg-[#F4F8FF] p-1.5">
                <img
                  src={STEP_IMAGES[idx]}
                  alt={s.shortTitle}
                  className="aspect-video w-full rounded-lg object-cover transition group-hover:scale-[1.02]"
                />
              </div>
              <div className="px-3 py-2.5">
                <div className="num text-[11px] font-bold text-[#0B63F6]">0{idx + 1}</div>
                <div className="truncate text-xs font-semibold text-slate-900">{s.shortTitle}</div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
