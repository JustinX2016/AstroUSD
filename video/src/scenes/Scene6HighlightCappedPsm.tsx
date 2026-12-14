import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { CameraRig } from "../components/CameraRig";
import { LightSheen, RevealLine, SceneEnvelope, TargetBeacon, TokenIcon } from "../components/MotionEffects";
import { CINEMA_EASE, COLORS, FONTS, HERO_SPRING } from "../design";
import { TRANSITION_FRAMES } from "../timeline.generated";

const PSM_GATES = [
  { num: "01", title: "Pause & Guard Check", detail: "!paused && !PausedIn · Instant guardian kill-switch", delay: 18 },
  { num: "02", title: "PoR Reserve Solvency", detail: "IBCUSDC_BRIDGE 101.00% >= 100% minBackingBps", delay: 34 },
  { num: "03", title: "USDC Depeg Guard (>= $0.985)", detail: "Live USDC/USD $1.0006 + dynamic discount fee below $1.00", delay: 50 },
  { num: "04", title: "<= 25% Supply & Hard Cap", detail: "800 / 1,602 aUSD used · 24h anti-flash-mint ramp", delay: 66 },
];

export const Scene6HighlightCappedPsm: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();

  const leftSpring = spring({ frame: Math.max(0, frame - 8), fps, config: HERO_SPRING });
  const rightSpring = spring({ frame: Math.max(0, frame - 18), fps, config: HERO_SPRING });

  const depegStart = Math.round(durationInFrames * 0.44);
  const depegEnd = Math.round(durationInFrames * 0.80);

  const usdcPrice =
    frame < depegStart
      ? 1.0006
      : frame < depegEnd
        ? interpolate(frame, [depegStart, depegStart + 32], [1.0006, 0.95], { easing: CINEMA_EASE, extrapolateLeft: "clamp", extrapolateRight: "clamp" })
        : interpolate(frame, [depegEnd, depegEnd + 32], [0.95, 1.0006], { easing: CINEMA_EASE, extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  const isDepegged = usdcPrice < 0.985;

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
                HIGHLIGHT 04 · 4-GATE CAPPED PSM &amp; PEG DEFENSE
              </span>
            </RevealLine>
            <RevealLine delay={10} distance={42}>
              <h2 style={{ margin: 0, fontFamily: FONTS.display, fontSize: 52, fontWeight: 800, letterSpacing: "-0.03em", color: COLORS.textPrimary }}>
                1:1 Liquidity.{" "}
                <span
                  style={{
                    background: `linear-gradient(90deg, ${COLORS.brandTint}, ${COLORS.cyan})`,
                    WebkitBackgroundClip: "text",
                    WebkitTextFillColor: "transparent",
                  }}
                >
                  Bounded Depeg Exposure.
                </span>
              </h2>
            </RevealLine>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1.06fr 0.94fr", gap: 26, flex: 1, minHeight: 0 }}>
            {/* LEFT PANEL: 4 Simultaneous SwapIn Safety Gates */}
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
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <TokenIcon symbol="USDC" size={38} />
                  <div>
                    <div style={{ fontFamily: FONTS.mono, fontSize: 11.5, fontWeight: 700, color: COLORS.cyan }}>
                      PSM REALM · IBCUSDC ↔ AUSD
                    </div>
                    <h3 style={{ margin: "2px 0 0", fontFamily: FONTS.display, fontSize: 25, fontWeight: 700, color: COLORS.textPrimary }}>
                      4 Simultaneous SwapIn Gates
                    </h3>
                  </div>
                </div>
                <span style={{ padding: "5px 11px", borderRadius: 8, background: COLORS.longSoft, border: "1px solid rgba(52,211,153,0.45)", fontFamily: FONTS.mono, fontSize: 11.5, fontWeight: 800, color: COLORS.longTint }}>
                  0.10% SWAP FEE
                </span>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 11 }}>
                {PSM_GATES.map((g, idx) => {
                  const sp = spring({ frame: Math.max(0, frame - g.delay), fps, config: HERO_SPRING });
                  const gateTrip = idx === 2 && isDepegged;
                  const accent = gateTrip ? COLORS.shortTint : COLORS.longTint;
                  return (
                    <div
                      key={g.num}
                      style={{
                        opacity: sp,
                        transform: `translate3d(${interpolate(sp, [0, 1], [-16, 0]).toFixed(2)}px, 0, 0)`,
                        padding: "12px 15px",
                        borderRadius: 11,
                        background: gateTrip ? "rgba(239,68,68,0.10)" : "rgba(16,185,129,0.08)",
                        border: `1px solid ${gateTrip ? "rgba(239,68,68,0.48)" : "rgba(52,211,153,0.34)"}`,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 12,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                        <span style={{ fontFamily: FONTS.mono, fontSize: 13, fontWeight: 800, color: accent }}>{g.num}</span>
                        <div>
                          <div style={{ fontFamily: FONTS.display, fontSize: 16.5, fontWeight: 700, color: COLORS.textPrimary }}>{g.title}</div>
                          <div style={{ fontFamily: FONTS.sans, fontSize: 13, color: COLORS.textSecondary, marginTop: 2 }}>{g.detail}</div>
                        </div>
                      </div>
                      <span style={{ fontFamily: FONTS.mono, fontSize: 11.5, fontWeight: 800, color: accent, flexShrink: 0 }}>
                        {gateTrip ? "TRIPPED" : "GREEN"}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div style={{ padding: "10px 14px", borderRadius: 10, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)", fontFamily: FONTS.mono, fontSize: 12, color: COLORS.textSecondary, display: "flex", justifyContent: "space-between" }}>
                <span>Live Onyx Custody: 800.00 ibcUSDC</span>
                <span style={{ color: COLORS.cyan }}>12.4% / 25% Supply Cap</span>
              </div>
              <LightSheen startFrame={82} duration={26} borderRadius={16} color="rgba(52,211,153,0.24)" />
            </div>

            {/* RIGHT PANEL: Asymmetric Exit Safety During USDC Depeg */}
            <div
              style={{
                position: "relative",
                borderRadius: 16,
                background: "rgba(12, 14, 20, 0.92)",
                border: `1.5px solid ${isDepegged ? "rgba(245, 158, 11, 0.55)" : "rgba(34, 211, 238, 0.42)"}`,
                boxShadow: "0 24px 60px rgba(0, 0, 0, 0.52)",
                padding: "24px 26px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                opacity: rightSpring,
                transform: `translate3d(0, ${interpolate(rightSpring, [0, 1], [30, 0]).toFixed(2)}px, 0)`,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <div style={{ fontFamily: FONTS.mono, fontSize: 11.5, fontWeight: 700, color: isDepegged ? COLORS.warnTint : COLORS.cyan }}>
                    ASYMMETRIC EXIT SAFETY
                  </div>
                  <h3 style={{ margin: "4px 0 0", fontFamily: FONTS.display, fontSize: 25, fontWeight: 700, color: COLORS.textPrimary }}>
                    Never Trap User Exits
                  </h3>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontFamily: FONTS.mono, fontSize: 10.5, color: COLORS.textMuted }}>USDC/USD FEED</div>
                  <div style={{ fontFamily: FONTS.display, fontSize: 28, fontWeight: 800, color: isDepegged ? COLORS.shortTint : COLORS.longTint }}>
                    ${usdcPrice.toFixed(4)}
                  </div>
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div
                  style={{
                    padding: "16px 18px",
                    borderRadius: 12,
                    background: isDepegged ? "rgba(239,68,68,0.10)" : "rgba(16,185,129,0.08)",
                    border: `1px solid ${isDepegged ? "rgba(239,68,68,0.52)" : "rgba(52,211,153,0.40)"}`,
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <div>
                    <div style={{ fontFamily: FONTS.mono, fontSize: 12.5, fontWeight: 800, color: COLORS.textPrimary }}>
                      SwapInToAUSD (ibcUSDC → aUSD)
                    </div>
                    <div style={{ fontFamily: FONTS.sans, fontSize: 13.5, color: COLORS.textSecondary, marginTop: 3 }}>
                      {isDepegged ? "Aborts instantly with ErrStablecoinDepegged (< $0.985)" : "1:1 minting open within 25% dynamic cap"}
                    </div>
                  </div>
                  <span style={{ padding: "5px 10px", borderRadius: 7, fontFamily: FONTS.mono, fontSize: 12, fontWeight: 800, color: isDepegged ? COLORS.shortTint : COLORS.longTint, background: isDepegged ? COLORS.shortSoft : COLORS.longSoft }}>
                    {isDepegged ? "LOCKED" : "OPEN"}
                  </span>
                </div>

                <div
                  style={{
                    padding: "16px 18px",
                    borderRadius: 12,
                    background: "rgba(16,185,129,0.11)",
                    border: "1.5px solid rgba(52,211,153,0.55)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <div>
                    <div style={{ fontFamily: FONTS.mono, fontSize: 12.5, fontWeight: 800, color: COLORS.textPrimary }}>
                      SwapOutFromAUSD (aUSD → ibcUSDC)
                    </div>
                    <div style={{ fontFamily: FONTS.sans, fontSize: 13.5, color: COLORS.textSecondary, marginTop: 3 }}>
                      Intentionally stays open even during depeg or PoR bridge pause
                    </div>
                  </div>
                  <span style={{ padding: "5px 10px", borderRadius: 7, fontFamily: FONTS.mono, fontSize: 12, fontWeight: 800, color: COLORS.longTint, background: COLORS.longSoft }}>
                    ALWAYS OPEN
                  </span>
                </div>
              </div>

              <div style={{ padding: "12px 15px", borderRadius: 11, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.09)", fontFamily: FONTS.sans, fontSize: 13.5, color: COLORS.textSecondary, lineHeight: 1.45 }}>
                Plus <span style={{ color: COLORS.textPrimary, fontWeight: 700 }}>Hard $1.00 Direct Vault Redemption</span> lets anyone exchange aUSD for native GNOT or wETH anytime.
              </div>

              <TargetBeacon
                xPct={76}
                yPct={74}
                num="✓"
                label="Exits Always Open"
                delay={depegStart + 18}
                align="left"
                accent={COLORS.longTint}
              />
            </div>
          </div>
        </div>
      </CameraRig>
    </SceneEnvelope>
  );
};
