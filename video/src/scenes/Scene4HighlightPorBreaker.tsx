import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { CameraRig } from "../components/CameraRig";
import { LightSheen, RevealLine, SceneEnvelope, TargetBeacon, TokenIcon } from "../components/MotionEffects";
import { CINEMA_EASE, COLORS, FONTS, HERO_SPRING } from "../design";
import { TRANSITION_FRAMES } from "../timeline.generated";

const RESERVES = [
  { id: "WETH_BRIDGE", type: "BRIDGED wETH", custodian: "Union-ZK-IBC-Demo", baseRatio: "100.80%" },
  { id: "IBCUSDC_BRIDGE", type: "BRIDGED ibcUSDC", custodian: "Union-ZK-IBC-Demo", baseRatio: "101.00%" },
];

export const Scene4HighlightPorBreaker: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();

  const leftSpring = spring({ frame: Math.max(0, frame - 8), fps, config: HERO_SPRING });
  const rightSpring = spring({ frame: Math.max(0, frame - 18), fps, config: HERO_SPRING });

  // Phase timings across ~621 frames:
  // 0..200: healthy 100.80% -> 200..390: bridge exploit drops to 92.00% (AUTO-PAUSED!) -> 390..490: REVERSE REWIND recovery back to 100.80% OPEN
  const tripStart = Math.round(durationInFrames * 0.30);
  const tripHold = Math.round(durationInFrames * 0.64);
  const recoverEnd = Math.round(durationInFrames * 0.79);

  const ratioVal =
    frame < tripStart
      ? interpolate(frame, [14, 70], [100.0, 100.8], { easing: CINEMA_EASE, extrapolateLeft: "clamp", extrapolateRight: "clamp" })
      : frame < tripHold
        ? interpolate(frame, [tripStart, tripStart + 44], [100.8, 92.0], { easing: CINEMA_EASE, extrapolateLeft: "clamp", extrapolateRight: "clamp" })
        : interpolate(frame, [tripHold, recoverEnd], [92.0, 100.8], { easing: CINEMA_EASE, extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  const isTripped = ratioVal < 100.0;
  const isRewinding = frame >= tripHold && frame < recoverEnd;
  const gaugeAccent = isTripped ? COLORS.shortTint : COLORS.longTint;
  const gaugeNorm = Math.max(0, Math.min(1, (ratioVal - 90) / 14));
  const arcLen = 282.7;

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
              <span style={{ fontFamily: FONTS.mono, fontSize: 13.5, fontWeight: 700, letterSpacing: "0.14em", color: COLORS.longTint }}>
                HIGHLIGHT 02 · POR_V2 BRIDGE CIRCUIT BREAKER
              </span>
            </RevealLine>
            <RevealLine delay={10} distance={42}>
              <h2 style={{ margin: 0, fontFamily: FONTS.display, fontSize: 52, fontWeight: 800, letterSpacing: "-0.03em", color: COLORS.textPrimary }}>
                Automated Solvency.{" "}
                <span
                  style={{
                    background: `linear-gradient(90deg, ${COLORS.longTint}, ${COLORS.cyan})`,
                    WebkitBackgroundClip: "text",
                    WebkitTextFillColor: "transparent",
                  }}
                >
                  One-Block Protection.
                </span>
              </h2>
            </RevealLine>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1.06fr 0.94fr", gap: 26, flex: 1, minHeight: 0 }}>
            {/* LEFT PANEL: Live PoR Backing Gauge + Reverse-Rewind Recovery */}
            <div
              style={{
                position: "relative",
                borderRadius: 16,
                background: "rgba(12, 14, 20, 0.92)",
                border: `1.5px solid ${isTripped ? "rgba(239,68,68,0.62)" : "rgba(52,211,153,0.42)"}`,
                boxShadow: isTripped ? "0 24px 70px rgba(239, 68, 68, 0.22)" : "0 24px 60px rgba(0, 0, 0, 0.52)",
                padding: "24px 26px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                opacity: leftSpring,
                transform: `translate3d(0, ${interpolate(leftSpring, [0, 1], [30, 0]).toFixed(2)}px, 0)`,
                overflow: "hidden",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                <div>
                  <div style={{ fontFamily: FONTS.mono, fontSize: 11.5, fontWeight: 700, color: COLORS.longTint }}>
                    POR_V2 REALM · 3-OF-4 ED25519 QUORUM
                  </div>
                  <h3 style={{ margin: "4px 0 0", fontFamily: FONTS.display, fontSize: 26, fontWeight: 700, color: COLORS.textPrimary }}>
                    Pre-Mint Bridge Solvency Check
                  </h3>
                </div>
                <span
                  style={{
                    padding: "6px 12px",
                    borderRadius: 8,
                    background: isTripped ? COLORS.shortSoft : COLORS.longSoft,
                    border: `1px solid ${gaugeAccent}`,
                    fontFamily: FONTS.mono,
                    fontSize: 12,
                    fontWeight: 800,
                    color: gaugeAccent,
                  }}
                >
                  {isRewinding
                    ? "◀◀ REWINDING / RESTORED"
                    : isTripped
                      ? "AUTO-PAUSED (<100%)"
                      : "MINT GUARD OPEN"}
                </span>
              </div>

              {/* Semicircular PoR Backing Gauge */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 24 }}>
                <svg width="248" height="150" viewBox="0 0 248 150">
                  <path
                    d="M 32 126 A 92 92 0 0 1 216 126"
                    fill="none"
                    stroke="rgba(255,255,255,0.08)"
                    strokeWidth="16"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 32 126 A 92 92 0 0 1 216 126"
                    fill="none"
                    stroke={gaugeAccent}
                    strokeWidth="16"
                    strokeLinecap="round"
                    strokeDasharray={arcLen}
                    strokeDashoffset={arcLen * (1 - gaugeNorm)}
                  />
                  <text x="124" y="96" textAnchor="middle" fill={COLORS.textPrimary} fontFamily={FONTS.display} fontSize="34" fontWeight="800">
                    {ratioVal.toFixed(2)}%
                  </text>
                  <text x="124" y="122" textAnchor="middle" fill={COLORS.textMuted} fontFamily={FONTS.mono} fontSize="11.5" fontWeight="700">
                    MIN FLOOR: 100.00%
                  </text>
                </svg>

                <div style={{ display: "flex", flexDirection: "column", gap: 10, flex: 1 }}>
                  {RESERVES.map((r, i) => {
                    const liveStr = i === 0 ? `${ratioVal.toFixed(2)}%` : r.baseRatio;
                    const rowTripped = i === 0 && isTripped;
                    return (
                      <div
                        key={r.id}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          padding: "11px 14px",
                          borderRadius: 10,
                          background: rowTripped ? "rgba(239,68,68,0.10)" : "rgba(255,255,255,0.03)",
                          border: `1px solid ${rowTripped ? "rgba(239,68,68,0.45)" : "rgba(255,255,255,0.08)"}`,
                          fontFamily: FONTS.mono,
                          fontSize: 12,
                        }}
                      >
                        <div>
                          <div style={{ color: COLORS.textPrimary, fontWeight: 800 }}>{r.id}</div>
                          <div style={{ color: COLORS.textMuted, fontSize: 10.5, marginTop: 2 }}>{r.type} · {r.custodian}</div>
                        </div>
                        <span style={{ color: rowTripped ? COLORS.shortTint : COLORS.longTint, fontWeight: 800, fontSize: 14 }}>
                          {liveStr}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div
                style={{
                  padding: "11px 14px",
                  borderRadius: 10,
                  background: isTripped ? "rgba(239,68,68,0.10)" : "rgba(255,255,255,0.03)",
                  border: `1px solid ${isTripped ? "rgba(239,68,68,0.40)" : "rgba(255,255,255,0.08)"}`,
                  fontFamily: FONTS.mono,
                  fontSize: 12,
                  color: isTripped ? COLORS.shortTint : COLORS.textSecondary,
                }}
              >
                {isTripped
                  ? "por_v2.AssertMintAllowed(\"WETH_BRIDGE\", 0) -> ErrBridgeUnhealthy (wETH Blocked)"
                  : "por_v2.AssertMintAllowed(\"WETH_BRIDGE\", 0) -> (true, \"ok\")"}
              </div>

              <TargetBeacon
                xPct={28}
                yPct={34}
                num="!"
                label={isTripped ? "92% Exploit Blocked!" : "Reserves Healthy"}
                delay={tripStart + 18}
                align="right"
                accent={isTripped ? COLORS.shortTint : COLORS.longTint}
              />
              <LightSheen startFrame={recoverEnd} duration={28} borderRadius={16} color="rgba(52,211,153,0.30)" />
            </div>

            {/* RIGHT PANEL: Branch Isolation Proof During Exploit */}
            <div
              style={{
                borderRadius: 16,
                background: "rgba(12, 14, 20, 0.92)",
                border: "1px solid rgba(59, 130, 246, 0.36)",
                boxShadow: "0 24px 60px rgba(0, 0, 0, 0.52)",
                padding: "24px 26px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                opacity: rightSpring,
                transform: `translate3d(0, ${interpolate(rightSpring, [0, 1], [30, 0]).toFixed(2)}px, 0)`,
              }}
            >
              <div>
                <div style={{ fontFamily: FONTS.mono, fontSize: 11.5, fontWeight: 700, color: COLORS.cyan }}>
                  CONTAINMENT IN ACTION
                </div>
                <h3 style={{ margin: "4px 0 0", fontFamily: FONTS.display, fontSize: 26, fontWeight: 700, color: COLORS.textPrimary }}>
                  Native GNOT Stays 100% Unfazed
                </h3>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                {/* Bridged wETH Status Card */}
                <div
                  style={{
                    padding: "16px 18px",
                    borderRadius: 12,
                    background: isTripped ? "rgba(239,68,68,0.09)" : "rgba(34,211,238,0.08)",
                    border: `1px solid ${isTripped ? "rgba(239,68,68,0.50)" : "rgba(34,211,238,0.40)"}`,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <TokenIcon symbol="ETH" size={38} />
                    <div>
                      <div style={{ fontFamily: FONTS.display, fontSize: 19, fontWeight: 700, color: COLORS.textPrimary }}>wETH Vaults</div>
                      <div style={{ fontFamily: FONTS.sans, fontSize: 13, color: COLORS.textSecondary }}>
                        {isTripped ? "OpenVaultGRC20 & Mint halted immediately" : "Normal borrow & mint operations active"}
                      </div>
                    </div>
                  </div>
                  <span style={{ fontFamily: FONTS.mono, fontSize: 12, fontWeight: 800, color: isTripped ? COLORS.shortTint : COLORS.longTint }}>
                    {isTripped ? "FROZEN" : "ACTIVE"}
                  </span>
                </div>

                {/* Native GNOT Status Card (Always Green) */}
                <div
                  style={{
                    padding: "16px 18px",
                    borderRadius: 12,
                    background: "rgba(16,185,129,0.10)",
                    border: "1px solid rgba(52,211,153,0.48)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <TokenIcon symbol="GNOT" size={38} />
                    <div>
                      <div style={{ fontFamily: FONTS.display, fontSize: 19, fontWeight: 700, color: COLORS.textPrimary }}>Native GNOT Vaults</div>
                      <div style={{ fontFamily: FONTS.sans, fontSize: 13, color: COLORS.textSecondary }}>
                        Open, adjust, repay &amp; SP yield continue uninterrupted
                      </div>
                    </div>
                  </div>
                  <span style={{ fontFamily: FONTS.mono, fontSize: 12, fontWeight: 800, color: COLORS.longTint }}>
                    100% OPEN
                  </span>
                </div>
              </div>

              <div style={{ padding: "14px 16px", borderRadius: 12, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.09)" }}>
                <div style={{ fontFamily: FONTS.mono, fontSize: 11.5, fontWeight: 700, color: COLORS.warnTint }}>
                  GRACEFUL RECOVERY · TRIGGERBRANCHSHUTDOWN()
                </div>
                <div style={{ fontFamily: FONTS.sans, fontSize: 13.5, color: COLORS.textSecondary, marginTop: 4, lineHeight: 1.45 }}>
                  Users keep CloseVault &amp; Repay active during pauses, or redeem proportionally at par if a compromised branch winds down.
                </div>
              </div>
            </div>
          </div>
        </div>
      </CameraRig>
    </SceneEnvelope>
  );
};
