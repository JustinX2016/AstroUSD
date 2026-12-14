import React from "react";
import {
  AbsoluteFill,
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { CINEMA_EASE, COLORS, FONTS, HERO_SPRING, SNAPPY_SPRING } from "../design";

interface SceneEnvelopeProps {
  transitionFrames: number;
  isFirst?: boolean;
  isLast?: boolean;
  children: React.ReactNode;
}

export const SceneEnvelope: React.FC<SceneEnvelopeProps> = ({
  transitionFrames,
  isFirst = false,
  isLast = false,
  children,
}) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();

  const enterOpacity = isFirst
    ? interpolate(frame, [0, 10], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
    : interpolate(frame, [0, transitionFrames], [0, 1], {
        easing: CINEMA_EASE,
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });

  const enterScale = isFirst
    ? 1
    : interpolate(frame, [0, transitionFrames + 8], [1.032, 1], {
        easing: CINEMA_EASE,
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });

  const exitStart = Math.max(transitionFrames, durationInFrames - (isLast ? 18 : transitionFrames));
  const exitOpacity = interpolate(frame, [exitStart, durationInFrames], [1, 0], {
    easing: CINEMA_EASE,
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const exitScale = interpolate(frame, [exitStart, durationInFrames], [1, isLast ? 0.98 : 0.985], {
    easing: CINEMA_EASE,
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const cutPulse = isFirst
    ? 0
    : interpolate(frame, [0, 5, transitionFrames + 4], [0, 0.16, 0], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });

  return (
    <AbsoluteFill
      style={{
        opacity: Math.min(enterOpacity, exitOpacity),
        transform: `scale(${(enterScale * exitScale).toFixed(4)})`,
        transformOrigin: "50% 50%",
      }}
    >
      {children}
      {cutPulse > 0.002 && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            background:
              "radial-gradient(ellipse 65% 55% at 50% 50%, rgba(59, 130, 246, 0.35), transparent 72%)",
            opacity: cutPulse,
            pointerEvents: "none",
          }}
        />
      )}
    </AbsoluteFill>
  );
};

interface RevealLineProps {
  delay?: number;
  distance?: number;
  children: React.ReactNode;
  style?: React.CSSProperties;
}

export const RevealLine: React.FC<RevealLineProps> = ({
  delay = 0,
  distance = 44,
  children,
  style,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = spring({
    frame: Math.max(0, frame - delay),
    fps,
    config: HERO_SPRING,
  });
  const y = interpolate(p, [0, 1], [distance, 0]);
  const op = interpolate(p, [0, 0.35, 1], [0, 1, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <div style={{ overflow: "hidden", ...style }}>
      <div style={{ transform: `translate3d(0, ${y.toFixed(2)}px, 0)`, opacity: op }}>{children}</div>
    </div>
  );
};

interface LightSheenProps {
  startFrame: number;
  duration?: number;
  borderRadius?: number;
  color?: string;
}

export const LightSheen: React.FC<LightSheenProps> = ({
  startFrame,
  duration = 28,
  borderRadius = 12,
  color = "rgba(34, 211, 238, 0.24)",
}) => {
  const frame = useCurrentFrame();
  const progress = interpolate(frame, [startFrame, startFrame + duration], [-0.35, 1.35], {
    easing: CINEMA_EASE,
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  if (frame < startFrame || frame > startFrame + duration) return null;

  const leftPct = (progress * 100).toFixed(2);
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        borderRadius,
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: "-25%",
          bottom: "-25%",
          left: `${leftPct}%`,
          width: "34%",
          transform: "skewX(-22deg)",
          background: `linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.22) 45%, ${color} 55%, transparent 100%)`,
        }}
      />
    </div>
  );
};

interface AusdShieldEmblemProps {
  size?: number;
  reverseAssembled?: boolean;
  lockFrame?: number;
}

/**
 * Reverse-assembled geometric vault shield cradling the official aUSD brand logo.
 * Shattered arc & frame segments fly inward in reverse to lock around ausd-logo.png at lockFrame.
 */
export const AusdShieldEmblem: React.FC<AusdShieldEmblemProps> = ({
  size = 148,
  reverseAssembled = true,
  lockFrame = 26,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const lockSpring = spring({
    frame: Math.max(0, frame - 2),
    fps,
    config: { damping: 18, stiffness: 95, mass: 0.9 },
  });
  const scatter = reverseAssembled ? Math.max(0, 1 - lockSpring) : 0;

  const drawProg = reverseAssembled
    ? interpolate(frame, [6, lockFrame], [0, 1], {
        easing: CINEMA_EASE,
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      })
    : 1;

  const shockProg = interpolate(frame, [lockFrame, lockFrame + 28], [0, 1], {
    easing: CINEMA_EASE,
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const shockOp = interpolate(frame, [lockFrame, lockFrame + 6, lockFrame + 28], [0, 0.78, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const pulse = 1 + Math.sin(frame * 0.07) * 0.035;
  const ringPerimeter = 2 * Math.PI * 66;

  const shardArcs = [
    { d: "M 74 8 A 66 66 0 0 1 140 74", dx: -24, dy: -24, rot: -42 },
    { d: "M 140 74 A 66 66 0 0 1 74 140", dx: 24, dy: -24, rot: 42 },
    { d: "M 74 140 A 66 66 0 0 1 8 74", dx: 24, dy: 24, rot: -42 },
    { d: "M 8 74 A 66 66 0 0 1 74 8", dx: -24, dy: 24, rot: 42 },
  ];

  const logoScale = 1 - scatter * 0.28;
  const logoRot = scatter * -14;

  return (
    <div
      style={{
        position: "relative",
        width: size,
        height: size,
        display: "grid",
        placeItems: "center",
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: -size * 0.35,
          borderRadius: "50%",
          background:
            "radial-gradient(circle, rgba(8, 71, 247, 0.48) 0%, rgba(34, 211, 238, 0.18) 44%, transparent 72%)",
          transform: `scale(${(0.75 + 0.35 * (1 - scatter)) * pulse})`,
          filter: "blur(14px)",
        }}
      />

      {shockOp > 0.005 && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            borderRadius: "50%",
            border: `2px solid ${COLORS.cyan}`,
            opacity: shockOp,
            transform: `scale(${0.86 + shockProg * 1.45})`,
          }}
        />
      )}

      {/* Outer reverse-assembling SVG arc ring */}
      <svg
        width={size}
        height={size}
        viewBox="-14 -14 176 176"
        fill="none"
        style={{ position: "absolute", inset: 0, overflow: "visible" }}
      >
        {shardArcs.map((sh, idx) => (
          <path
            key={idx}
            d={sh.d}
            stroke={idx % 2 === 0 ? COLORS.cyan : COLORS.brandTint}
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeOpacity={0.9 - scatter * 0.45}
            transform={`translate(${(sh.dx * scatter).toFixed(2)}, ${(sh.dy * scatter).toFixed(2)}) rotate(${(sh.rot * scatter).toFixed(2)} 74 74)`}
          />
        ))}
        <circle
          cx="74"
          cy="74"
          r="66"
          stroke={COLORS.brandLight}
          strokeOpacity={0.32 * (1 - scatter)}
          strokeWidth="1.5"
          strokeDasharray={ringPerimeter}
          strokeDashoffset={ringPerimeter * (1 - drawProg)}
        />
      </svg>

      {/* Core Medallion Housing Official aUSD Logo */}
      <div
        style={{
          position: "relative",
          width: size * 0.78,
          height: size * 0.78,
          borderRadius: "50%",
          background: "linear-gradient(145deg, rgba(16, 23, 44, 0.96), rgba(8, 12, 24, 0.98))",
          border: "1.5px solid rgba(96, 165, 250, 0.54)",
          boxShadow: "0 18px 50px rgba(8, 71, 247, 0.42), inset 0 1px 0 rgba(255,255,255,0.18)",
          display: "grid",
          placeItems: "center",
          overflow: "hidden",
          transform: `scale(${logoScale.toFixed(4)}) rotate(${logoRot.toFixed(2)}deg)`,
        }}
      >
        <Img
          src={staticFile("assets/ausd-logo.png")}
          style={{
            width: "86%",
            height: "86%",
            borderRadius: "50%",
            objectFit: "cover",
          }}
        />
        <LightSheen startFrame={lockFrame - 2} duration={28} borderRadius={999} />
      </div>
    </div>
  );
};

interface TargetBeaconProps {
  xPct: number;
  yPct: number;
  num?: string | number;
  label: string;
  delay?: number;
  align?: "left" | "right";
  accent?: string;
}

export const TargetBeacon: React.FC<TargetBeaconProps> = ({
  xPct,
  yPct,
  num,
  label,
  delay = 0,
  align,
  accent = COLORS.cyan,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const p = spring({
    frame: Math.max(0, frame - delay),
    fps,
    config: SNAPPY_SPRING,
  });
  const op = interpolate(p, [0, 0.3, 1], [0, 1, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  if (frame < delay) return null;

  const sideAlign: "left" | "right" = align ?? (xPct > 58 ? "left" : "right");
  const pulse = ((frame - delay) % 36) / 36;
  const pulseScale = 1 + pulse * 1.35;
  const pulseOp = (1 - pulse) * 0.65;

  return (
    <div
      style={{
        position: "absolute",
        left: `${xPct}%`,
        top: `${yPct}%`,
        opacity: op,
        zIndex: 8,
        pointerEvents: "none",
        transform: `translate(-50%, -50%) scale(${(0.85 + 0.15 * p).toFixed(4)})`,
        transformOrigin: "50% 50%",
      }}
    >
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: "50%",
          width: 26,
          height: 26,
          borderRadius: "50%",
          border: `2px solid ${accent}`,
          opacity: pulseOp,
          transform: `translate(-50%, -50%) scale(${pulseScale.toFixed(2)})`,
        }}
      />

      <div
        style={{
          width: 24,
          height: 24,
          borderRadius: "50%",
          background: accent,
          color: "#04101a",
          border: "2px solid #ffffff",
          boxShadow: `0 4px 16px rgba(0,0,0,0.65), 0 0 18px ${accent}`,
          display: "grid",
          placeItems: "center",
          fontFamily: FONTS.mono,
          fontSize: 11,
          fontWeight: 800,
        }}
      >
        {num ?? "•"}
      </div>

      <div
        style={{
          position: "absolute",
          top: "50%",
          ...(sideAlign === "left" ? { right: 32 } : { left: 32 }),
          transform: "translateY(-50%)",
          padding: "5px 11px",
          borderRadius: 7,
          background: "rgba(8, 11, 18, 0.94)",
          border: `1px solid ${accent}`,
          boxShadow: "0 8px 24px rgba(0, 0, 0, 0.65)",
          color: COLORS.textPrimary,
          fontFamily: FONTS.sans,
          fontSize: 12.5,
          fontWeight: 600,
          whiteSpace: "nowrap",
        }}
      >
        {label}
      </div>
    </div>
  );
};

interface CountUpProps {
  from?: number;
  to: number;
  startFrame?: number;
  duration?: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
}

export const CountUp: React.FC<CountUpProps> = ({
  from = 0,
  to,
  startFrame = 0,
  duration = 28,
  decimals = 0,
  prefix = "",
  suffix = "",
}) => {
  const frame = useCurrentFrame();
  const val = interpolate(frame, [startFrame, startFrame + duration], [from, to], {
    easing: CINEMA_EASE,
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const formatted =
    decimals > 0
      ? val.toFixed(decimals)
      : Math.round(val).toLocaleString("en-US");

  return (
    <span style={{ fontVariantNumeric: "tabular-nums" }}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
};

const TOKEN_FILES: Record<string, { file: string; bg: string; ring: string }> = {
  AUSD: { file: "assets/ausd.svg", bg: "rgba(8, 71, 247, 0.20)", ring: "rgba(34, 211, 238, 0.58)" },
  GNOT: { file: "assets/tokens/gnot.svg", bg: "#090b10", ring: "rgba(8, 71, 247, 0.65)" },
  ETH: { file: "assets/tokens/eth.svg", bg: "rgba(98, 126, 234, 0.18)", ring: "rgba(98, 126, 234, 0.55)" },
  WETH: { file: "assets/tokens/eth.svg", bg: "rgba(98, 126, 234, 0.18)", ring: "rgba(98, 126, 234, 0.55)" },
  USDC: { file: "assets/tokens/usdc.svg", bg: "rgba(16, 185, 129, 0.16)", ring: "rgba(16, 185, 129, 0.55)" },
  IBCUSDC: { file: "assets/tokens/usdc.svg", bg: "rgba(16, 185, 129, 0.16)", ring: "rgba(16, 185, 129, 0.55)" },
  ATOM: { file: "assets/tokens/atom.svg", bg: "rgba(80, 100, 187, 0.18)", ring: "rgba(111, 130, 224, 0.48)" },
  BTC: { file: "assets/tokens/btc.svg", bg: "rgba(247, 147, 26, 0.16)", ring: "rgba(247, 147, 26, 0.5)" },
};

export const TokenIcon: React.FC<{ symbol: string; size?: number }> = ({ symbol, size = 28 }) => {
  const clean = symbol.trim().toUpperCase();
  const meta = TOKEN_FILES[clean] ?? TOKEN_FILES.AUSD;
  const iconDim = Math.round(size * 0.7);
  return (
    <span
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        background: meta.bg,
        border: `1.5px solid ${meta.ring}`,
        display: "inline-grid",
        placeItems: "center",
        flexShrink: 0,
      }}
    >
      <Img src={staticFile(meta.file)} style={{ width: iconDim, height: iconDim, objectFit: "contain" }} />
    </span>
  );
};
