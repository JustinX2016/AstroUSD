import React, { useMemo } from "react";
import { AbsoluteFill, interpolate, random, useCurrentFrame } from "remotion";
import { COLORS } from "../design";

interface CosmicBackdropProps {
  act: number;
}

interface StarSpec {
  id: number;
  x: number;
  y: number;
  r: number;
  tier: 1 | 2 | 3;
  baseAlpha: number;
  phase: number;
  tint: string;
}

export const CosmicBackdrop: React.FC<CosmicBackdropProps> = ({ act }) => {
  const frame = useCurrentFrame();

  const stars = useMemo<StarSpec[]>(() => {
    const arr: StarSpec[] = [];
    for (let i = 0; i < 110; i++) {
      const tierNum = (i % 3) + 1;
      const tier = tierNum as 1 | 2 | 3;
      const isCyan = random(`ausd-star-tint-${i}`) > 0.70;
      arr.push({
        id: i,
        x: random(`ausd-star-x-${i}`) * 1920,
        y: random(`ausd-star-y-${i}`) * 1080,
        r: tier === 1 ? 0.9 : tier === 2 ? 1.45 : 2.1,
        tier,
        baseAlpha: 0.18 + random(`ausd-star-a-${i}`) * 0.52,
        phase: random(`ausd-star-p-${i}`) * Math.PI * 2,
        tint: isCyan ? "#67e8f9" : "#dbeafe",
      });
    }
    return arr;
  }, []);

  const orb1X = 1480 + Math.sin(frame * 0.012) * 55;
  const orb1Y = 180 + Math.cos(frame * 0.01) * 35;
  const orb2X = 360 + Math.cos(frame * 0.009) * 48;
  const orb2Y = 760 + Math.sin(frame * 0.013) * 32;

  const accentGlow =
    act === 3
      ? "rgba(34, 211, 238, 0.15)"
      : act === 4
        ? "rgba(16, 185, 129, 0.16)"
        : "rgba(8, 71, 247, 0.20)";

  const gridShiftY = (frame * 0.7) % 64;
  const horizonOpacity = interpolate(frame, [0, 30], [0.22, 0.44], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.bgVoid, overflow: "hidden", pointerEvents: "none" }}>
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "radial-gradient(ellipse 90% 70% at 50% 15%, rgba(15, 25, 52, 0.78) 0%, rgba(6, 7, 11, 0.98) 72%)",
        }}
      />

      <div
        style={{
          position: "absolute",
          left: orb1X - 420,
          top: orb1Y - 420,
          width: 840,
          height: 840,
          borderRadius: "50%",
          background:
            "radial-gradient(circle, rgba(8, 71, 247, 0.25) 0%, rgba(34, 211, 238, 0.09) 42%, transparent 70%)",
          filter: "blur(36px)",
        }}
      />
      <div
        style={{
          position: "absolute",
          left: orb2X - 380,
          top: orb2Y - 380,
          width: 760,
          height: 760,
          borderRadius: "50%",
          background: `radial-gradient(circle, ${accentGlow} 0%, rgba(8, 71, 247, 0.05) 45%, transparent 72%)`,
          filter: "blur(42px)",
        }}
      />

      <div
        style={{
          position: "absolute",
          left: -260,
          right: -260,
          bottom: -140,
          height: 540,
          opacity: horizonOpacity,
          transform: "perspective(820px) rotateX(68deg)",
          transformOrigin: "50% 100%",
          backgroundImage:
            "linear-gradient(to right, rgba(59, 130, 246, 0.14) 1px, transparent 1px), " +
            "linear-gradient(to bottom, rgba(34, 211, 238, 0.12) 1px, transparent 1px)",
          backgroundSize: "64px 64px",
          backgroundPosition: `0px ${gridShiftY}px`,
          maskImage: "linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.9) 45%, rgba(0,0,0,0.2) 100%)",
          WebkitMaskImage:
            "linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.9) 45%, rgba(0,0,0,0.2) 100%)",
        }}
      />

      <svg width="1920" height="1080" style={{ position: "absolute", inset: 0 }}>
        {stars.map((s) => {
          const speed = s.tier === 1 ? 0.09 : s.tier === 2 ? 0.18 : 0.34;
          const sx = ((s.x - frame * speed) % 1920 + 1920) % 1920;
          const sy = ((s.y - frame * speed * 0.28) % 1080 + 1080) % 1080;
          const twinkle = 0.65 + 0.35 * Math.sin(frame * 0.045 + s.phase);
          return (
            <circle
              key={s.id}
              cx={sx}
              cy={sy}
              r={s.r}
              fill={s.tint}
              fillOpacity={s.baseAlpha * twinkle}
            />
          );
        })}
      </svg>

      <svg
        width="1920"
        height="1080"
        style={{ position: "absolute", inset: 0, opacity: 0.032, mixBlendMode: "overlay" }}
      >
        <filter id="ausdFilmGrain">
          <feTurbulence type="fractalNoise" baseFrequency="0.72" numOctaves="2" stitchTiles="stitch" />
        </filter>
        <rect width="1920" height="1080" filter="url(#ausdFilmGrain)" />
      </svg>

      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "radial-gradient(ellipse 86% 84% at 50% 50%, transparent 56%, rgba(3, 4, 8, 0.72) 100%)",
        }}
      />
    </AbsoluteFill>
  );
};
