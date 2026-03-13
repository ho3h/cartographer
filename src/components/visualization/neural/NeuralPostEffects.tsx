"use client";

import { EffectComposer, Bloom, Vignette, ChromaticAberration, Noise } from "@react-three/postprocessing";
import { BlendFunction } from "postprocessing";
import * as THREE from "three";

interface NeuralPostEffectsProps {
  performanceMode: boolean;
}

export default function NeuralPostEffects({
  performanceMode,
}: NeuralPostEffectsProps) {
  return (
    <EffectComposer multisampling={performanceMode ? 0 : 4}>
      <Bloom
        intensity={0.3}
        luminanceThreshold={0.2}
        luminanceSmoothing={0.9}
        mipmapBlur
        radius={0.8}
      />
      {!performanceMode ? (
        <ChromaticAberration
          blendFunction={BlendFunction.NORMAL}
          offset={new THREE.Vector2(0.0004, 0.0004)}
        />
      ) : <></>}
      {!performanceMode ? (
        <Noise
          premultiply
          blendFunction={BlendFunction.ADD}
          opacity={0.035}
        />
      ) : <></>}
      <Vignette darkness={0.5} offset={0.3} />
    </EffectComposer>
  );
}
