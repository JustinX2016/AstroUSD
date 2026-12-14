import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { CameraRig } from "../components/CameraRig";
import { LightSheen, RevealLine, SceneEnvelope, TokenIcon } from "../components/MotionEffects";
import { CINEMA_EASE, COLORS, FONTS, HERO_SPRING } from "../design";
import { TRANSITION_FRAMES } from "../timeline.generated";

const RATE_BANDS = [
  { rate: "2.50%", debt: 1100, risk: "HIGHEST REDEMPTION RISK", color: COLORS.shortTint, barBg: "rgba(239, 68, 68, 0.72)" },
  { rate: "4.00%", debt: 1800, risk: "MODERATE BUFFER", color: COLORS.warnTint, barBg: "rgba(245, 158, 11, 0.78)" },
  { rate: "5.50%", debt: 1600, risk: "SAFE · 51.8% AHEAD", color: COLORS.cyan, barBg: "rgba(34, 211, 238, 0.85)" },
  { rate: "7.50%", debt: 1100, risk: "DEEP PROTECTION", color: COLORS.longTint, barBg: "rgba(16, 185, 129, 0.78)" },
];

const YIELD_SPLIT = [
  {
    pct: "75%",
    label: "Isolated Stability Pools",
    sub: "Real borrow yield (8.09% live wETH APR) + +5% liquidation discount in O(1) P/S/B math",
    color: COLORS.longTint,
    bg: COLORS.longSoft,
    border: "rgba(52, 211, 153, 0.48)",
  },
  {
    pct: "15%",
    label: "Protocol Solvency Reserve",
    sub: "Bad-debt backstop buffer safeguarding aUSD against extreme tail black-swans",
    color: COLORS.brandTint,
    bg: COLORS.brandSoft,
    border: "rgba(96, 165, 250, 0.42)",
  },
  {
    pct: "10%",
    label: "Oracle & Ecosystem Treasury",
    sub: "Funds 24/7 AstroOracle feeds, keepers, and Gno.land integrations",
    color: COLORS.cyan,
    bg: COLORS.cyanSoft,
    border: "rgba(34, 211, 238, 0.42)",
  },
];

