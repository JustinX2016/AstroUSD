import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { CameraRig } from "../components/CameraRig";
import { LightSheen, RevealLine, SceneEnvelope, TargetBeacon, TokenIcon } from "../components/MotionEffects";
import { CINEMA_EASE, COLORS, FONTS, HERO_SPRING } from "../design";
import { TRANSITION_FRAMES } from "../timeline.generated";

export const Scene3HighlightIsolatedCdp: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const leftSpring = spring({ frame: Math.max(0, frame - 10), fps, config: HERO_SPRING });
  const wallSpring = spring({ frame: Math.max(0, frame - 26), fps, config: HERO_SPRING });
  const rightSpring = spring({ frame: Math.max(0, frame - 22), fps, config: HERO_SPRING });
  const hookSpring = spring({ frame: Math.max(0, frame - 90), fps, config: HERO_SPRING });

  const shieldScan = ((frame * 2.2) % 100);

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
            gap: 20,
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <RevealLine delay={4} distance={20}>
              <span style={{ fontFamily: FONTS.mono, fontSize: 13.5, fontWeight: 700, letterSpacing: "0.14em", color: COLORS.cyan }}>
                HIGHLIGHT 01 · ISOLATED MULTI-BRANCH CDPS
              </span>
            </RevealLine>
            <RevealLine delay={10} distance={42}>
              <h2 style={{ margin: 0, fontFamily: FONTS.display, fontSize: 52, fontWeight: 800, letterSpacing: "-0.03em", color: COLORS.textPrimary }}>
                Strict Risk Quarantine.{" "}
                <span
                  style={{
                    background: `linear-gradient(90deg, ${COLORS.cyan}, ${COLORS.brandTint})`,
                    WebkitBackgroundClip: "text",
                    WebkitTextFillColor: "transparent",
                  }}
                >
                  Zero Cross-Contagion.
                </span>
              </h2>
            </RevealLine>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 120px 1fr",
              gap: 16,
              flex: 1,
              minHeight: 0,
              alignItems: "stretch",
            }}
          >
            {/* BRANCH 1: NATIVE UGNOT */}
            <div
              style={{
                position: "relative",
                borderRadius: 18,
                background: "rgba(12, 14, 20, 0.92)",
                border: "1.5px solid rgba(59, 130, 246, 0.45)",
                boxShadow: "0 24px 60px rgba(8, 71, 247, 0.20)",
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
                <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                  <TokenIcon symbol="GNOT" size={44} />
                  <div>
                    <div style={{ fontFamily: FONTS.mono, fontSize: 11.5, fontWeight: 700, color: COLORS.brandTint }}>
                      BRANCH 01 · NATIVE L1
                    </div>
                    <h3 style={{ margin: "2px 0 0", fontFamily: FONTS.display, fontSize: 27, fontWeight: 800, color: COLORS.textPrimary }}>
                      Native GNOT Vaults
                    </h3>
                  </div>
                </div>
                <span style={{ padding: "5px 12px", borderRadius: 999, background: COLORS.longSoft, border: "1px solid rgba(52,211,153,0.45)", fontFamily: FONTS.mono, fontSize: 11.5, fontWeight: 800, color: COLORS.longTint }}>
                  NO BRIDGE RISK
                </span>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
                {[
                  { k: "MCR FLOOR", v: "150%", c: COLORS.textPrimary },
                  { k: "RECOVERY CCR", v: "180%", c: COLORS.brandTint },
                  { k: "LIVE ONYX TCR", v: "243.0%", c: COLORS.longTint },
                ].map((stat) => (
                  <div key={stat.k} style={{ padding: "12px 14px", borderRadius: 11, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)" }}>
                    <div style={{ fontFamily: FONTS.mono, fontSize: 10.5, color: COLORS.textMuted, fontWeight: 700 }}>{stat.k}</div>
                    <div style={{ fontFamily: FONTS.display, fontSize: 28, fontWeight: 800, color: stat.c, marginTop: 4 }}>{stat.v}</div>
                  </div>
                ))}
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {[
                  "Isolated ugnot Stability Pool & Debt Cap ($500K)",
                  "Direct native ugnot OriginSend — zero wrapper approvals",
                  "Unaffected even if every bridged asset pauses",
                ].map((line) => (
                  <div key={line} style={{ display: "flex", alignItems: "center", gap: 10, fontFamily: FONTS.sans, fontSize: 14.5, color: COLORS.textSecondary }}>
                    <span style={{ color: COLORS.cyan, fontWeight: 800 }}>✓</span>
                    <span>{line}</span>
                  </div>
                ))}
              </div>

              <div style={{ padding: "10px 14px", borderRadius: 10, background: COLORS.brandSoft, border: "1px solid rgba(59,130,246,0.35)", fontFamily: FONTS.mono, fontSize: 12, color: COLORS.brandTint }}>
                cdp_engine.OpenVaultUgnot(mintAusd, rateBps, packedObs)
              </div>
              <LightSheen startFrame={54} duration={26} borderRadius={18} />
            </div>

            {/* CENTER QUARANTINE FIREWALL */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 12,
                opacity: wallSpring,
              }}
            >
              <div
                style={{
                  position: "relative",
                  width: 6,
                  flex: 1,
                  borderRadius: 99,
                  background: "linear-gradient(180deg, rgba(34,211,238,0.18), rgba(8,71,247,0.85), rgba(34,211,238,0.18))",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    position: "absolute",
                    left: -2,
                    right: -2,
                    top: `${shieldScan}%`,
                    height: 36,
                    background: `linear-gradient(180deg, transparent, ${COLORS.cyan}, transparent)`,
                  }}
                />
              </div>
              <div
                style={{
                  padding: "8px 10px",
                  borderRadius: 10,
                  background: "rgba(9, 13, 24, 0.95)",
                  border: "1.5px solid rgba(34, 211, 238, 0.52)",
                  fontFamily: FONTS.mono,
                  fontSize: 10.5,
                  fontWeight: 800,
                  color: COLORS.cyan,
                  textAlign: "center",
                  lineHeight: 1.35,
                  letterSpacing: "0.06em",
                }}
              >
                RISK
                <br />
                FIREWALL
              </div>
              <div
                style={{
                  position: "relative",
                  width: 6,
                  flex: 1,
                  borderRadius: 99,
                  background: "linear-gradient(180deg, rgba(34,211,238,0.18), rgba(8,71,247,0.85), rgba(34,211,238,0.18))",
                }}
              />
            </div>

            {/* BRANCH 2: BRIDGED WETH */}
            <div
              style={{
                position: "relative",
                borderRadius: 18,
                background: "rgba(12, 14, 20, 0.92)",
                border: "1.5px solid rgba(34, 211, 238, 0.45)",
                boxShadow: "0 24px 60px rgba(0, 0, 0, 0.55)",
                padding: "24px 26px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                opacity: rightSpring,
                transform: `translate3d(0, ${interpolate(rightSpring, [0, 1], [30, 0]).toFixed(2)}px, 0)`,
                overflow: "hidden",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                  <TokenIcon symbol="ETH" size={44} />
                  <div>
                    <div style={{ fontFamily: FONTS.mono, fontSize: 11.5, fontWeight: 700, color: COLORS.cyan }}>
                      BRANCH 02 · BRIDGED GRC-20
                    </div>
                    <h3 style={{ margin: "2px 0 0", fontFamily: FONTS.display, fontSize: 27, fontWeight: 800, color: COLORS.textPrimary }}>
                      Bridged wETH Vaults
                    </h3>
                  </div>
                </div>
                <span style={{ padding: "5px 12px", borderRadius: 999, background: COLORS.cyanSoft, border: "1px solid rgba(34,211,238,0.45)", fontFamily: FONTS.mono, fontSize: 11.5, fontWeight: 800, color: COLORS.cyan }}>
                  POR 100.80%
                </span>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
                {[
                  { k: "MCR FLOOR", v: "125%", c: COLORS.textPrimary },
                  { k: "RECOVERY CCR", v: "150%", c: COLORS.cyan },
                  { k: "LIVE ONYX TCR", v: "223.6%", c: COLORS.longTint },
                ].map((stat) => (
                  <div key={stat.k} style={{ padding: "12px 14px", borderRadius: 11, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)" }}>
                    <div style={{ fontFamily: FONTS.mono, fontSize: 10.5, color: COLORS.textMuted, fontWeight: 700 }}>{stat.k}</div>
                    <div style={{ fontFamily: FONTS.display, fontSize: 28, fontWeight: 800, color: stat.c, marginTop: 4 }}>{stat.v}</div>
                  </div>
                ))}
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {[
                  "Isolated weth Stability Pool & per-mint por_v2 guard",
                  "Pre-post GRC-20 balance-delta verification on every deposit",
                  "Permissionless Shutdown & proportional par redemption",
                ].map((line) => (
                  <div key={line} style={{ display: "flex", alignItems: "center", gap: 10, fontFamily: FONTS.sans, fontSize: 14.5, color: COLORS.textSecondary }}>
                    <span style={{ color: COLORS.longTint, fontWeight: 800 }}>✓</span>
                    <span>{line}</span>
                  </div>
                ))}
              </div>

              <div style={{ padding: "10px 14px", borderRadius: 10, background: COLORS.cyanSoft, border: "1px solid rgba(34,211,238,0.35)", fontFamily: FONTS.mono, fontSize: 12, color: COLORS.cyan }}>
                por_guard.AssertBridgeHealthy("WETH_BRIDGE")
              </div>

              <TargetBeacon xPct={86} yPct={16} num={1} label="PoR Attested" delay={62} align="left" />
              <LightSheen startFrame={72} duration={26} borderRadius={18} color="rgba(34,211,238,0.24)" />
            </div>
          </div>

          {/* PHASE 2 PRE-WIRED ADAPTER BAR */}
          <div
            style={{
              opacity: hookSpring,
              transform: `translate3d(0, ${interpolate(hookSpring, [0, 1], [18, 0]).toFixed(2)}px, 0)`,
              padding: "14px 22px",
              borderRadius: 14,
              background: "rgba(167, 139, 250, 0.12)",
              border: "1px solid rgba(167, 139, 250, 0.42)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <span style={{ padding: "4px 10px", borderRadius: 8, background: COLORS.violetSoft, border: "1px solid rgba(167,139,250,0.5)", fontFamily: FONTS.mono, fontSize: 11.5, fontWeight: 800, color: COLORS.violet }}>
                PHASE 2 HOOK READY
              </span>
              <span style={{ fontFamily: FONTS.display, fontSize: 18, fontWeight: 700, color: COLORS.textPrimary }}>
                Self-Repaying GnoSwap CLMM LP NFT Vaults
              </span>
            </div>
            <span style={{ fontFamily: FONTS.mono, fontSize: 12.5, color: COLORS.violet }}>
              CollateralPositionAdapter · HarvestAndRepay()
            </span>
          </div>
        </div>
      </CameraRig>
    </SceneEnvelope>
  );
};
