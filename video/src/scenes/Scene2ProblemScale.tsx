import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { CameraRig } from "../components/CameraRig";
import { CountUp, LightSheen, RevealLine, SceneEnvelope } from "../components/MotionEffects";
import { CINEMA_EASE, COLORS, FONTS, HERO_SPRING } from "../design";
import { TRANSITION_FRAMES } from "../timeline.generated";

const PROBLEMS = [
  {
    code: "01",
    title: "Single-L1 Reflexivity",
    desc: "GNOT-only CDPs risk death spirals during steep native market drawdowns.",
  },
  {
    code: "02",
    title: "Bridge Hack Contagion",
    desc: "Shared collateral pools let one compromised bridge asset drain the entire protocol.",
  },
  {
    code: "03",
    title: "Uncapped USDC Depeg Risk",
    desc: "Unlimited PSM minting imports centralized bank & stablecoin depeg contagion.",
  },
  {
    code: "04",
    title: "Manual Rate & SP Precision",
    desc: "Borrowers get redeemed without auto-delegates; naive O(1) error math causes drift.",
  },
];

const METRICS = [
  {
    label: "DETERMINISTIC ON-CHAIN",
    value: 11,
    decimals: 0,
    suffix: " Pkgs",
    sub: "Live on onyx-1 · 3/3 CheckInvariants() PASS",
    accent: COLORS.brandTint,
    bg: COLORS.brandSoft,
    border: "rgba(96, 165, 250, 0.45)",
  },
  {
    label: "ADVERSARIAL FUZZING",
    value: 4.45,
    decimals: 2,
    suffix: "M+",
    sub: "Go fuzz runs · 0 panics · 192-bit SP parity",
    accent: COLORS.violet,
    bg: COLORS.violetSoft,
    border: "rgba(167, 139, 250, 0.45)",
  },
  {
    label: "LIVE POR BACKING",
    value: 100.8,
    decimals: 1,
    suffix: "%+",
    sub: "WETH 100.8% & ibcUSDC 101.0% · 3-of-4 Ed25519",
    accent: COLORS.longTint,
    bg: COLORS.longSoft,
    border: "rgba(52, 211, 153, 0.45)",
  },
  {
    label: "REAL YIELD FLYWHEEL",
    value: 75,
    decimals: 0,
    suffix: "% SP",
    sub: "Zero inflation · Powers AstroPerp, GnoSwap, AstroLock",
    accent: COLORS.cyan,
    bg: COLORS.cyanSoft,
    border: "rgba(34, 211, 238, 0.45)",
  },
];

