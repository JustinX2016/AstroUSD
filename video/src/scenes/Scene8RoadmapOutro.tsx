import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { CameraRig, ParallaxLayer } from "../components/CameraRig";
import { AusdShieldEmblem, LightSheen, RevealLine, SceneEnvelope } from "../components/MotionEffects";
import { CINEMA_EASE, COLORS, FONTS, HERO_SPRING } from "../design";
import { CAPTIONS, SCENES, TRANSITION_FRAMES } from "../timeline.generated";

const ROADMAP_PHASES = [
  {
    phase: "PHASE 1 · NOW",
    status: "LIVE ON ONYX",
    title: "ausd_v2 & por_v2 Active",
    desc: "11 GnoVM packages live on onyx-1: ugnot & wETH CDPs, 4-Gate PSM, 3-of-4 PoR, O(1) SP, and @ausd/sdk.",
    accent: COLORS.longTint,
    bg: "rgba(16, 185, 129, 0.14)",
    border: "rgba(52, 211, 153, 0.55)",
    live: true,
  },
  {
    phase: "PHASE 2 · NEXT",
    status: "UPCOMING",
    title: "LP NFT Collateral & Oracle v3",
    desc: "Self-repaying GnoSwap CLMM LP NFT vaults (HarvestAndRepay) plus 34.4x cheaper Merkle batch proofs.",
    accent: COLORS.cyan,
    bg: "rgba(34, 211, 238, 0.12)",
    border: "rgba(34, 211, 238, 0.45)",
    live: false,
  },
  {
    phase: "PHASE 3 · AUDIT",
    status: "MAINNET",
    title: "gnoland-1 · nym-astro000",
    desc: "Independent security audits + Union ZK-IBC canonical bridged wETH, wATOM, and ibcUSDC launch.",
    accent: COLORS.brandTint,
    bg: "rgba(8, 71, 247, 0.16)",
    border: "rgba(96, 165, 250, 0.45)",
    live: false,
  },
  {
    phase: "PHASE 4 · SCALE",
    status: "ECOSYSTEM",
    title: "AstroPerp & DAO Reserve",
    desc: "Powering AstroPerp v3 perpetuals margin, GnoSwap liquidity pools, and Memba DAO payroll.",
    accent: COLORS.textSecondary,
    bg: "rgba(18, 21, 31, 0.88)",
    border: "rgba(255, 255, 255, 0.16)",
    live: false,
  },
];

