import React from 'react';
import { Composition } from 'remotion';
import { NeutralizationScene } from './scene/Scene';
import { DURATION_SEC, FPS } from './scene/storyboard';

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="Neutralization"
        component={NeutralizationScene}
        durationInFrames={DURATION_SEC * FPS}
        fps={FPS}
        width={1920}
        height={1080}
      />
    </>
  );
};