export const Scene2ProblemScale: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const leftSpring = spring({ frame: Math.max(0, frame - 10), fps, config: HERO_SPRING });
  const beamProg = interpolate(frame, [46, 94], [0, 1], {
    easing: CINEMA_EASE,
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <SceneEnvelope transitionFrames={TRANSITION_FRAMES}>
      <CameraRig driftAmp={2.2}>
        <div
          style={{
            position: "absolute",
            inset: 0,
            padding: "86px 72px 168px 72px",
            display: "flex",
            flexDirection: "column",
            gap: 22,
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <RevealLine delay={4} distance={20}>
              <span
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: 13.5,
                  fontWeight: 700,
                  letterSpacing: "0.14em",
                  color: COLORS.cyan,
                }}
              >
                THE CHALLENGE &amp; ECOSYSTEM SCALE
              </span>
            </RevealLine>
            <RevealLine delay={10} distance={42}>
              <h2
                style={{
                  margin: 0,
                  fontFamily: FONTS.display,
                  fontSize: 52,
                  fontWeight: 800,
                  letterSpacing: "-0.03em",
                  color: COLORS.textPrimary,
                }}
              >
                Built to Anchor{" "}
                <span
                  style={{
                    background: `linear-gradient(90deg, ${COLORS.brandTint}, ${COLORS.cyan})`,
                    WebkitBackgroundClip: "text",
                    WebkitTextFillColor: "transparent",
                  }}
                >
                  Gno.land DeFi.
                </span>
              </h2>
            </RevealLine>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "0.95fr 56px 1.15fr",
              gap: 14,
              alignItems: "stretch",
              flex: 1,
              minHeight: 0,
            }}
          >
            {/* Left: 4 Stablecoin Risks Solved */}
            <div
              style={{
                borderRadius: 16,
                background: "rgba(12, 14, 20, 0.90)",
                border: "1px solid rgba(239, 68, 68, 0.30)",
                padding: "20px 24px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                opacity: leftSpring,
                transform: `translate3d(0, ${interpolate(leftSpring, [0, 1], [30, 0]).toFixed(2)}px, 0)`,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontFamily: FONTS.display, fontSize: 23, fontWeight: 700, color: COLORS.textPrimary }}>
                  Stablecoin Failures Solved
                </span>
                <span
                  style={{
                    padding: "4px 10px",
                    borderRadius: 999,
                    background: COLORS.shortSoft,
                    border: "1px solid rgba(239,68,68,0.45)",
                    fontFamily: FONTS.mono,
                    fontSize: 11,
                    fontWeight: 700,
                    color: COLORS.shortTint,
                  }}
                >
                  ELIMINATED
                </span>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {PROBLEMS.map((p, idx) => {
                  const sp = spring({ frame: Math.max(0, frame - (18 + idx * 10)), fps, config: HERO_SPRING });
                  return (
                    <div
                      key={p.code}
                      style={{
                        opacity: sp,
                        transform: `translate3d(${interpolate(sp, [0, 1], [-18, 0]).toFixed(2)}px, 0, 0)`,
                        padding: "11px 14px",
                        borderRadius: 11,
                        background: "rgba(239, 68, 68, 0.06)",
                        border: "1px solid rgba(239, 68, 68, 0.22)",
                        display: "flex",
                        gap: 12,
                        alignItems: "flex-start",
                      }}
                    >
                      <span
                        style={{
                          fontFamily: FONTS.mono,
                          fontSize: 12.5,
                          fontWeight: 800,
                          color: COLORS.shortTint,
                          paddingTop: 2,
                        }}
                      >
                        {p.code}
                      </span>
                      <div>
                        <div style={{ fontFamily: FONTS.display, fontSize: 16.5, fontWeight: 700, color: COLORS.textPrimary }}>
                          {p.title}
                        </div>
                        <div style={{ fontFamily: FONTS.sans, fontSize: 13, color: COLORS.textSecondary, marginTop: 2, lineHeight: 1.38 }}>
                          {p.desc}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div style={{ fontFamily: FONTS.mono, fontSize: 12, color: COLORS.textMuted }}>
                5-layer zero-dependency DAG audited across GnoVM, Go &amp; TypeScript.
              </div>
            </div>

            {/* Center Energy Bridge */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
              <svg width="56" height="120" viewBox="0 0 56 120">
                <line x1="6" y1="60" x2="50" y2="60" stroke="rgba(59,130,246,0.22)" strokeWidth="3" />
                <line
                  x1="6"
                  y1="60"
                  x2={6 + 44 * beamProg}
                  y2="60"
                  stroke={COLORS.cyan}
                  strokeWidth="3.5"
                  strokeLinecap="round"
                />
                <polygon points="40,51 52,60 40,69" fill={COLORS.cyan} opacity={beamProg > 0.7 ? 1 : 0.2} />
              </svg>
            </div>

            {/* Right: 4 Animated Ecosystem & Proof Metrics */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
              {METRICS.map((m, idx) => {
                const startF = 44 + idx * 14;
                const sp = spring({ frame: Math.max(0, frame - startF), fps, config: HERO_SPRING });
                const ty = interpolate(sp, [0, 1], [28, 0]);
                return (
                  <div
                    key={m.label}
                    style={{
                      position: "relative",
                      borderRadius: 16,
                      background: "rgba(12, 14, 20, 0.92)",
                      border: `1px solid ${m.border}`,
                      boxShadow: "0 18px 48px rgba(0, 0, 0, 0.45)",
                      padding: "22px 24px",
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "space-between",
                      opacity: sp,
                      transform: `translate3d(0, ${ty.toFixed(2)}px, 0)`,
                      overflow: "hidden",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span
                        style={{
                          fontFamily: FONTS.mono,
                          fontSize: 11.5,
                          fontWeight: 700,
                          letterSpacing: "0.08em",
                          color: m.accent,
                        }}
                      >
                        {m.label}
                      </span>
                      <span
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: "50%",
                          background: m.accent,
                          boxShadow: `0 0 12px ${m.accent}`,
                        }}
                      />
                    </div>

                    <div
                      style={{
                        fontFamily: FONTS.display,
                        fontSize: 58,
                        fontWeight: 800,
                        letterSpacing: "-0.03em",
                        color: COLORS.textPrimary,
                        lineHeight: 1.05,
                      }}
                    >
                      <CountUp to={m.value} decimals={m.decimals} suffix={m.suffix} startFrame={startF + 6} duration={34} />
                    </div>

                    <div
                      style={{
                        padding: "8px 12px",
                        borderRadius: 9,
                        background: m.bg,
                        border: `1px solid ${m.border}`,
                        fontFamily: FONTS.sans,
                        fontSize: 13.5,
                        fontWeight: 500,
                        color: COLORS.textPrimary,
                      }}
                    >
                      {m.sub}
                    </div>

                    <LightSheen startFrame={startF + 24} duration={26} borderRadius={16} color={m.bg} />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </CameraRig>
    </SceneEnvelope>
  );
};
