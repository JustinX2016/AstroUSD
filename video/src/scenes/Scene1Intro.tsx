import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { CameraRig, ParallaxLayer } from "../components/CameraRig";
import { AusdShieldEmblem, LightSheen, RevealLine, SceneEnvelope } from "../components/MotionEffects";
import { CINEMA_EASE, COLORS, FONTS, HERO_SPRING } from "../design";
import { TRANSITION_FRAMES } from "../timeline.generated";

const TRUST_CHIPS = [
  "ausd_v2 Live on onyx-1",
  "Isolated CDP Branches",
  "por_v2 Circuit Breaker",
  "Zero-Float GnoVM Math",
];

export const Scene1Intro: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();

  const camScale = interpolate(frame, [0, durationInFrames], [0.94, 1.045], {
    easing: CINEMA_EASE,
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const badgeSpring = spring({ frame: Math.max(0, frame - 34), fps, config: HERO_SPRING });
  const ruleWidth = interpolate(frame, [38, 72], [0, 380], {
    easing: CINEMA_EASE,
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <SceneEnvelope transitionFrames={TRANSITION_FRAMES} isFirst>
      <CameraRig scale={camScale} driftAmp={2.4}>
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            paddingBottom: 120,
            gap: 24,
          }}
        >
          <ParallaxLayer depth={1.2}>
            <AusdShieldEmblem size={150} reverseAssembled lockFrame={26} />
          </ParallaxLayer>

          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
            <RevealLine delay={22} distance={54}>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 20 }}>
                <h1
                  style={{
                    margin: 0,
                    fontFamily: FONTS.display,
                    fontSize: 112,
                    fontWeight: 800,
                    letterSpacing: "-0.04em",
                    lineHeight: 1.02,
                    background: "linear-gradient(135deg, #ffffff 10%, #dbeafe 55%, #60a5fa 100%)",
                    WebkitBackgroundClip: "text",
                    WebkitTextFillColor: "transparent",
                    filter: "drop-shadow(0 12px 32px rgba(8, 71, 247, 0.38))",
                  }}
                >
                  aUSD
                </h1>
                <div
                  style={{
                    position: "relative",
                    padding: "9px 20px",
                    borderRadius: 12,
                    background: "rgba(34, 211, 238, 0.14)",
                    border: "1.5px solid rgba(34, 211, 238, 0.56)",
                    boxShadow: "0 0 28px rgba(34, 211, 238, 0.25)",
                    transform: `scale(${(0.75 + 0.25 * badgeSpring).toFixed(4)})`,
                    opacity: badgeSpring,
                    overflow: "hidden",
                  }}
                >
                  <span
                    style={{
                      fontFamily: FONTS.mono,
                      fontSize: 22,
                      fontWeight: 800,
                      color: COLORS.cyan,
                      letterSpacing: "0.04em",
                    }}
                  >
                    ASTRO USD
                  </span>
                  <LightSheen startFrame={54} duration={26} borderRadius={12} color="rgba(34,211,238,0.34)" />
                </div>
              </div>
            </RevealLine>

            <div
              style={{
                width: ruleWidth,
                height: 3.5,
                borderRadius: 99,
                background: `linear-gradient(90deg, transparent 0%, ${COLORS.brand} 25%, ${COLORS.cyan} 75%, transparent 100%)`,
              }}
            />

            <RevealLine delay={38} distance={30}>
              <p
                style={{
                  margin: 0,
                  fontFamily: FONTS.sans,
                  fontSize: 30,
                  fontWeight: 500,
                  color: COLORS.textSecondary,
                  letterSpacing: "-0.015em",
                  textAlign: "center",
                }}
              >
                Native Proof-of-Reserve Stablecoin for{" "}
                <span style={{ color: COLORS.textPrimary, fontWeight: 700 }}>Gno.land</span>
              </p>
            </RevealLine>
          </div>

          <ParallaxLayer depth={0.7}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 12,
                marginTop: 10,
                flexWrap: "wrap",
              }}
            >
              {TRUST_CHIPS.map((label, idx) => {
                const p = spring({
                  frame: Math.max(0, frame - (54 + idx * 7)),
                  fps,
                  config: HERO_SPRING,
                });
                const ty = interpolate(p, [0, 1], [16, 0]);
                return (
                  <div
                    key={label}
                    style={{
                      opacity: p,
                      transform: `translate3d(0, ${ty.toFixed(2)}px, 0)`,
                      padding: "8px 16px",
                      borderRadius: 999,
                      background: "rgba(18, 21, 31, 0.82)",
                      border: "1px solid rgba(59, 130, 246, 0.28)",
                      fontFamily: FONTS.mono,
                      fontSize: 13.5,
                      fontWeight: 600,
                      color: idx === 1 ? COLORS.cyan : idx === 0 ? COLORS.longTint : COLORS.textSecondary,
                    }}
                  >
                    {label}
                  </div>
                );
              })}
            </div>
          </ParallaxLayer>
        </div>
      </CameraRig>
    </SceneEnvelope>
  );
};
