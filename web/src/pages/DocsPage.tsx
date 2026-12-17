import { useState } from "react";
import {
  BookOpen,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Layers,
  Scale,
  ShieldCheck,
  Sliders,
  Terminal,
} from "lucide-react";
import { ONYX_NAMESPACE, MAINNET_NAMESPACE } from "@ausd/sdk";
import { useI18n } from "../lib/i18n";
import { Badge, Note, cx } from "../components/ui";
import { UserGuide } from "../components/UserGuide";

const SECTION_ICONS = {
  guide: BookOpen,
  overview: BookOpen,
  architecture: Layers,
  mechanics: Sliders,
  security: ShieldCheck,
  risk: Scale,
  quickstart: Terminal,
} as const;

const DAG_PKGS = [
  { level: "Level 0", pkg: "r/<ns>/astrooracle/{oracle_v2,por_v2}" },
  { level: "Level 1", pkg: "p/ausd/fp" },
  { level: "Level 1", pkg: "p/ausd/types" },
  { level: "Level 1", pkg: "p/ausd/math" },
  { level: "Level 2", pkg: "r/ausd/ausd" },
  { level: "Level 2", pkg: "r/ausd/oracle_adapter" },
  { level: "Level 2", pkg: "r/ausd/por_guard" },
  { level: "Level 2", pkg: "r/ausd/mock_bridged/*" },
  { level: "Level 3", pkg: "r/ausd/stability_pool" },
  { level: "Level 4", pkg: "r/ausd/cdp_engine" },
  { level: "Level 4", pkg: "r/ausd/psm" },
] as const;

const RISK_VALUES: [string, string, string][] = [
  ["GNOT/USD (8 dec)", "ETH/USD (8 dec)", "USDC/USD (8 dec)"],
  ["None (Native L1)", "WETH_BRIDGE >= 100%", "IBCUSDC_BRIDGE >= 100%"],
  ["150% / 180% / 115%", "125% / 150% / 110%", "Depeg Guard >= $0.985"],
  ["2 / 0.5 aUSDb (Beta) · 100 / 10 (Onyx)", "100 / 10 aUSD", "Fee 0.10% In / 0.10% Out"],
  ["5.0% / 0.5%", "4.5% / 0.5%", "N/A"],
  ["0.50%–50% / 7d", "0.50%–50% / 7d", "N/A"],
  ["500,000 aUSD", "500,000 aUSD", "min(250k, 25% supply)"],
];

const SDK_SNIPPET = `import { AUSDClient, executeManifest, parseUnits } from "@ausd/sdk";

const client = AUSDClient.forMainnet();

// 1-Popup Atomic Flow: fetch fresh M-of-N AstroOracle bundle + OpenVaultUgnot
const manifest = await client.withFreshPrice("GNOT/USD", (packedObs) =>
  client.buildOpenVaultUgnot({
    caller: userAddress,
    collateralUgnot: parseUnits("2000", 6), // 2,000 GNOT
    mintAusd: parseUnits("30", 6),          // 30 aUSDb
    annualRateBps: 450,                     // 4.50% APR
    packedObs,
  })
);

await executeManifest(window.adena!, manifest, {
  expectedChainId: "gnoland-1",
  expectedCaller: userAddress,
});`;

const CLI_SNIPPET = `# 1. Verify all 4 stacks (Gno + Go CGO=0 + TS SDK + Web)
.\\scripts\\test-all.ps1

# 2. Mainnet (gnoland-1): stage, deploy & bootstrap 9 core astrousd_beta packages
.\\scripts\\deploy-mainnet.ps1 -StageOnly
.\\scripts\\deploy-mainnet.ps1 -KeyName deployer -Bootstrap

# 3. Onyx Testnet (onyx-1): stage, deploy & bootstrap ausd_v3 + mocks
.\\scripts\\deploy-onyx.ps1 -StageOnly
.\\scripts\\deploy-onyx.ps1 -KeyName deployer -Bootstrap`;

