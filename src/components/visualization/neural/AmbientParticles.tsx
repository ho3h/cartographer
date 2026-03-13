"use client";

import { useRef, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

interface AmbientParticlesProps {
  count: number;
  bounds?: number;
  /** Pre-generated star positions (shared with ConstellationFlash). If not provided, generates its own. */
  starPositions?: Float32Array;
}

const ambientVertexShader = /* glsl */ `
  attribute float aSeed;
  attribute float aSize;

  uniform float uTime;

  varying float vAlpha;

  void main() {
    // Slow Brownian drift
    vec3 pos = position;
    pos.x += sin(uTime * 0.15 + aSeed * 6.28) * 0.8;
    pos.y += sin(uTime * 0.12 + aSeed * 4.17) * 0.5 + sin(uTime * 0.08) * 0.2;
    pos.z += cos(uTime * 0.13 + aSeed * 5.33) * 0.8;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);

    // Distance-based sizing
    gl_PointSize = aSize * (10.0 / -mvPosition.z);
    gl_PointSize = clamp(gl_PointSize, 0.8, 5.0);

    // Brighter with gentle variation — some stars twinkle more
    float twinkle = sin(uTime * 0.12 + aSeed * 3.14) * 0.06;
    float brightBoost = smoothstep(0.85, 1.0, aSeed) * 0.15; // top 15% of stars are extra bright
    vAlpha = 0.15 + twinkle + brightBoost;

    gl_Position = projectionMatrix * mvPosition;
  }
`;

const ambientFragmentShader = /* glsl */ `
  varying float vAlpha;

  void main() {
    float dist = length(gl_PointCoord - vec2(0.5));
    if (dist > 0.5) discard;
    float softness = 1.0 - smoothstep(0.1, 0.5, dist);
    // Pure white starlight
    vec3 color = vec3(1.0);
    gl_FragColor = vec4(color, vAlpha * softness);
  }
`;

/** Generate star positions — exported so NeuralScene can share with ConstellationFlash */
export function generateStarPositions(count: number, bounds: number): Float32Array {
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() - 0.5) * bounds * 2;
    pos[i * 3 + 1] = (Math.random() - 0.5) * bounds * 2;
    pos[i * 3 + 2] = (Math.random() - 0.5) * bounds * 2;
  }
  return pos;
}

export default function AmbientParticles({
  count = 8000,
  bounds = 20,
  starPositions: externalPositions,
}: AmbientParticlesProps) {
  const pointsRef = useRef<THREE.Points>(null);
  const materialRef = useRef<THREE.ShaderMaterial>(null);

  const { positions, seeds, sizes } = useMemo(() => {
    const pos = externalPositions ?? generateStarPositions(count, bounds);
    const sd = new Float32Array(count);
    const sz = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      sd[i] = Math.random();
      sz[i] = 0.5 + Math.random() * 1.5;
    }
    return { positions: pos, seeds: sd, sizes: sz };
  }, [count, bounds, externalPositions]);

  const shaderMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
        },
        vertexShader: ambientVertexShader,
        fragmentShader: ambientFragmentShader,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    []
  );

  useFrame(() => {
    if (materialRef.current) {
      materialRef.current.uniforms.uTime.value = performance.now() / 1000;
    }
  });

  return (
    <points ref={pointsRef} material={shaderMaterial}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-aSeed" args={[seeds, 1]} />
        <bufferAttribute attach="attributes-aSize" args={[sizes, 1]} />
      </bufferGeometry>
      <primitive object={shaderMaterial} ref={materialRef} attach="material" />
    </points>
  );
}
