"use client";

import { useThree } from "@react-three/fiber";
import { EffectComposer, Vignette, BrightnessContrast, HueSaturation } from "@react-three/postprocessing";

export default function PostEffects() {
  const { gl } = useThree();

  // Guard against null/lost WebGL context — EffectComposer crashes if context is gone
  const ctx = gl.getContext();
  if (!ctx || (ctx as WebGLRenderingContext).isContextLost?.()) {
    return null;
  }

  return (
    <EffectComposer>
      <BrightnessContrast brightness={0.02} contrast={0.08} />
      <HueSaturation hue={0.03} saturation={-0.15} />
      <Vignette darkness={0.35} offset={0.5} />
    </EffectComposer>
  );
}
