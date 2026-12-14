import React from "react";
import { Composition } from "remotion";
import { AUSDPromo } from "./AUSDPromo";
import { FPS, HEIGHT, TOTAL_FRAMES, WIDTH } from "./timeline.generated";

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="AUSDPromo"
      component={AUSDPromo}
      durationInFrames={TOTAL_FRAMES}
      fps={FPS}
      width={WIDTH}
      height={HEIGHT}
    />
  );
};
