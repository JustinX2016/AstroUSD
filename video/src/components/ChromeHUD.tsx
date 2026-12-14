import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { COLORS, FONTS } from "../design";
import { CAPTIONS, SCENES, TOTAL_FRAMES } from "../timeline.generated";

export const ChromeHUD: React.FC = () => {
  const frame = useCurrentFrame();

  let activeScene = SCENES[0];
  for (const s of SCENES) {
    if (frame >= s.startFrame && frame < s.endFrame) {
      activeScene = s;
      break;
    }
  }
  if (frame >= TOTAL_FRAMES) activeScene = SCENES[SCENES.length - 1];

  const introFade = interpolate(frame, [26, 44], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const lastCue = CAPTIONS[CAPTIONS.length - 1];
  const lastScene = SCENES[SCENES.length - 1];
  const outroFadeStart = lastCue ? lastCue.startFrame - 8 : lastScene.voEndFrame - 64;
  const outroFade = interpolate(frame, [outroFadeStart - 14, outroFadeStart], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const opacity = Math.min(introFade, outroFade);
  if (opacity <= 0.01) return null;

  const progressPct = Math.max(0, Math.min(100, (frame / Math.max(1, TOTAL_FRAMES - 1)) * 100));

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
        opacity,
        zIndex: 30,
      }}
    >
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: 3,
          background: "rgba(255, 255, 255, 0.06)",
        }}
      >
        <div
          style={{
            height: "100%",
            width: `${progressPct.toFixed(3)}%`,
            background: `linear-gradient(90deg, ${COLORS.brand} 0%, ${COLORS.cyan} 65%, ${COLORS.long} 100%)`,
            boxShadow: `0 0 12px ${COLORS.cyan}`,
          }}
        />
      </div>

      <div
        style={{
          position: "absolute",
          top: 26,
          left: 44,
          display: "inline-flex",
          alignItems: "center",
          gap: 10,
          padding: "7px 14px",
          borderRadius: 999,
          background: "rgba(9, 12, 20, 0.80)",
          border: "1px solid rgba(59, 130, 246, 0.30)",
          boxShadow: "0 10px 30px rgba(0, 0, 0, 0.4)",
        }}
      >
        <span
          style={{
            width: 7,
            height: 7,
            borderRadius: "50%",
            background: COLORS.cyan,
            boxShadow: `0 0 10px ${COLORS.cyan}`,
          }}
        />
        <span
          style={{
            fontFamily: FONTS.mono,
            fontSize: 12,
            fontWeight: 700,
            letterSpacing: "0.08em",
            color: COLORS.brandTint,
          }}
        >
          {activeScene.actLabel}
        </span>
        <span style={{ color: "rgba(255,255,255,0.22)", fontSize: 12 }}>|</span>
        <span
          style={{
            fontFamily: FONTS.sans,
            fontSize: 12.5,
            fontWeight: 600,
            color: COLORS.textPrimary,
          }}
        >
          {activeScene.title}
        </span>
      </div>

      <div
        style={{
          position: "absolute",
          top: 26,
          right: 44,
          display: "inline-flex",
          alignItems: "center",
          gap: 8,
          padding: "7px 14px",
          borderRadius: 999,
          background: "rgba(9, 12, 20, 0.80)",
          border: "1px solid rgba(255, 255, 255, 0.10)",
          fontFamily: FONTS.mono,
          fontSize: 11.5,
          fontWeight: 600,
          color: COLORS.textSecondary,
        }}
      >
        <span style={{ color: COLORS.longTint }}>●</span>
        <span>ONYX-1 LIVE · STABLE.ASTROTEAM.SITE</span>
      </div>
    </div>
  );
};
