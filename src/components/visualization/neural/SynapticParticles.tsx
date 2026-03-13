"use client";

import { useRef, useMemo, useEffect } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

interface PathData {
  edgeKey: string;
  points: THREE.Vector3[]; // sampled path positions (8+ points along curve)
}

interface SynapticParticlesProps {
  paths: PathData[];
  burstEdges: Set<string>;
  maxParticles: number;
  burstSize: number;
  periodicSize: number;
}

const MAX_POOL = 15000;

// Particles follow curved paths using 4 control points + cubic Bezier in vertex shader
const synapticVertexShader = /* glsl */ `
  attribute float aBirthTime;
  attribute float aLifetime;
  attribute float aSize;
  attribute vec3 aP0;
  attribute vec3 aP1;
  attribute vec3 aP2;
  attribute vec3 aP3;
  attribute float aSpeed;
  attribute vec3 aColor;
  attribute vec2 aOffset;

  uniform float uTime;

  varying float vAlpha;
  varying vec3 vColor;

  // Cubic Bezier interpolation
  vec3 bezier(vec3 p0, vec3 p1, vec3 p2, vec3 p3, float t) {
    float u = 1.0 - t;
    return u*u*u*p0 + 3.0*u*u*t*p1 + 3.0*u*t*t*p2 + t*t*t*p3;
  }

  void main() {
    float age = uTime - aBirthTime;
    float lifeRatio = age / aLifetime;

    if (lifeRatio > 1.0 || lifeRatio < 0.0) {
      gl_Position = vec4(99999.0, 99999.0, 99999.0, 1.0);
      gl_PointSize = 0.0;
      return;
    }

    // Progress along the curve
    float t = clamp(age * aSpeed, 0.0, 1.0);

    // Follow curved path
    vec3 pos = bezier(aP0, aP1, aP2, aP3, t);

    // Slight perpendicular offset for visual spread
    float spread = (1.0 - abs(t * 2.0 - 1.0)) * 0.1;
    pos.x += aOffset.x * spread;
    pos.y += aOffset.y * spread;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);

    // Distance-based sizing
    gl_PointSize = aSize * (10.0 / -mvPosition.z);
    gl_PointSize = clamp(gl_PointSize, 0.5, 8.0);

    // Fade in/out: smoother transition for organic flow
    vAlpha = smoothstep(0.0, 0.2, lifeRatio) * smoothstep(1.0, 0.6, lifeRatio);
    vColor = aColor;

    gl_Position = projectionMatrix * mvPosition;
  }
`;

const synapticFragmentShader = /* glsl */ `
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    float dist = length(gl_PointCoord - vec2(0.5));
    if (dist > 0.5) discard;
    
    // Outer colored halo
    float softness = 1.0 - smoothstep(0.05, 0.5, dist);
    
    // Hot white core
    float core = 1.0 - smoothstep(0.0, 0.15, dist);
    
    // Combine core and halo
    vec3 finalColor = mix(vColor, vec3(1.0), core * 0.85);

    // Boost alpha for the core to make it punch through the bloom
    float finalAlpha = vAlpha * softness * (1.0 + core * 0.5);

    gl_FragColor = vec4(finalColor, finalAlpha);
  }
`;

// Particle pool management
interface ParticlePool {
  birthTimes: Float32Array;
  lifetimes: Float32Array;
  sizes: Float32Array;
  p0: Float32Array;
  p1: Float32Array;
  p2: Float32Array;
  p3: Float32Array;
  speeds: Float32Array;
  colors: Float32Array;
  offsets: Float32Array;
  freeList: number[];
  activeCount: number;
}

function createPool(maxSize: number): ParticlePool {
  return {
    birthTimes: new Float32Array(maxSize),
    lifetimes: new Float32Array(maxSize),
    sizes: new Float32Array(maxSize),
    p0: new Float32Array(maxSize * 3),
    p1: new Float32Array(maxSize * 3),
    p2: new Float32Array(maxSize * 3),
    p3: new Float32Array(maxSize * 3),
    speeds: new Float32Array(maxSize),
    colors: new Float32Array(maxSize * 3),
    offsets: new Float32Array(maxSize * 2),
    freeList: Array.from({ length: maxSize }, (_, i) => i),
    activeCount: 0,
  };
}

/**
 * Fit sampled curve points to 4 cubic Bezier control points.
 */
