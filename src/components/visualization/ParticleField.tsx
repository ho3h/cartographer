import { useRef, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { SentimentValue } from "@/types";

const PARTICLES_PER_NODE = 6;
const MAX_PARTICLES = 200;
const PARTICLE_LIFETIME = 4.0;
const RISE_SPEED = 0.15;

const MOTE_COLORS = [
  new THREE.Color("#55aa55"), // green
  new THREE.Color("#44cc88"), // teal
  new THREE.Color("#88cc44"), // lime
  new THREE.Color("#338866"), // dark teal
];

interface ActiveNode {
  id: string;
  position: [number, number, number];
  sentiment?: SentimentValue;
}

interface ParticleFieldProps {
  activeNodes: ActiveNode[];
  performanceMode?: boolean;
}

interface ParticleData {
  positions: Float32Array;
  colors: Float32Array;
  alphas: Float32Array;
  velocities: Float32Array;
  lifetimes: Float32Array;
  maxLifetimes: Float32Array;
}

function initParticles(count: number): ParticleData {
  return {
    positions: new Float32Array(count * 3),
    colors: new Float32Array(count * 3),
    alphas: new Float32Array(count),
    velocities: new Float32Array(count * 3),
    lifetimes: new Float32Array(count),
    maxLifetimes: new Float32Array(count),
  };
}

function spawnParticle(
  data: ParticleData,
  index: number,
  position: [number, number, number],
) {
  const i3 = index * 3;
  const color = MOTE_COLORS[Math.floor(Math.random() * MOTE_COLORS.length)];

  // Position with slight randomness
  data.positions[i3] = position[0] + (Math.random() - 0.5) * 0.5;
  data.positions[i3 + 1] = position[1];
  data.positions[i3 + 2] = position[2] + (Math.random() - 0.5) * 0.5;

  // Color
  data.colors[i3] = color.r;
  data.colors[i3 + 1] = color.g;
  data.colors[i3 + 2] = color.b;

  // Velocity: gentle upward drift
  data.velocities[i3] = 0; // lateral drift handled by sinusoidal in animation
  data.velocities[i3 + 1] = RISE_SPEED * (0.5 + Math.random() * 0.5);
  data.velocities[i3 + 2] = 0;

  // Lifetime
  const maxLife = PARTICLE_LIFETIME * (0.5 + Math.random() * 0.5);
  data.lifetimes[index] = maxLife;
  data.maxLifetimes[index] = maxLife;
  data.alphas[index] = 1.0;
}

export default function ParticleField({
  activeNodes,
  performanceMode = false,
}: ParticleFieldProps) {
  const pointsRef = useRef<THREE.Points>(null);
  const particlesPerNode = performanceMode ? 5 : PARTICLES_PER_NODE;
  const maxParticles = performanceMode ? 180 : MAX_PARTICLES;

  const totalParticles = Math.min(
    activeNodes.length * particlesPerNode,
    maxParticles
  );

  const particleData = useMemo(
    () => initParticles(Math.max(totalParticles, 1)),
    [totalParticles]
  );

  // Spawn initial particles
  useMemo(() => {
    let idx = 0;
    for (const node of activeNodes) {
      for (let p = 0; p < particlesPerNode && idx < totalParticles; p++, idx++) {
        spawnParticle(particleData, idx, node.position);
        // Stagger initial lifetimes so they don't all spawn at once
        particleData.lifetimes[idx] *= Math.random();
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeNodes, totalParticles, particlesPerNode]);

  const shaderMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {},
        vertexShader: `
          attribute float alpha;
          attribute vec3 particleColor;
          varying float vAlpha;
          varying vec3 vColor;
          void main() {
            vAlpha = alpha;
            vColor = particleColor;
            vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = 2.5 * (5.0 / -mvPosition.z);
            gl_PointSize = clamp(gl_PointSize, 1.0, 6.0);
            gl_Position = projectionMatrix * mvPosition;
          }
        `,
        fragmentShader: `
          varying float vAlpha;
          varying vec3 vColor;
          void main() {
            float dist = length(gl_PointCoord - vec2(0.5));
            if (dist > 0.5) discard;
            float softness = 1.0 - smoothstep(0.15, 0.5, dist);
            gl_FragColor = vec4(vColor, vAlpha * softness * 0.6);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.NormalBlending,
      }),
    []
  );

  const posArray = useMemo(
    () => new Float32Array(Math.max(totalParticles, 1) * 3),
    [totalParticles]
  );
  const alphaArray = useMemo(
    () => new Float32Array(Math.max(totalParticles, 1)),
    [totalParticles]
  );
  const colorArray = useMemo(
    () => new Float32Array(Math.max(totalParticles, 1) * 3),
    [totalParticles]
  );

  // Animate particles each frame
  useFrame((_, delta) => {
    if (!pointsRef.current || totalParticles === 0) return;

    const geo = pointsRef.current.geometry;
    const time = performance.now() / 1000;

    for (let i = 0; i < totalParticles; i++) {
      const i3 = i * 3;

      // Count down lifetime
      particleData.lifetimes[i] -= delta;

      if (particleData.lifetimes[i] <= 0) {
        // Respawn at a random active node
        if (activeNodes.length > 0) {
          const node = activeNodes[Math.floor(Math.random() * activeNodes.length)];
          spawnParticle(particleData, i, node.position);
        }
        continue;
      }

      // Move: gentle rise + sinusoidal lateral drift
      particleData.positions[i3] += Math.sin(time + i * 0.7) * 0.02 * delta;
      particleData.positions[i3 + 1] += particleData.velocities[i3 + 1] * delta;
      particleData.positions[i3 + 2] += Math.cos(time + i * 1.1) * 0.02 * delta;

      // Fade out quadratically
      const lifeRatio = particleData.lifetimes[i] / particleData.maxLifetimes[i];
      particleData.alphas[i] = lifeRatio * lifeRatio;
    }

    // Update geometry attributes
    const posAttr = geo.getAttribute("position") as THREE.BufferAttribute;
    const alphaAttr = geo.getAttribute("alpha") as THREE.BufferAttribute;
    const colorAttr = geo.getAttribute("particleColor") as THREE.BufferAttribute;

    (posAttr.array as Float32Array).set(particleData.positions.subarray(0, totalParticles * 3));
    (alphaAttr.array as Float32Array).set(particleData.alphas.subarray(0, totalParticles));
    (colorAttr.array as Float32Array).set(particleData.colors.subarray(0, totalParticles * 3));

    posAttr.needsUpdate = true;
    alphaAttr.needsUpdate = true;
    colorAttr.needsUpdate = true;
  });

  if (totalParticles === 0) return null;

  return (
    <points ref={pointsRef} material={shaderMaterial}>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          args={[posArray, 3]}
        />
        <bufferAttribute
          attach="attributes-alpha"
          args={[alphaArray, 1]}
        />
        <bufferAttribute
          attach="attributes-particleColor"
          args={[colorArray, 3]}
        />
      </bufferGeometry>
    </points>
  );
}
