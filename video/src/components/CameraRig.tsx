import React from "react";
import { useCurrentFrame } from "remotion";

interface CameraRigProps {
  x?: number;
  y?: number;
  scale?: number;
  rotateX?: number;
  rotateY?: number;
  rotateZ?: number;
  driftAmp?: number;
  children: React.ReactNode;
}

export const CameraRig: React.FC<CameraRigProps> = ({
  x = 0,
  y = 0,
  scale = 1,
  rotateX = 0,
  rotateY = 0,
  rotateZ = 0,
  driftAmp = 3.2,
  children,
}) => {
  const frame = useCurrentFrame();

  const driftX = Math.sin(frame * 0.024) * driftAmp;
  const driftY = Math.cos(frame * 0.018) * (driftAmp * 0.65);
  const driftRot = Math.sin(frame * 0.013) * 0.12;

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        perspective: 1600,
        transformStyle: "preserve-3d",
        overflow: "visible",
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          transformStyle: "preserve-3d",
          transform: [
            `translate3d(${(x + driftX).toFixed(2)}px, ${(y + driftY).toFixed(2)}px, 0px)`,
            `scale(${scale.toFixed(4)})`,
            `rotateX(${rotateX.toFixed(3)}deg)`,
            `rotateY(${rotateY.toFixed(3)}deg)`,
            `rotateZ(${(rotateZ + driftRot).toFixed(3)}deg)`,
          ].join(" "),
          transformOrigin: "50% 50%",
        }}
      >
        {children}
      </div>
    </div>
  );
};

interface ParallaxLayerProps {
  depth?: number;
  x?: number;
  y?: number;
  style?: React.CSSProperties;
  children: React.ReactNode;
}

export const ParallaxLayer: React.FC<ParallaxLayerProps> = ({
  depth = 1,
  x = 0,
  y = 0,
  style,
  children,
}) => {
  const frame = useCurrentFrame();
  const px = x + Math.sin(frame * 0.021) * 2.4 * depth;
  const py = y + Math.cos(frame * 0.016) * 1.6 * depth;
  return (
    <div
      style={{
        transform: `translate3d(${px.toFixed(2)}px, ${py.toFixed(2)}px, 0px)`,
        ...style,
      }}
    >
      {children}
    </div>
  );
};