function fitBezierControlPoints(
  points: THREE.Vector3[]
): [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3] {
  const p0 = points[0];
  const p3 = points[points.length - 1];

  if (points.length <= 2) {
    const p1 = p0.clone().lerp(p3, 1 / 3);
    const p2 = p0.clone().lerp(p3, 2 / 3);
    return [p0, p1, p2, p3];
  }

  // Use points at ~1/3 and ~2/3 as guides, push control points outward
  const idx1 = Math.floor(points.length / 3);
  const idx2 = Math.floor((points.length * 2) / 3);
  const mid1 = points[idx1];
  const mid2 = points[idx2];

  const p1 = mid1
    .clone()
    .multiplyScalar(1.5)
    .sub(p0.clone().multiplyScalar(0.25))
    .sub(p3.clone().multiplyScalar(0.25));
  const p2 = mid2
    .clone()
    .multiplyScalar(1.5)
    .sub(p0.clone().multiplyScalar(0.25))
    .sub(p3.clone().multiplyScalar(0.25));

  return [p0, p1, p2, p3];
}

export default function SynapticParticles({
  paths,
  burstEdges,
  maxParticles,
  burstSize,
  periodicSize,
}: SynapticParticlesProps) {
  const pointsRef = useRef<THREE.Points>(null);
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const poolRef = useRef<ParticlePool>(createPool(Math.min(maxParticles, MAX_POOL)));
  const lastPeriodicRef = useRef<Map<string, number>>(new Map());
  const periodicIntervalRef = useRef<Map<string, number>>(new Map());

  const effectiveMax = Math.min(maxParticles, MAX_POOL);

  const shaderMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
        },
        vertexShader: synapticVertexShader,
        fragmentShader: synapticFragmentShader,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    []
  );

  // Precompute Bezier control points for each path
  const pathBeziers = useMemo(() => {
    const map = new Map<
      string,
      [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]
    >();
    for (const path of paths) {
      if (path.points.length >= 2) {
        map.set(path.edgeKey, fitBezierControlPoints(path.points));
      }
    }
    return map;
  }, [paths]);

  // Spawn a batch of particles along a curved path
  const spawnBatch = (
    pool: ParticlePool,
    path: PathData,
    count: number,
    now: number,
    isBurst: boolean
  ) => {
    const bezier = pathBeziers.get(path.edgeKey);
    if (!bezier) return;

    const [cp0, cp1, cp2, cp3] = bezier;
    const lum = 0.5 + ((hashString(path.edgeKey) % 100) / 200); // 0.5 to 1.0 (light grey to stark white)
    const color = new THREE.Color().setHSL(0, 0, lum);

    for (let i = 0; i < count; i++) {
      if (pool.freeList.length === 0) break;
      const idx = pool.freeList.pop()!;

      const lifetime = isBurst ? 1.5 + Math.random() * 0.5 : 1.0 + Math.random() * 0.8;
      const speed = 0.4 + Math.random() * 0.3;
      const size = isBurst ? 1.5 + Math.random() * 1.0 : 0.8 + Math.random() * 0.5;

      pool.birthTimes[idx] = now + Math.random() * 0.3;
      pool.lifetimes[idx] = lifetime;
      pool.sizes[idx] = size;
      pool.speeds[idx] = speed;

      const i3 = idx * 3;
      pool.p0[i3] = cp0.x;     pool.p0[i3 + 1] = cp0.y;     pool.p0[i3 + 2] = cp0.z;
      pool.p1[i3] = cp1.x;     pool.p1[i3 + 1] = cp1.y;     pool.p1[i3 + 2] = cp1.z;
      pool.p2[i3] = cp2.x;     pool.p2[i3 + 1] = cp2.y;     pool.p2[i3 + 2] = cp2.z;
      pool.p3[i3] = cp3.x;     pool.p3[i3 + 1] = cp3.y;     pool.p3[i3 + 2] = cp3.z;

      pool.colors[i3] = color.r;
      pool.colors[i3 + 1] = color.g;
      pool.colors[i3 + 2] = color.b;

      const i2 = idx * 2;
      pool.offsets[i2] = (Math.random() - 0.5) * 2;
      pool.offsets[i2 + 1] = (Math.random() - 0.5) * 2;

      pool.activeCount++;
    }
  };

  // Handle burst events
  useEffect(() => {
    const pool = poolRef.current;
    const now = performance.now() / 1000;

    for (const key of burstEdges) {
      const path = paths.find((p) => p.edgeKey === key);
      if (path) {
        spawnBatch(pool, path, burstSize, now, true);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [burstEdges, paths, burstSize]);

  // Animation loop
  useFrame(() => {
    if (!pointsRef.current || !materialRef.current) return;

    const now = performance.now() / 1000;
    materialRef.current.uniforms.uTime.value = now;

    const pool = poolRef.current;

    // Recycle dead particles
    for (let i = 0; i < effectiveMax; i++) {
      if (pool.birthTimes[i] === 0) continue;
      const age = now - pool.birthTimes[i];
      if (age > pool.lifetimes[i] && pool.lifetimes[i] > 0) {
        pool.freeList.push(i);
        pool.birthTimes[i] = 0;
        pool.lifetimes[i] = 0;
        pool.activeCount--;
      }
    }

    // Periodic impulses with stable intervals per edge
    for (const path of paths) {
      const lastTime = lastPeriodicRef.current.get(path.edgeKey) || 0;
      if (!periodicIntervalRef.current.has(path.edgeKey)) {
        periodicIntervalRef.current.set(path.edgeKey, 2.0 + Math.random() * 2.0);
      }
      const interval = periodicIntervalRef.current.get(path.edgeKey)!;
      if (now - lastTime > interval) {
        lastPeriodicRef.current.set(path.edgeKey, now);
        periodicIntervalRef.current.set(path.edgeKey, 2.0 + Math.random() * 2.0);
        spawnBatch(pool, path, periodicSize, now, false);
      }
    }

    // Copy pool data to GPU attributes
    const geo = pointsRef.current.geometry;

    const update = (name: string, data: Float32Array, multiplier: number = 1) => {
      const attr = geo.getAttribute(name) as THREE.BufferAttribute;
      
      const targetArray = attr.array as Float32Array;
      const safeLength = effectiveMax * multiplier;
      
      // Only set if we are within bounds
      if (safeLength > 0 && targetArray.length >= safeLength) {
        try {
          targetArray.set(data.subarray(0, safeLength));
          attr.needsUpdate = true;
        } catch (e) {
          console.error(`Error updating attribute ${name}:`, e, { safeLength, targetArrayLength: targetArray.length, dataLength: data.length });
        }
      }
    };

    update("aBirthTime", pool.birthTimes, 1);
    update("aLifetime", pool.lifetimes, 1);
    update("aSize", pool.sizes, 1);
    update("aP0", pool.p0, 3);
    update("aP1", pool.p1, 3);
    update("aP2", pool.p2, 3);
    update("aP3", pool.p3, 3);
    update("aSpeed", pool.speeds, 1);
    update("aColor", pool.colors, 3);
    update("aOffset", pool.offsets, 2);
  });

  // Cleanup material on unmount
  useEffect(() => {
    return () => {
      shaderMaterial.dispose();
    };
  }, [shaderMaterial]);

  const dummyPositions = useMemo(() => new Float32Array(effectiveMax * 3), [effectiveMax]);

  return (
    <points ref={pointsRef} material={shaderMaterial} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[dummyPositions, 3]} />
        <bufferAttribute attach="attributes-aBirthTime" args={[new Float32Array(effectiveMax), 1]} />
        <bufferAttribute attach="attributes-aLifetime" args={[new Float32Array(effectiveMax), 1]} />
        <bufferAttribute attach="attributes-aSize" args={[new Float32Array(effectiveMax), 1]} />
        <bufferAttribute attach="attributes-aP0" args={[new Float32Array(effectiveMax * 3), 3]} />
        <bufferAttribute attach="attributes-aP1" args={[new Float32Array(effectiveMax * 3), 3]} />
        <bufferAttribute attach="attributes-aP2" args={[new Float32Array(effectiveMax * 3), 3]} />
        <bufferAttribute attach="attributes-aP3" args={[new Float32Array(effectiveMax * 3), 3]} />
        <bufferAttribute attach="attributes-aSpeed" args={[new Float32Array(effectiveMax), 1]} />
        <bufferAttribute attach="attributes-aColor" args={[new Float32Array(effectiveMax * 3), 3]} />
        <bufferAttribute attach="attributes-aOffset" args={[new Float32Array(effectiveMax * 2), 2]} />
      </bufferGeometry>
      <primitive object={shaderMaterial} ref={materialRef} attach="material" />
    </points>
  );
}

function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash |= 0;
  }
  return Math.abs(hash);
}
