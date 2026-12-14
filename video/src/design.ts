import { Easing, type SpringConfig } from "remotion";

export const COLORS = {
  bgVoid: "#06070b",
  bgPanel: "#0c0e14",
  bgElevated: "#12151f",
  bgHover: "#181c2a",
  border: "rgba(255, 255, 255, 0.08)",
  borderStrong: "rgba(255, 255, 255, 0.16)",
  borderBrand: "rgba(59, 130, 246, 0.42)",
  textPrimary: "#f4f6fb",
  textSecondary: "#cbd5e1",
  textMuted: "#7e8a9f",
  brand: "#0847f7",
  brandHover: "#1d5bff",
  brandLight: "#3b82f6",
  brandTint: "#60a5fa",
  brandSoft: "rgba(8, 71, 247, 0.16)",
  cyan: "#22d3ee",
  cyanSoft: "rgba(34, 211, 238, 0.14)",
  long: "#10b981",
  longTint: "#34d399",
  longSoft: "rgba(16, 185, 129, 0.14)",
  short: "#ef4444",
  shortTint: "#f87171",
  shortSoft: "rgba(239, 68, 68, 0.14)",
  warn: "#f59e0b",
  warnTint: "#fbbf24",
  warnSoft: "rgba(245, 158, 11, 0.14)",
  violet: "#a78bfa",
  violetSoft: "rgba(167, 139, 250, 0.15)",
} as const;

export const FONTS = {
  display: '"Plus Jakarta Sans", "Inter", sans-serif',
  sans: '"Inter", -apple-system, BlinkMacSystemFont, sans-serif',
  mono: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
} as const;

export const HERO_SPRING: SpringConfig = {
  damping: 20,
  stiffness: 110,
  mass: 0.9,
  overshootClamping: false,
};

export const SNAPPY_SPRING: SpringConfig = {
  damping: 24,
  stiffness: 180,
  mass: 0.7,
  overshootClamping: false,
};

export const SOFT_SPRING: SpringConfig = {
  damping: 28,
  stiffness: 75,
  mass: 1.1,
  overshootClamping: false,
};

export const CINEMA_EASE = Easing.bezier(0.22, 1, 0.36, 1);