export const Scene5HighlightRateYield: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const leftSpring = spring({ frame: Math.max(0, frame - 8), fps, config: HERO_SPRING });
  const rightSpring = spring({ frame: Math.max(0, frame - 18), fps, config: HERO_SPRING });

  // Rate cursor glides smoothly from 2.50% (index 0) -> 5.50% (index 2 safe zone)
  const selectorProgress = interpolate(frame, [45, 145], [0, 2], {
    easing: CINEMA_EASE,
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const selectedIdx = Math.round(selectorProgress);

  return (
    <SceneEnvelope transitionFrames={TRANSITION_FRAMES}>
      <CameraRig driftAmp={2.0}>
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
              <span style={{ fontFamily: FONTS.mono, fontSize: 13.5, fontWeight: 700, letterSpacing: "0.14em", color: COLORS.cyan }}>
                HIGHLIGHT 03 · MARKET RATES &amp; REAL YIELD
              </span>
            </RevealLine>
            <RevealLine delay={10} distance={42}>
              <h2 style={{ margin: 0, fontFamily: FONTS.display, fontSize: 52, fontWeight: 800, letterSpacing: "-0.03em", color: COLORS.textPrimary }}>
                Set Your Own Rate.{" "}
                <span
                  style={{
                    background: `linear-gradient(90deg, ${COLORS.cyan}, ${COLORS.longTint})`,
                    WebkitBackgroundClip: "text",
                    WebkitTextFillColor: "transparent",
                  }}
                >
                  Earn Real Yield.
                </span>
              </h2>
            </RevealLine>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1.02fr 0.98fr", gap: 26, flex: 1, minHeight: 0 }}>
            {/* LEFT PANEL: Live Redemption Risk Bar + Auto-Rate Delegate */}
            <div
              style={{
                position: "relative",
                borderRadius: 16,
                background: "rgba(12, 14, 20, 0.92)",
                border: "1px solid rgba(59, 130, 246, 0.40)",
                boxShadow: "0 24px 60px rgba(0, 0, 0, 0.52)",
                padding: "24px 26px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                opacity: leftSpring,
                transform: `translate3d(0, ${interpolate(leftSpring, [0, 1], [30, 0]).toFixed(2)}px, 0)`,
                overflow: "hidden",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                <div>
                  <div style={{ fontFamily: FONTS.mono, fontSize: 11.5, fontWeight: 700, color: COLORS.brandTint }}>
                    REDEMPTION RISK BAR · AVL.TREE QUEUE
                  </div>
                  <h3 style={{ margin: "4px 0 0", fontFamily: FONTS.display, fontSize: 25, fontWeight: 700, color: COLORS.textPrimary }}>
                    Lowest Rate Redeemed First
                  </h3>
                </div>
                <span style={{ padding: "5px 11px", borderRadius: 8, background: COLORS.cyanSoft, border: "1px solid rgba(34,211,238,0.45)", fontFamily: FONTS.mono, fontSize: 11.5, fontWeight: 800, color: COLORS.cyan }}>
                  LIVE ONYX-1 WETH
                </span>
              </div>

              {/* Histogram Bars */}
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {RATE_BANDS.map((band, idx) => {
                  const sp = spring({ frame: Math.max(0, frame - (20 + idx * 9)), fps, config: HERO_SPRING });
                  const barWidthPct = (band.debt / 2000) * 100 * sp;
                  const isActive = idx === selectedIdx;
                  return (
                    <div
                      key={band.rate}
                      style={{
                        padding: "10px 14px",
                        borderRadius: 11,
                        background: isActive ? "rgba(34, 211, 238, 0.12)" : "rgba(255,255,255,0.03)",
                        border: isActive ? `1.5px solid ${COLORS.cyan}` : "1px solid rgba(255,255,255,0.08)",
                        display: "flex",
                        flexDirection: "column",
                        gap: 6,
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontFamily: FONTS.mono, fontSize: 12.5 }}>
                        <span style={{ fontWeight: 800, color: isActive ? COLORS.cyan : COLORS.textPrimary }}>
                          {band.rate} APR {isActive ? "← TARGET SAFE ZONE" : ""}
                        </span>
                        <span style={{ color: COLORS.textSecondary }}>{band.debt.toLocaleString("en-US")} aUSD</span>
                      </div>
                      <div style={{ height: 10, borderRadius: 99, background: "rgba(255,255,255,0.07)", overflow: "hidden" }}>
                        <div
                          style={{
                            width: `${barWidthPct.toFixed(1)}%`,
                            height: "100%",
                            borderRadius: 99,
                            background: band.barBg,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Non-custodial Auto-Rate Delegate box */}
              <div style={{ padding: "12px 15px", borderRadius: 11, background: "rgba(8, 71, 247, 0.14)", border: "1px solid rgba(96, 165, 250, 0.42)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div>
                  <div style={{ fontFamily: FONTS.mono, fontSize: 11, fontWeight: 800, color: COLORS.brandTint }}>
                    NON-CUSTODIAL AUTO-RATE DELEGATE
                  </div>
                  <div style={{ fontFamily: FONTS.sans, fontSize: 13.5, color: COLORS.textSecondary, marginTop: 2 }}>
                    Auto-tunes only within your [3.0% – 6.0%] band — zero collateral access.
                  </div>
                </div>
                <span style={{ fontFamily: FONTS.mono, fontSize: 12, fontWeight: 800, color: COLORS.longTint }}>ENABLED</span>
              </div>
              <LightSheen startFrame={148} duration={26} borderRadius={16} color="rgba(34,211,238,0.24)" />
            </div>

            {/* RIGHT PANEL: Real Yield Flywheel (75 / 15 / 10) */}
            <div
              style={{
                position: "relative",
                borderRadius: 16,
                background: "rgba(12, 14, 20, 0.92)",
                border: "1px solid rgba(52, 211, 153, 0.42)",
                boxShadow: "0 24px 60px rgba(0, 0, 0, 0.52)",
                padding: "24px 26px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                opacity: rightSpring,
                transform: `translate3d(0, ${interpolate(rightSpring, [0, 1], [30, 0]).toFixed(2)}px, 0)`,
                overflow: "hidden",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                <div>
                  <div style={{ fontFamily: FONTS.mono, fontSize: 11.5, fontWeight: 700, color: COLORS.longTint }}>
                    REAL YIELD FLYWHEEL · 192-BIT O(1) MATH
                  </div>
                  <h3 style={{ margin: "4px 0 0", fontFamily: FONTS.display, fontSize: 25, fontWeight: 700, color: COLORS.textPrimary }}>
                    Zero Token Emissions. Pure Cashflow.
                  </h3>
                </div>
                <TokenIcon symbol="AUSD" size={40} />
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {YIELD_SPLIT.map((item, idx) => {
                  const sp = spring({ frame: Math.max(0, frame - (36 + idx * 14)), fps, config: HERO_SPRING });
                  const ty = interpolate(sp, [0, 1], [20, 0]);
                  return (
                    <div
                      key={item.label}
                      style={{
                        opacity: sp,
                        transform: `translate3d(0, ${ty.toFixed(2)}px, 0)`,
                        padding: "14px 16px",
                        borderRadius: 12,
                        background: item.bg,
                        border: `1px solid ${item.border}`,
                        display: "flex",
                        alignItems: "center",
                        gap: 16,
                      }}
                    >
                      <div style={{ minWidth: 74, fontFamily: FONTS.display, fontSize: 34, fontWeight: 800, color: item.color }}>
                        {item.pct}
                      </div>
                      <div>
                        <div style={{ fontFamily: FONTS.display, fontSize: 18, fontWeight: 700, color: COLORS.textPrimary }}>
                          {item.label}
                        </div>
                        <div style={{ fontFamily: FONTS.sans, fontSize: 13, color: COLORS.textSecondary, marginTop: 3, lineHeight: 1.4 }}>
                          {item.sub}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div style={{ padding: "11px 14px", borderRadius: 10, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)", fontFamily: FONTS.mono, fontSize: 12, color: COLORS.textSecondary, display: "flex", justifyContent: "space-between" }}>
                <span>SP Accounting: O(1) P/S/B/Epoch/Scale</span>
                <span style={{ color: COLORS.longTint }}>4.45M+ Fuzz Runs · 0 Drift</span>
              </div>
              <LightSheen startFrame={165} duration={26} borderRadius={16} color="rgba(52,211,153,0.24)" />
            </div>
          </div>
        </div>
      </CameraRig>
    </SceneEnvelope>
  );
};
