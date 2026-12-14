import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { CameraRig } from "../components/CameraRig";
import { LightSheen, RevealLine, SceneEnvelope, TargetBeacon } from "../components/MotionEffects";
import { COLORS, FONTS, HERO_SPRING } from "../design";
import { TRANSITION_FRAMES } from "../timeline.generated";

const STEPS = [
  {
    num: "01",
    title: "Install @ausd/sdk",
    sub: "Zero runtime dependencies with typed onyx-1, gnoland-1 & gnodev network presets.",
    cmd: "npm install @ausd/sdk",
    start: 16,
  },
  {
    num: "02",
    title: "1-Popup Adena Builders",
    sub: "Fetch AstroOracle Pull bundles & sign multi-message Vault, SP, and PSM manifests atomically.",
    cmd: 'client.fetchBranchPackedObs("ugnot")',
    start: 140,
  },
  {
    num: "03",
    title: "Composable GnoVM Realms",
    sub: "Read grc20reg aUSD, guard bridge mints with por_guard, and verify CheckInvariants() == nil.",
    cmd: "gno.land/r/.../ausd_v2/cdp_engine",
    start: 270,
  },
];

const TS_LINES = [
  { text: 'import { AUSDClient, getNetworkPreset } from "@ausd/sdk";', color: COLORS.cyan, delay: 28 },
  { text: "", color: COLORS.textPrimary, delay: 36 },
  { text: "// 1. Connect to Onyx Testnet (ausd_v2) or Mainnet", color: COLORS.textMuted, delay: 56 },
  { text: 'const client = new AUSDClient(getNetworkPreset("onyx"));', color: COLORS.longTint, delay: 78 },
  { text: "", color: COLORS.textPrimary, delay: 90 },
  { text: "// 2. Pull fresh M-of-N price bundle & open Vault in 1 popup", color: COLORS.textMuted, delay: 148 },
  { text: 'const packedObs = await client.fetchBranchPackedObs("ugnot");', color: COLORS.textPrimary, delay: 172 },
  { text: "const tx = client.buildOpenVaultUgnot({", color: COLORS.brandTint, delay: 196 },
  { text: "  caller, collateralUgnot: 150_000_000n, mintAusd: 2_500_000n, annualRateBps: 450, packedObs", color: COLORS.textSecondary, delay: 214 },
  { text: "});", color: COLORS.brandTint, delay: 230 },
];

const GNO_LINES = [
  { text: "// Integrate inside any GnoVM realm on gnoland-1 / onyx-1", color: COLORS.textMuted, delay: 278 },
  { text: 'import "gno.land/r/.../ausd_v2/por_guard"', color: COLORS.violet, delay: 300 },
  { text: 'import "gno.land/r/.../ausd_v2/ausd"', color: COLORS.violet, delay: 316 },
  { text: "", color: COLORS.textPrimary, delay: 326 },
  { text: 'por_guard.AssertBridgeHealthy("WETH_BRIDGE") // auto-halts on <100% PoR', color: COLORS.cyan, delay: 344 },
  { text: "supply := ausd.TotalSupply()                 // 6409.70 aUSD live", color: COLORS.longTint, delay: 372 },
];