export const Scene8RoadmapOutro: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Compute Beat B swap dynamically right before the final CTA cue ("Explore the live app at stable.astroteam.site.")
  const lastScene = SCENES[SCENES.length - 1];
  const lastCue = CAPTIONS[CAPTIONS.length - 1];
  const outroStart = lastCue
    ? Math.max(240, lastCue.startFrame - lastScene.renderFrom - 12)
    : Math.max(240, lastScene.renderDuration - 165);

  const swap = interpolate(frame, [outroStart - 16, outroStart + 10], [0, 1], {
    easing: CINEMA_EASE,
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const spineProg = interpolate(frame, [18, 128], [0, 1], {
    easing: CINEMA_EASE,
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const outroScale = interpolate(frame, [outroStart - 10, outroStart + 140], [1.03, 0.96], {
    easing: CINEMA_EASE,
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const ctaSpring = spring({ frame: Math.max(0, frame - (outroStart + 14)), fps, config: HERO_SPRING });
  const sheenFrame = outroStart + 32 + Math.floor(Math.max(0, frame - (outroStart + 32)) / 78) * 78;

  return (
    <SceneEnvelope transitionFrames={TRANSITION_FRAMES} isLast>
      <CameraRig scale={swap > 0.2 ? outroScale : 1} driftAmp={2.0}>
        {/* BEAT A: 4-Stage Roadmap Spine */}
        {swap < 0.99 && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              padding: "94px 72px 172px 72px",
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
              gap: 34,
              opacity: 1 - swap,
              transform: `scale(${(1 - swap * 0.03).toFixed(4)})`,
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <RevealLine delay={6} distance={20}>
                <span style={{ fontFamily: FONTS.mono, fontSize: 13.5, fontWeight: 700, letterSpacing: "0.14em", color: COLORS.cyan }}>
                  04 · DEVELOPMENT ROADMAP
                </span>
              </RevealLine>
              <RevealLine delay={12} distance={42}>
                <h2 style={{ margin: 0, fontFamily: FONTS.display, fontSize: 54, fontWeight: 800, letterSpacing: "-0.03em", color: COLORS.textPrimary }}>
                  Live on Onyx.{" "}
                  <span
                    style={{
                      background: `linear-gradient(90deg, ${COLORS.longTint}, ${COLORS.cyan})`,
                      WebkitBackgroundClip: "text",
                      WebkitTextFillColor: "transparent",
                    }}
                  >
                    Built for Gno.land Mainnet.
                  </span>
                </h2>
              </RevealLine>
            </div>

            <div style={{ position: "relative", paddingTop: 20 }}>
              <svg width="1776" height="24" viewBox="0 0 1776 24" style={{ width: "100%", height: 24, marginBottom: 20 }}>
                <defs>
                  <linearGradient id="ausdRoadGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor={COLORS.longTint} />
                    <stop offset="40%" stopColor={COLORS.cyan} />
                    <stop offset="72%" stopColor={COLORS.brandLight} />
                    <stop offset="100%" stopColor="rgba(148,163,184,0.45)" />
                  </linearGradient>
                </defs>
                <line x1="80" y1="12" x2="1696" y2="12" stroke="rgba(255,255,255,0.08)" strokeWidth="3" />
                <line
                  x1="80"
                  y1="12"
                  x2={80 + 1616 * spineProg}
                  y2="12"
                  stroke="url(#ausdRoadGrad)"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                />
                {[222, 666, 1110, 1554].map((cx, i) => {
                  const activeNode = spineProg >= i * 0.28;
                  const nodeColor = ROADMAP_PHASES[i].accent;
                  return (
                    <g key={cx} opacity={activeNode ? 1 : 0.25}>
                      {i === 0 && <circle cx={cx} cy="12" r={11 + Math.sin(frame * 0.14) * 2.5} fill="rgba(52,211,153,0.22)" />}
                      <circle cx={cx} cy="12" r="7" fill="#06070b" stroke={nodeColor} strokeWidth="3" />
                    </g>
                  );
                })}
              </svg>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 22 }}>
                {ROADMAP_PHASES.map((rp, idx) => {
                  const p = spring({ frame: Math.max(0, frame - (22 + idx * 14)), fps, config: HERO_SPRING });
                  const ty = interpolate(p, [0, 1], [36, 0]);
                  return (
                    <div
                      key={rp.phase}
                      style={{
                        position: "relative",
                        opacity: p,
                        transform: `translate3d(0, ${ty.toFixed(2)}px, 0)`,
                        padding: "24px 22px",
                        borderRadius: 16,
                        background: rp.bg,
                        border: `1.5px solid ${rp.border}`,
                        boxShadow: rp.live
                          ? "0 20px 60px rgba(16, 185, 129, 0.26), 0 0 32px rgba(34, 211, 238, 0.14)"
                          : "0 14px 36px rgba(0, 0, 0, 0.42)",
                        display: "flex",
                        flexDirection: "column",
                        gap: 12,
                        overflow: "hidden",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span style={{ fontFamily: FONTS.mono, fontSize: 11.5, fontWeight: 700, color: COLORS.textMuted }}>
                          {rp.phase}
                        </span>
                        <span
                          style={{
                            padding: "4px 10px",
                            borderRadius: 999,
                            fontFamily: FONTS.mono,
                            fontSize: 10.5,
                            fontWeight: 800,
                            background: rp.live ? "rgba(16,185,129,0.20)" : "rgba(255,255,255,0.06)",
                            border: `1px solid ${rp.border}`,
                            color: rp.accent,
                          }}
                        >
                          {rp.status}
                        </span>
                      </div>

                      <h3 style={{ margin: 0, fontFamily: FONTS.display, fontSize: 22.5, fontWeight: 800, color: COLORS.textPrimary }}>
                        {rp.title}
                      </h3>

                      <p style={{ margin: 0, fontFamily: FONTS.sans, fontSize: 14.5, lineHeight: 1.5, color: COLORS.textSecondary }}>
                        {rp.desc}
                      </p>

                      {rp.live && <LightSheen startFrame={74} duration={30} borderRadius={16} color="rgba(52,211,153,0.28)" />}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* BEAT B: Final Hero Outro & CTA */}
        {swap > 0.01 && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              paddingBottom: 110,
              gap: 26,
              opacity: swap,
            }}
          >
            <ParallaxLayer depth={1.2}>
              <AusdShieldEmblem size={130} reverseAssembled={false} lockFrame={0} />
            </ParallaxLayer>

            <h2
              style={{
                margin: 0,
                fontFamily: FONTS.display,
                fontSize: 68,
                fontWeight: 800,
                letterSpacing: "-0.035em",
                textAlign: "center",
                background: "linear-gradient(135deg, #ffffff 15%, #dbeafe 60%, #60a5fa 100%)",
                WebkitBackgroundClip: "text",
                WebkitTextFillColor: "transparent",
              }}
            >
              Deterministic Stability for Gno.land DeFi.
            </h2>

            <div
              style={{
                position: "relative",
                padding: "18px 44px",
                borderRadius: 999,
                background: `linear-gradient(135deg, ${COLORS.brand} 0%, #1d5bff 55%, #0284c7 100%)`,
                border: "1.5px solid rgba(147, 197, 253, 0.72)",
                boxShadow: "0 18px 58px rgba(8, 71, 247, 0.55), 0 0 38px rgba(34, 211, 238, 0.25)",
                transform: `scale(${(0.86 + 0.14 * ctaSpring).toFixed(4)})`,
                opacity: ctaSpring,
                overflow: "hidden",
                display: "inline-flex",
                alignItems: "center",
                gap: 14,
              }}
            >
              <span style={{ fontFamily: FONTS.mono, fontSize: 28, fontWeight: 800, color: "#ffffff", letterSpacing: "0.02em" }}>
                stable.astroteam.site
              </span>
              <span
                style={{
                  padding: "4px 10px",
                  borderRadius: 999,
                  background: "rgba(255,255,255,0.18)",
                  fontFamily: FONTS.mono,
                  fontSize: 12,
                  fontWeight: 700,
                  color: "#e0f2fe",
                }}
              >
                LIVE ON ONYX
              </span>
              <LightSheen startFrame={sheenFrame} duration={28} borderRadius={999} color="rgba(255,255,255,0.34)" />
            </div>

            <div style={{ fontFamily: FONTS.mono, fontSize: 15, color: COLORS.textMuted, letterSpacing: "0.06em" }}>
              github.com/JustinX2016/AstroUSD · DoraHacks Gnome Tavern · AstroTeam
            </div>
          </div>
        )}
      </CameraRig>
    </SceneEnvelope>
  );
};