export function DocsPage() {
  const { t } = useI18n();
  const d = t.docs;
  const [active, setActive] = useState<string>("guide");

  const jump = (id: string) => {
    setActive(id);
    document.getElementById(`doc-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:py-10">
      {/* Header banner */}
      <div className="mb-8 rounded-3xl border border-[#DBEAFE] bg-linear-to-r from-[#F4F8FF] via-white to-[#EFF6FF] p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="info">{d.bannerBadge}</Badge>
          <Badge tone="muted">v1.0-MVP-Spec</Badge>
          <Badge tone="ok">onyx-1 &amp; gnoland-1</Badge>
        </div>
        <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">{d.title}</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600 sm:text-base">{d.subtitle}</p>
      </div>

      <div className="grid gap-8 lg:grid-cols-12">
        {/* Sticky left navigation */}
        <aside className="lg:col-span-3">
          <div className="sticky top-20 rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
            <div className="label px-3 pb-2 pt-1 text-[#0B63F6]">{d.contents}</div>
            <nav className="space-y-1">
              {d.sections.map((s) => {
                const I = SECTION_ICONS[s.id];
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => jump(s.id)}
                    className={cx(
                      "flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium transition",
                      active === s.id
                        ? "bg-[#EFF6FF] font-semibold text-[#0B63F6] ring-1 ring-[#DBEAFE]"
                        : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                    )}
                  >
                    <I size={15} className="shrink-0" />
                    <span className="truncate">{s.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="mt-4 rounded-xl border border-[#DBEAFE] bg-[#F4F8FF] p-3 text-xs text-slate-600">
              <div className="font-semibold text-slate-900">{d.sourceSpecs}</div>
              <div className="num mt-1 space-y-0.5 text-[11px] text-[#1D4ED8]">
                <div>docs/TECHNICAL_SPEC.md</div>
                <div>docs/RISK_AND_TOKENOMICS.md</div>
                <div>docs/SECURITY_AUDIT_CHECKLIST.md</div>
                <div>docs/PLATFORM_WHITEPAPER.md</div>
              </div>
            </div>
          </div>
        </aside>

        {/* Main documentation body */}
        <article className="space-y-10 lg:col-span-9">
          {/* 0. Illustrated Step-by-Step User Guide */}
          <DocSection id="guide" eyebrow={d.sections[0].eyebrow} title={d.sections[0].title}>
            <UserGuide variant="interactive" />
          </DocSection>

          {/* 1. Overview & Problems */}
          <DocSection id="overview" eyebrow={d.sections[1].eyebrow} title={d.sections[1].title}>
            <p className="text-sm leading-relaxed text-slate-600 sm:text-base">{d.s1Body}</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {d.s1Cards.map((c) => (
                <div key={c.title} className="rounded-xl border border-slate-200 bg-[#F4F8FF]/60 p-4">
                  <div className="text-sm font-bold text-slate-900">{c.title}</div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">{c.desc}</p>
                </div>
              ))}
            </div>
          </DocSection>

          {/* 2. Architecture & DAG */}
          <DocSection id="architecture" eyebrow={d.sections[2].eyebrow} title={d.sections[2].title}>
            <div className="overflow-hidden rounded-2xl border border-[#DBEAFE] bg-[#F4F8FF] p-2">
              <img src="/assets/ausd-architecture.jpg" alt={d.s2ImgAlt} className="w-full rounded-xl" />
            </div>
            <p className="mt-4 text-sm leading-relaxed text-slate-600">{d.s2Body}</p>
            <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[600px] text-left text-xs sm:text-sm">
                <thead className="bg-[#F4F8FF] text-slate-700">
                  <tr>
                    <th className="px-3.5 py-2.5 font-semibold">{d.s2TableLevel}</th>
                    <th className="px-3.5 py-2.5 font-semibold">{d.s2TablePkg}</th>
                    <th className="px-3.5 py-2.5 font-semibold">{d.s2TableResp}</th>
                  </tr>
                </thead>
                <tbody>
                  {DAG_PKGS.map((r, idx) => (
                    <tr key={r.pkg} className="border-t border-slate-100">
                      <td className="whitespace-nowrap px-3.5 py-2.5 font-semibold text-[#0B63F6]">{r.level}</td>
                      <td className="num whitespace-nowrap px-3.5 py-2.5 font-medium text-slate-900">{r.pkg}</td>
                      <td className="px-3.5 py-2.5 text-slate-600">{d.dagRoles[idx]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </DocSection>

          {/* 3. Protocol Mechanics */}
          <DocSection id="mechanics" eyebrow={d.sections[3].eyebrow} title={d.sections[3].title}>
            <div className="space-y-4 text-sm leading-relaxed text-slate-600">
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <h3 className="font-bold text-slate-900">{d.s3RoundingTitle}</h3>
                <p className="mt-1">{d.s3RoundingBody}</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <h3 className="font-bold text-slate-900">{d.s3QueueTitle}</h3>
                  <p className="mt-1">{d.s3QueueBody}</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <h3 className="font-bold text-slate-900">{d.s3SpTitle}</h3>
                  <p className="mt-1">{d.s3SpBody}</p>
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <h3 className="font-bold text-slate-900">{d.s3PsmTitle}</h3>
                <p className="mt-1">{d.s3PsmBody}</p>
              </div>
            </div>
          </DocSection>

          {/* 4. Security Model & Audit Log */}
          <DocSection id="security" eyebrow={d.sections[4].eyebrow} title={d.sections[4].title}>
            <div className="overflow-hidden rounded-2xl border border-[#DBEAFE] bg-[#F4F8FF] p-2">
              <img src="/assets/ausd-por-shield.jpg" alt={d.s4ImgAlt} className="w-full rounded-xl" />
            </div>
            <div className="mt-4">
              <Note>
                <b>{d.s4NoteTitle}</b> {d.s4NoteBody}
              </Note>
            </div>

            <h3 className="mt-6 text-base font-bold text-slate-900">{d.s4InvariantsTitle}</h3>
            <ol className="mt-2.5 grid gap-2 text-xs text-slate-700 sm:grid-cols-2 sm:text-sm">
              {d.s4Invariants.map((inv) => (
                <li key={inv} className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-600" />
                  <span>{inv}</span>
                </li>
              ))}
            </ol>

            <details className="mt-6 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
              <summary className="flex cursor-pointer select-none flex-wrap items-center justify-between gap-2 text-sm font-bold text-slate-900">
                <span>{d.s4AuditTitle}</span>
                <Badge tone="ok">{d.auditFixes.length} / {d.auditFixes.length} Verified</Badge>
              </summary>
              <div className="mt-3 space-y-2.5">
                {d.auditFixes.map((fix) => (
                  <div key={fix.title} className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={fix.severity === "CRITICAL" ? "danger" : fix.severity === "HIGH" ? "warn" : "info"}>
                        {fix.severity}
                      </Badge>
                      <span className="num text-xs font-semibold text-[#0B63F6]">{fix.ref}</span>
                      <span className="text-sm font-bold text-slate-900">{fix.title}</span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600 sm:text-sm">{fix.detail}</p>
                  </div>
                ))}
              </div>
            </details>
          </DocSection>

          {/* 5. Risk Parameters & Real-Yield Tokenomics */}
          <DocSection id="risk" eyebrow={d.sections[5].eyebrow} title={d.sections[5].title}>
            <div className="overflow-hidden rounded-2xl border border-[#DBEAFE] bg-[#F4F8FF] p-2">
              <img src="/assets/ausd-peg-flywheel.jpg" alt={d.s5ImgAlt} className="w-full rounded-xl" />
            </div>
            <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[600px] text-left text-xs sm:text-sm">
                <thead className="bg-[#F4F8FF] text-slate-700">
                  <tr>
                    <th className="px-3.5 py-2.5 font-semibold">{d.s5TableParam}</th>
                    <th className="px-3.5 py-2.5 font-semibold">{d.s5TableUgnot}</th>
                    <th className="px-3.5 py-2.5 font-semibold">{d.s5TableWeth}</th>
                    <th className="px-3.5 py-2.5 font-semibold">{d.s5TablePsm}</th>
                  </tr>
                </thead>
                <tbody className="num">
                  {RISK_VALUES.map(([a, b, c], idx) => (
                    <tr key={idx} className="border-t border-slate-100">
                      <td className="font-sans px-3.5 py-2.5 font-semibold text-slate-900">{d.s5Params[idx]}</td>
                      <td className="px-3.5 py-2.5 text-slate-700">{a}</td>
                      <td className="px-3.5 py-2.5 text-slate-700">{b}</td>
                      <td className="px-3.5 py-2.5 text-slate-700">{c}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </DocSection>

          {/* 6. Onyx Paths & Quickstart */}
          <DocSection id="quickstart" eyebrow={d.sections[6].eyebrow} title={d.sections[6].title}>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[560px] text-left text-xs">
                <thead className="bg-[#F4F8FF] text-slate-700">
                  <tr>
                    <th className="px-3.5 py-2.5 font-semibold">{d.s6TableRealm}</th>
                    <th className="px-3.5 py-2.5 font-semibold">{d.s6TableOnyx}</th>
                    <th className="px-3.5 py-2.5 font-semibold">{d.s6TableMainnet}</th>
                  </tr>
                </thead>
                <tbody className="num text-slate-700">
                  {[
                    ["oracle_v2", `gno.land/r/${ONYX_NAMESPACE}/astrooracle/oracle_v2`, `gno.land/r/${MAINNET_NAMESPACE}/astrooracle/oracle_v2`],
                    ["por_v2", `gno.land/r/${ONYX_NAMESPACE}/astrooracle/por_v2`, `gno.land/r/${MAINNET_NAMESPACE}/astrooracle/por_v2`],
                    ["ausd", `gno.land/r/${ONYX_NAMESPACE}/ausd_v3/ausd`, `gno.land/r/${MAINNET_NAMESPACE}/astrousd_beta/ausd`],
                    ["cdp_engine", `gno.land/r/${ONYX_NAMESPACE}/ausd_v3/cdp_engine`, `gno.land/r/${MAINNET_NAMESPACE}/astrousd_beta/cdp_engine`],
                    ["stability_pool", `gno.land/r/${ONYX_NAMESPACE}/ausd_v3/stability_pool`, `gno.land/r/${MAINNET_NAMESPACE}/astrousd_beta/stability_pool`],
                    ["psm", `gno.land/r/${ONYX_NAMESPACE}/ausd_v3/psm`, `gno.land/r/${MAINNET_NAMESPACE}/astrousd_beta/psm`],
                  ].map(([name, onyx, main]) => (
                    <tr key={name} className="border-t border-slate-100">
                      <td className="px-3.5 py-2 font-semibold text-[#0B63F6]">{name}</td>
                      <td className="px-3.5 py-2">{onyx}</td>
                      <td className="px-3.5 py-2">{main}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-5 space-y-4">
              <CodeBlock title={d.s6SdkTitle} code={SDK_SNIPPET} />
              <CodeBlock title={d.s6CliTitle} code={CLI_SNIPPET} />
            </div>
          </DocSection>
        </article>
      </div>
    </div>
  );
}

function DocSection({
  id,
  eyebrow,
  title,
  children,
}: {
  id: string;
  eyebrow: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section id={`doc-${id}`} className="scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-7">
      <div className="label text-[#0B63F6]">{eyebrow}</div>
      <h2 className="mt-1 mb-4 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">{title}</h2>
      {children}
    </section>
  );
}

function CodeBlock({ title, code }: { title: string; code: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  return (
    <div className="overflow-hidden rounded-xl border border-[#DBEAFE] bg-[#F4F8FF]">
      <div className="flex items-center justify-between border-b border-[#DBEAFE] bg-white/80 px-4 py-2">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
          <Code2 size={14} className="text-[#0B63F6]" /> {title}
        </span>
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:border-[#BFDBFE] hover:text-[#0B63F6]"
        >
          {copied ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
          {copied ? t.common.copied : t.common.copy}
        </button>
      </div>
      <pre className="num overflow-x-auto p-4 text-xs leading-relaxed text-slate-800">{code}</pre>
    </div>
  );
}