export const Scene7DevGuide: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const ideSpring = spring({ frame: Math.max(0, frame - 14), fps, config: HERO_SPRING });
  const activeStep = frame < 140 ? 0 : frame < 270 ? 1 : 2;
  const cursorBlink = Math.floor(frame / 14) % 2 === 0;

  return (
    <SceneEnvelope transitionFrames={TRANSITION_FRAMES}>
      <CameraRig driftAmp={1.8}>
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
                03 · DEVELOPER INTEGRATION GUIDE
              </span>
            </RevealLine>
            <RevealLine delay={10} distance={42}>
              <h2 style={{ margin: 0, fontFamily: FONTS.display, fontSize: 52, fontWeight: 800, letterSpacing: "-0.03em", color: COLORS.textPrimary }}>
                From npm Install to{" "}
                <span
                  style={{
                    background: `linear-gradient(90deg, ${COLORS.cyan}, ${COLORS.longTint})`,
                    WebkitBackgroundClip: "text",
                    WebkitTextFillColor: "transparent",
                  }}
                >
                  Composable aUSD in Minutes.
                </span>
              </h2>
            </RevealLine>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "0.84fr 1.16fr", gap: 26, flex: 1, minHeight: 0 }}>
            {/* Left: 3 Animated Step Cards */}
            <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 14 }}>
              {STEPS.map((st, idx) => {
                const sp = spring({ frame: Math.max(0, frame - st.start), fps, config: HERO_SPRING });
                const isActive = idx === activeStep;
                return (
                  <div
                    key={st.num}
                    style={{
                      flex: 1,
                      opacity: Math.max(0.45, sp),
                      transform: `translate3d(${interpolate(sp, [0, 1], [-22, 0]).toFixed(2)}px, 0, 0)`,
                      padding: "18px 20px",
                      borderRadius: 14,
                      background: isActive ? "rgba(8, 71, 247, 0.16)" : "rgba(12, 14, 20, 0.90)",
                      border: isActive ? `1.5px solid ${COLORS.cyan}` : "1px solid rgba(255,255,255,0.10)",
                      boxShadow: isActive ? "0 14px 40px rgba(8, 71, 247, 0.25)" : "none",
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "space-between",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <span
                        style={{
                          padding: "4px 10px",
                          borderRadius: 8,
                          background: isActive ? COLORS.cyan : "rgba(255,255,255,0.08)",
                          color: isActive ? "#04101a" : COLORS.textPrimary,
                          fontFamily: FONTS.mono,
                          fontSize: 13,
                          fontWeight: 800,
                        }}
                      >
                        STEP {st.num}
                      </span>
                      <span style={{ fontFamily: FONTS.display, fontSize: 21, fontWeight: 700, color: COLORS.textPrimary }}>
                        {st.title}
                      </span>
                    </div>
                    <p style={{ margin: "6px 0", fontFamily: FONTS.sans, fontSize: 14, lineHeight: 1.42, color: COLORS.textSecondary }}>
                      {st.sub}
                    </p>
                    <div style={{ fontFamily: FONTS.mono, fontSize: 12, color: COLORS.longTint, background: "rgba(0,0,0,0.35)", padding: "6px 10px", borderRadius: 7 }}>
                      $ {st.cmd}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Right: Animated Dual-Tab IDE Terminal */}
            <div
              style={{
                position: "relative",
                borderRadius: 16,
                background: "#090c14",
                border: "1.5px solid rgba(59, 130, 246, 0.42)",
                boxShadow: "0 28px 80px rgba(0,0,0,0.65)",
                display: "flex",
                flexDirection: "column",
                opacity: ideSpring,
                transform: `translate3d(0, ${interpolate(ideSpring, [0, 1], [30, 0]).toFixed(2)}px, 0)`,
                overflow: "hidden",
              }}
            >
              {/* Window Title Bar */}
              <div
                style={{
                  height: 40,
                  padding: "0 16px",
                  background: "#111626",
                  borderBottom: "1px solid rgba(255,255,255,0.08)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ width: 9, height: 9, borderRadius: "50%", background: "#ef4444" }} />
                  <span style={{ width: 9, height: 9, borderRadius: "50%", background: "#f59e0b" }} />
                  <span style={{ width: 9, height: 9, borderRadius: "50%", background: "#10b981" }} />
                  <span style={{ marginLeft: 12, fontFamily: FONTS.mono, fontSize: 12, color: COLORS.cyan, fontWeight: 700 }}>
                    ausd-client.ts + consumer.gno
                  </span>
                </div>
                <span style={{ fontFamily: FONTS.mono, fontSize: 11.5, color: COLORS.longTint }}>
                  0-DEP SDK + GNOVM INVARIANTS
                </span>
              </div>

              {/* Code Content */}
              <div style={{ padding: "20px 24px", display: "flex", flexDirection: "column", gap: 14, flex: 1, justifyContent: "space-between" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                  <div style={{ fontFamily: FONTS.mono, fontSize: 11, fontWeight: 800, color: COLORS.brandTint, marginBottom: 2 }}>
                    TYPESCRIPT CLIENT (@ausd/sdk)
                  </div>
                  {TS_LINES.map((ln, i) => {
                    const vis = interpolate(frame, [ln.delay, ln.delay + 8], [0, 1], {
                      extrapolateLeft: "clamp",
                      extrapolateRight: "clamp",
                    });
                    return (
                      <div
                        key={i}
                        style={{
                          opacity: vis,
                          fontFamily: FONTS.mono,
                          fontSize: 13.5,
                          lineHeight: 1.44,
                          color: ln.color,
                          minHeight: ln.text ? undefined : 6,
                          whiteSpace: "pre",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {ln.text}
                      </div>
                    );
                  })}
                </div>

                <div style={{ height: 1, background: "rgba(255,255,255,0.08)" }} />

                <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                  <div style={{ fontFamily: FONTS.mono, fontSize: 11, fontWeight: 800, color: COLORS.longTint, marginBottom: 2 }}>
                    COMPOSABLE GNO REALM (GNOVM)
                  </div>
                  {GNO_LINES.map((ln, i) => {
                    const vis = interpolate(frame, [ln.delay, ln.delay + 8], [0, 1], {
                      extrapolateLeft: "clamp",
                      extrapolateRight: "clamp",
                    });
                    const isLast = i === GNO_LINES.length - 1;
                    return (
                      <div
                        key={i}
                        style={{
                          opacity: vis,
                          fontFamily: FONTS.mono,
                          fontSize: 13.5,
                          lineHeight: 1.44,
                          color: ln.color,
                          minHeight: ln.text ? undefined : 6,
                          whiteSpace: "pre",
                        }}
                      >
                        {ln.text}
                        {isLast && cursorBlink ? " _" : ""}
                      </div>
                    );
                  })}
                </div>
              </div>

              <TargetBeacon xPct={80} yPct={28} num={1} label="1-Popup Adena Flow" delay={184} align="left" />
              <TargetBeacon xPct={80} yPct={84} num={2} label="On-Chain PoR Guard" delay={346} align="left" accent={COLORS.longTint} />
              <LightSheen startFrame={352} duration={26} borderRadius={16} />
            </div>
          </div>
        </div>
      </CameraRig>
    </SceneEnvelope>
  );
};
