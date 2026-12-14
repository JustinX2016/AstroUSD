import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { COLORS, FONTS, SNAPPY_SPRING } from "../design";
import { CAPTIONS, type CaptionCue } from "../timeline.generated";

export const CaptionBar: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  let activeCue: CaptionCue | null = null;
  for (let i = 0; i < CAPTIONS.length; i++) {
    const c = CAPTIONS[i];
    if (frame >= c.startFrame && frame <= c.endFrame) {
      activeCue = c;
      break;
    }
  }

  if (!activeCue) return null;

  const relIn = frame - activeCue.startFrame;
  const relOut = activeCue.endFrame - frame;
  const enterSpring = spring({ frame: relIn, fps, config: SNAPPY_SPRING });
  const opIn = interpolate(enterSpring, [0, 1], [0, 1]);
  const opOut = interpolate(relOut, [0, 5], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const ySlide = interpolate(enterSpring, [0, 1], [10, 0]);
  const opacity = Math.min(opIn, opOut);

  if (opacity <= 0.01) return null;

  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 34,
        display: "flex",
        justifyContent: "center",
        pointerEvents: "none",
        zIndex: 40,
        opacity,
        transform: `translate3d(0, ${ySlide.toFixed(2)}px, 0)`,
      }}
    >
      <div
        style={{
          maxWidth: 1180,
          padding: "13px 28px",
          borderRadius: 14,
          background: "rgba(6, 8, 14, 0.86)",
          border: "1px solid rgba(96, 165, 250, 0.28)",
          boxShadow: "0 14px 40px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.08)",
          textAlign: "center",
        }}
      >
        <div
          style={{
            display: "inline-flex",
            flexWrap: "wrap",
            justifyContent: "center",
            alignItems: "baseline",
            gap: "0 10px",
            fontFamily: FONTS.sans,
            fontSize: 28,
            fontWeight: 600,
            lineHeight: 1.32,
            letterSpacing: "-0.01em",
          }}
        >
          {activeCue.words.map((w, idx) => {
            const isSpoken = frame >= w.startFrame;
            const isActive = frame >= w.startFrame && frame <= w.endFrame + 2;
            const color = isActive ? "#ffffff" : isSpoken ? "#e2e8f0" : "#8ea0b8";

            return (
              <span
                key={`${activeCue.startFrame}-${idx}`}
                style={{
                  color,
                  position: "relative",
                  textShadow: isActive ? `0 0 18px ${COLORS.cyan}` : "none",
                  borderBottom: isActive ? `2px solid ${COLORS.cyan}` : "2px solid transparent",
                  paddingBottom: 1,
                }}
              >
                {w.text}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
};
