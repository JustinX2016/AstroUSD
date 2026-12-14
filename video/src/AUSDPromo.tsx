import React from "react";
import { AbsoluteFill, Audio, Sequence, staticFile, useCurrentFrame } from "remotion";
import { CaptionBar } from "./components/CaptionBar";
import { ChromeHUD } from "./components/ChromeHUD";
import { CosmicBackdrop } from "./components/CosmicBackdrop";
import { COLORS } from "./design";
import { Scene1Intro } from "./scenes/Scene1Intro";
import { Scene2ProblemScale } from "./scenes/Scene2ProblemScale";
import { Scene3HighlightIsolatedCdp } from "./scenes/Scene3HighlightIsolatedCdp";
import { Scene4HighlightPorBreaker } from "./scenes/Scene4HighlightPorBreaker";
import { Scene5HighlightRateYield } from "./scenes/Scene5HighlightRateYield";
import { Scene6HighlightCappedPsm } from "./scenes/Scene6HighlightCappedPsm";
import { Scene7DevGuide } from "./scenes/Scene7DevGuide";
import { Scene8RoadmapOutro } from "./scenes/Scene8RoadmapOutro";
import { SCENES, TOTAL_FRAMES } from "./timeline.generated";

const SCENE_COMPONENTS: Record<string, React.FC> = {
  intro: Scene1Intro,
  "problem-scale": Scene2ProblemScale,
  "highlight-isolated-cdp": Scene3HighlightIsolatedCdp,
  "highlight-por-breaker": Scene4HighlightPorBreaker,
  "highlight-rate-yield": Scene5HighlightRateYield,
  "highlight-capped-psm": Scene6HighlightCappedPsm,
  "dev-guide": Scene7DevGuide,
  "roadmap-outro": Scene8RoadmapOutro,
};

export const AUSDPromo: React.FC = () => {
  const frame = useCurrentFrame();

  let currentAct = 1;
  for (const s of SCENES) {
    if (frame >= s.startFrame && frame < s.endFrame) {
      currentAct = s.act;
      break;
    }
  }
  if (frame >= TOTAL_FRAMES) currentAct = 4;

  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.bgVoid, overflow: "hidden" }}>
      <CosmicBackdrop act={currentAct} />

      {SCENES.map((s) => {
        const Comp = SCENE_COMPONENTS[s.id];
        if (!Comp) return null;
        return (
          <Sequence key={s.id} from={s.renderFrom} durationInFrames={s.renderDuration}>
            <Comp />
          </Sequence>
        );
      })}

      <ChromeHUD />
      <CaptionBar />

      <Audio src={staticFile("audio/master_mix.wav")} />
    </AbsoluteFill>
  );
};
