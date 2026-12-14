import { useEffect, useState } from "react";
import { buildGnokeyCli, type TxManifest } from "@ausd/sdk";
import { AlertTriangle, ChevronDown, Copy, Loader2, PenLine, Terminal, Wallet, X } from "lucide-react";
import { useApp } from "../lib/store";
import { useI18n } from "../lib/i18n";
import { Badge, cx } from "./ui";
import { shortAddr } from "../lib/format";

export function TxModal() {
  const { pending, closeRequest, confirm, client, caller, wallet, connect, net } = useApp();
  const { t, fmt } = useI18n();
  const [manifest, setManifest] = useState<TxManifest | null>(null);
  const [buildErr, setBuildErr] = useState<string | null>(null);
  const [submitErr, setSubmitErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showTech, setShowTech] = useState(false);
  const [showCli, setShowCli] = useState(false);

  useEffect(() => {
    setManifest(null);
    setBuildErr(null);
    setSubmitErr(null);
    setShowTech(false);
    setShowCli(false);
    if (!pending) return;
    let cancelled = false;
    (async () => {
      try {
        if (!caller) throw new Error(t.txModal.connectError);
        let packed = "";
        if (pending.feedId) {
          try {
            packed = await client.oracle.fetchPackedObs(pending.feedId, { maxAgeSec: 120 });
          } catch (e) {
            throw new Error(fmt(t.txModal.pullError, { feedId: pending.feedId, msg: (e as Error).message }));
          }
        }
        const m = pending.build(caller, packed);
        if (!cancelled) setManifest(m);
      } catch (e) {
        if (!cancelled) setBuildErr((e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pending, client, caller, t.txModal, fmt]);

  if (!pending) return null;

  const onConfirm = async () => {
    if (!manifest) return;
    setBusy(true);
    setSubmitErr(null);
    try {
      await confirm(manifest);
    } catch (e) {
      setSubmitErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remoteRpc = net.rpcUrl.startsWith("http")
    ? net.rpcUrl
    : net.rpcUrls?.find((u) => u.startsWith("http")) ?? net.rpcUrl;
  const cli = manifest ? buildGnokeyCli(manifest, net.chainId, remoteRpc) : "";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-0 backdrop-blur-xs sm:items-center sm:p-6"
      onClick={closeRequest}
    >
      <div
        className="card fade-up max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-b-none sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 p-5">
          <div>
            <div className="flex items-center gap-2">
              <PenLine size={16} className="text-[#0B63F6]" />
              <h3 className="text-lg font-semibold text-slate-900">{pending.title}</h3>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <Badge tone="info">{t.txModal.onePopup}</Badge>
              {manifest && (
                <Badge tone="muted">
                  {manifest.messages.length > 1
                    ? fmt(t.txModal.messagePlural, { count: manifest.messages.length })
                    : t.txModal.messageSingular}{" "}
                  · {t.txModal.atomic}
                </Badge>
              )}
              <Badge tone="ok">{net.chainId}</Badge>
            </div>
          </div>
          <button onClick={closeRequest} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <X size={18} />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {pending.summary.length > 0 && (
            <div className="grid grid-cols-2 gap-x-6 gap-y-2.5 rounded-xl border border-[#DBEAFE] bg-[#F4F8FF] p-4 sm:grid-cols-3">
              {pending.summary.map((s) => (
                <div key={s.label}>
                  <div className="label">{s.label}</div>
                  <div className="num mt-0.5 text-sm font-semibold text-slate-900">{s.value}</div>
                </div>
              ))}
            </div>
          )}

          {!manifest && !buildErr && (
            <div className="flex items-center gap-2 text-sm text-slate-600">
              <Loader2 size={16} className="animate-spin text-[#0B63F6]" /> {t.txModal.buildingManifest}
              {pending.feedId ? ` · ${fmt(t.txModal.fetchingBundle, { feedId: pending.feedId })}` : ""}…
            </div>
          )}
          {buildErr && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
              <AlertTriangle size={16} className="mt-0.5 shrink-0 text-rose-600" />
              <div className="flex-1">
                {buildErr}
                {!wallet && (
                  <button className="btn-primary mt-2.5 w-full" onClick={() => connect().catch((e: Error) => setBuildErr(e.message))}>
                    <Wallet size={15} /> {t.common.connectAdenaWallet}
                  </button>
                )}
              </div>
            </div>
          )}

          {manifest && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="label">{t.txModal.stepsTitle}</span>
                <span className="num text-xs text-slate-500">
                  {t.txModal.networkFeeLabel}: ≤ {(manifest.gasFee / 1_000_000).toFixed(2)} GNOT
                </span>
              </div>
              <ol className="space-y-2">
                {manifest.messages.map((m, i) => {
                  const labels = t.txModal.stepLabels as Record<string, string>;
                  const friendly = labels[m.value.func] ?? fmt(t.txModal.stepFallback, { func: m.value.func });
                  return (
                    <li key={i} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-800">
                      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-md bg-[#0B63F6] text-[11px] font-bold text-white">
                        {i + 1}
                      </span>
                      <span className="flex-1 font-medium">{friendly}</span>
                      {m.value.send && <Badge tone="warn">{m.value.send}</Badge>}
                    </li>
                  );
                })}
              </ol>

              <button
                type="button"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition hover:text-[#0B63F6]"
                onClick={() => setShowTech((x) => !x)}
              >
                <ChevronDown size={13} className={cx("transition-transform", showTech && "rotate-180")} />
                {showTech ? t.txModal.hideTechnical : t.txModal.showTechnical}
              </button>

              {showTech && (
                <div className="fade-up space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="label">{t.txModal.adenaManifest}</span>
                    <span className="num">
                      gas {manifest.gasWanted.toLocaleString()} · fee {manifest.gasFee.toLocaleString()} ugnot
                    </span>
                  </div>
                  <ol className="space-y-2">
                    {manifest.messages.map((m, i) => (
                      <li key={i} className="rounded-xl border border-slate-200 bg-white p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="grid h-5 w-5 place-items-center rounded-md bg-[#0B63F6] text-[11px] font-bold text-white">{i + 1}</span>
                          <span className="num text-xs font-semibold text-[#1D4ED8]">{m.value.func}</span>
                          <span className="num truncate text-[11px] text-slate-500">{m.value.pkg_path}</span>
                          {m.value.send && <Badge tone="warn">send {m.value.send}</Badge>}
                        </div>
                        {m.value.args.length > 0 && (
                          <div className="num mt-2 flex flex-wrap gap-1.5 text-[11px]">
                            {m.value.args.map((a, j) => (
                              <span
                                key={j}
                                className="max-w-full truncate rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-slate-700"
                                title={a}
                              >
                                {a.length > 46 ? `${a.slice(0, 22)}…${a.slice(-12)}` : a || '""'}
                              </span>
                            ))}
                          </div>
                        )}
                      </li>
                    ))}
                  </ol>
                  <div className="text-xs text-slate-500">
                    {t.txModal.signer} <span className="num font-medium text-slate-800">{shortAddr(manifest.messages[0]?.value.caller ?? "")}</span> ·{" "}
                    {t.txModal.memo} “{manifest.memo}”
                  </div>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B63F6] hover:text-[#1D4ED8]"
                    onClick={() => setShowCli((x) => !x)}
                  >
                    <Terminal size={13} /> {showCli ? t.txModal.hideCli : t.txModal.showCli} gnokey CLI
                  </button>
                  {showCli && (
                    <div className="relative">
                      <pre className="num max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-xl border border-[#DBEAFE] bg-[#F4F8FF] p-3 text-[11px] text-slate-800">
                        {cli}
                      </pre>
                      <button
                        type="button"
                        className="absolute right-2 top-2 rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:text-[#0B63F6]"
                        onClick={() => navigator.clipboard?.writeText(cli)}
                      >
                        <Copy size={13} />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {submitErr && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
              <AlertTriangle size={16} className="mt-0.5 shrink-0 text-rose-600" />
              <span className="num break-all">{submitErr}</span>
            </div>
          )}
        </div>

        <div className="flex gap-3 border-t border-slate-200 bg-slate-50/50 p-5">
          <button className="btn-ghost flex-1" onClick={closeRequest}>
            {t.common.cancel}
          </button>
          <button className={cx("btn-primary flex-[2]")} disabled={!manifest || busy} onClick={onConfirm}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : <PenLine size={16} />}
            {t.txModal.signWithAdena}
          </button>
        </div>
      </div>
    </div>
  );
}
