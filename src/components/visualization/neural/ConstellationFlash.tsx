"use client";

import { useRef, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

/**
 * ConstellationFlash — shooting star-like flashes that trace lines
 * between nearby ambient particles, forming brief constellation patterns.
 *
 * On mount, a single shooting star traces the word CARTOGRAPHER left-to-right
 * as one continuous sparkler path, then transitions to random constellations.
 */

// ── Regular flash config ──────────────────────────────────
const MAX_FLASHES = 6;
const SEGMENTS_PER_FLASH = 5;
const FLASH_INTERVAL = 1.8;
const REGULAR_SPEED = 3.5;
const REGULAR_TRAIL_FADE = 1.2;
const LINE_BRIGHTNESS = 0.7;

// ── Intro sparkler config ─────────────────────────────────
const INTRO_SPEED = 88;
const INTRO_TRAIL_FADE = 1.5;
const INTRO_PLATEAU = 0.58;
const INTRO_BRIGHTNESS = 1.85;

// ── Shaders ───────────────────────────────────────────────
const flashVertexShader = /* glsl */ `
  attribute float aAlpha;
  varying float vAlpha;

  void main() {
    vAlpha = aAlpha;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const flashFragmentShader = /* glsl */ `
  varying float vAlpha;
  uniform vec3 uColor;

  void main() {
    gl_FragColor = vec4(uColor * ${LINE_BRIGHTNESS.toFixed(1)}, vAlpha);
  }
`;

// ── Types ─────────────────────────────────────────────────
interface Flash {
  active: boolean;
  path: number[];
  startTime: number;
  speed: number;
  trailFade: number;
  brightness: number;
  plateau: number;
  customPositions?: Float32Array;
}

interface ConstellationFlashProps {
  starPositions: Float32Array;
  starCount: number;
  bounds?: number;
}

// ── Single-stroke letter font ─────────────────────────────
// Each letter is ONE continuous path (with backtracks where needed)
// in a ~0.8 wide × 1.2 tall cell, bottom-left origin.
// Smoother curves: more points on arcs for structured skywriting.
const FONT: Record<string, [number, number][]> = {
  C: [
    [0.7, 1.12],
    [0.5, 1.2],
    [0.2, 1.18],
    [0.05, 1.0],
    [0, 0.85],
    [0, 0.6],
    [0, 0.35],
    [0.05, 0.15],
    [0.2, 0.02],
    [0.5, 0],
    [0.7, 0.08],
  ],
  A: [
    [0.08, 0],
    [0.25, 0.4],
    [0.4, 1.2],
    [0.55, 0.4],
    [0.72, 0],
    [0.6, 0.45],
    [0.2, 0.45],
  ],
  R: [
    [0, 0],
    [0, 1.2],
    [0.48, 1.2],
    [0.62, 1.05],
    [0.65, 0.88],
    [0.62, 0.72],
    [0.5, 0.55],
    [0, 0.55],
    [0.28, 0.55],
    [0.55, 0.35],
    [0.7, 0],
  ],
  T: [
    [0, 1.2],
    [0.8, 1.2],
    [0.4, 1.2],
    [0.4, 0.6],
    [0.4, 0],
  ],
  O: [
    [0.2, 0],
    [0.05, 0.2],
    [0, 0.45],
    [0, 0.75],
    [0.05, 1.0],
    [0.2, 1.2],
    [0.6, 1.2],
    [0.75, 1.0],
    [0.8, 0.75],
    [0.8, 0.45],
    [0.75, 0.2],
    [0.6, 0],
    [0.2, 0],
  ],
  G: [
    [0.68, 0.95],
    [0.55, 1.15],
    [0.25, 1.2],
    [0.05, 1.0],
    [0, 0.75],
    [0, 0.45],
    [0.05, 0.2],
    [0.25, 0],
    [0.6, 0],
    [0.75, 0.2],
    [0.8, 0.45],
    [0.8, 0.58],
    [0.5, 0.6],
    [0.45, 0.6],
  ],
  P: [
    [0, 0],
    [0, 1.2],
    [0.48, 1.2],
    [0.62, 1.05],
    [0.65, 0.88],
    [0.62, 0.72],
    [0.5, 0.55],
    [0, 0.55],
  ],
  H: [
    [0, 0],
    [0, 1.2],
    [0, 0.6],
    [0.8, 0.6],
    [0.8, 1.2],
    [0.8, 0],
  ],
  E: [
    [0.7, 1.2],
    [0, 1.2],
    [0, 0.6],
    [0.5, 0.6],
    [0, 0.6],
    [0, 0],
    [0.7, 0],
  ],
};

const TEXT = "CARTOGRAPHER";
const LETTER_WIDTH = 0.8;
const LETTER_GAP = 0.35;

// ── Camera-facing plane vectors ───────────────────────────
// Camera starts at (0, 8, 15) looking at (0, 0, 0)
const CAM_DIST = 17; // sqrt(8² + 15²)
const PLANE_RIGHT: [number, number, number] = [1, 0, 0];
const PLANE_UP: [number, number, number] = [0, 15 / CAM_DIST, -8 / CAM_DIST];

// ── Spatial neighbor graph ────────────────────────────────
function buildNeighborGraph(
  positions: Float32Array,
  count: number,
  maxNeighbors: number,
  maxDist: number
): number[][] {
  const neighbors: number[][] = new Array(count);
  const cellSize = maxDist;
  const grid = new Map<string, number[]>();

  for (let i = 0; i < count; i++) {
    const cx = Math.floor(positions[i * 3] / cellSize);
    const cy = Math.floor(positions[i * 3 + 1] / cellSize);
    const cz = Math.floor(positions[i * 3 + 2] / cellSize);
    const key = `${cx},${cy},${cz}`;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key)!.push(i);
  }

  for (let i = 0; i < count; i++) {
    const px = positions[i * 3];
    const py = positions[i * 3 + 1];
    const pz = positions[i * 3 + 2];
    const cx = Math.floor(px / cellSize);
    const cy = Math.floor(py / cellSize);
    const cz = Math.floor(pz / cellSize);

    const candidates: { idx: number; dist: number }[] = [];

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const key = `${cx + dx},${cy + dy},${cz + dz}`;
          const cell = grid.get(key);
          if (!cell) continue;
          for (const j of cell) {
            if (j === i) continue;
            const ddx = positions[j * 3] - px;
            const ddy = positions[j * 3 + 1] - py;
            const ddz = positions[j * 3 + 2] - pz;
            const dist = Math.sqrt(ddx * ddx + ddy * ddy + ddz * ddz);
            if (dist < maxDist) {
              candidates.push({ idx: j, dist });
            }
          }
        }
      }
    }

    candidates.sort((a, b) => a.dist - b.dist);
    neighbors[i] = candidates.slice(0, maxNeighbors).map((c) => c.idx);
  }

  return neighbors;
}

// ── Intro text helpers ────────────────────────────────────

/** Catmull-Rom spline: t in [0,1] between p1 and p2, with p0 and p3 for tangents */
function catmullRom3D(
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  p3: [number, number, number],
  t: number
): [number, number, number] {
  const t2 = t * t;
  const t3 = t2 * t;
  const f0 = 2 * t3 - 3 * t2 + 1;
  const f1 = t3 - 2 * t2 + t;
  const f2 = -2 * t3 + 3 * t2;
  const f3 = t3 - t2;
  const m0x = (p2[0] - p0[0]) * 0.5;
  const m0y = (p2[1] - p0[1]) * 0.5;
  const m0z = (p2[2] - p0[2]) * 0.5;
  const m1x = (p3[0] - p1[0]) * 0.5;
  const m1y = (p3[1] - p1[1]) * 0.5;
  const m1z = (p3[2] - p1[2]) * 0.5;
  return [
    f0 * p1[0] + f1 * m0x + f2 * p2[0] + f3 * m1x,
    f0 * p1[1] + f1 * m0y + f2 * p2[1] + f3 * m1y,
    f0 * p1[2] + f1 * m0z + f2 * p2[2] + f3 * m1z,
  ];
}

/** Build a smooth handwriting-like curve through stroke points using Catmull-Rom, then sample evenly */
function sampleStroke3DSmooth(
  stroke: [number, number, number][],
  spacing: number,
  stepsPerSegment: number = 12
): [number, number, number][] {
  if (stroke.length < 2) return stroke.length ? [stroke[0]] : [];
  const dense: [number, number, number][] = [stroke[0]];
  const n = stroke.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = stroke[Math.max(0, i - 1)];
    const p1 = stroke[i];
    const p2 = stroke[i + 1];
    const p3 = stroke[Math.min(n - 1, i + 2)];
    for (let k = 1; k <= stepsPerSegment; k++) {
      const t = k / stepsPerSegment;
      dense.push(catmullRom3D(p0, p1, p2, p3, t));
    }
  }
  // Resample at even arc-length spacing
  const points: [number, number, number][] = [dense[0]];
  let carry = 0;
  for (let i = 1; i < dense.length; i++) {
    const [x0, y0, z0] = dense[i - 1];
    const [x1, y1, z1] = dense[i];
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    const segLen = Math.sqrt(dx * dx + dy * dy + dz * dz);
    let pos = spacing - carry;
    while (pos < segLen) {
      const t = pos / segLen;
      points.push([
        x0 + dx * t,
        y0 + dy * t,
        z0 + dz * t,
      ]);
      pos += spacing;
    }
    carry = segLen - (pos - spacing);
  }
  const last = dense[dense.length - 1];
  const prev = points[points.length - 1];
  if (
    Math.abs(prev[0] - last[0]) > 1e-6 ||
    Math.abs(prev[1] - last[1]) > 1e-6 ||
    Math.abs(prev[2] - last[2]) > 1e-6
  ) {
    points.push(last);
  }
  return points;
}

/** Sample evenly-spaced points along a 3D polyline (linear segments) */
function sampleStroke3D(
  stroke: [number, number, number][],
  spacing: number
): [number, number, number][] {
  const points: [number, number, number][] = [stroke[0]];
  let carry = 0;

  for (let i = 1; i < stroke.length; i++) {
    const [x0, y0, z0] = stroke[i - 1];
    const [x1, y1, z1] = stroke[i];
    const dx = x1 - x0,
      dy = y1 - y0,
      dz = z1 - z0;
    const segLen = Math.sqrt(dx * dx + dy * dy + dz * dz);

    let pos = spacing - carry;
    while (pos < segLen) {
      const t = pos / segLen;
      points.push([x0 + dx * t, y0 + dy * t, z0 + dz * t]);
      pos += spacing;
    }
    carry = segLen - (pos - spacing);
  }

  const last = stroke[stroke.length - 1];
  const prev = points[points.length - 1];
  if (prev[0] !== last[0] || prev[1] !== last[1] || prev[2] !== last[2]) {
    points.push(last);
  }

  return points;
}

/** Find nearest star to a 3D point */
function findNearest3D(
  point: [number, number, number],
  positions: Float32Array,
  count: number
): { idx: number; dist: number } {
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < count; i++) {
    const dx = positions[i * 3] - point[0];
    const dy = positions[i * 3 + 1] - point[1];
    const dz = positions[i * 3 + 2] - point[2];
    const dist = dx * dx + dy * dy + dz * dz;
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return { idx: bestIdx, dist: Math.sqrt(bestDist) };
}

interface IntroData {
  positions: Float32Array;
  path: number[]; // single continuous path through all letters
}

/**
 * Build one continuous sparkler path through all letters of CARTOGRAPHER.
 * Waypoints are placed on a camera-facing plane, nudged toward nearby stars.
 */
function buildIntroData(
  starPositions: Float32Array,
  starCount: number
): IntroData {
  const totalNorm =
    TEXT.length * LETTER_WIDTH + (TEXT.length - 1) * LETTER_GAP;
  const targetWidth = 18;
  const scale = targetWidth / totalNorm;
  const startX = -targetWidth / 2;
  const yOffset = -0.6;

  const sampleSpacing = 0.24;
  const maxNudgeDist = 2.2;
  const maxNudgeFactor = 0.14;

  const allPoints: [number, number, number][] = [];

  for (let li = 0; li < TEXT.length; li++) {
    const letter = TEXT[li];
    const letterPoints = FONT[letter];
    if (!letterPoints) continue;

    const letterOriginX =
      startX + li * (LETTER_WIDTH + LETTER_GAP) * scale;

    // Convert 2D letter points to 3D on camera-facing plane
    const stroke3D: [number, number, number][] = letterPoints.map(
      ([x, y]) => {
        const tx = letterOriginX + x * scale;
        const ty = (y + yOffset) * scale;
        return [
          tx * PLANE_RIGHT[0] + ty * PLANE_UP[0],
          tx * PLANE_RIGHT[1] + ty * PLANE_UP[1],
          tx * PLANE_RIGHT[2] + ty * PLANE_UP[2],
        ] as [number, number, number];
      }
    );

    // Smooth Catmull-Rom curve through letter, then even arc-length sampling (handwriting-like)
    const waypoints = sampleStroke3DSmooth(stroke3D, sampleSpacing, 14);

    // Nudge each waypoint toward nearest star for organic feel
    for (const wp of waypoints) {
      const nearest = findNearest3D(wp, starPositions, starCount);
      const nudge =
        nearest.dist < maxNudgeDist
          ? maxNudgeFactor * (1 - nearest.dist / maxNudgeDist)
          : 0;

      allPoints.push([
        wp[0] * (1 - nudge) + starPositions[nearest.idx * 3] * nudge,
        wp[1] * (1 - nudge) + starPositions[nearest.idx * 3 + 1] * nudge,
        wp[2] * (1 - nudge) + starPositions[nearest.idx * 3 + 2] * nudge,
      ]);
    }
    // Letters connect naturally — end of one letter links to start of next
  }

  // Sequential path: [0, 1, 2, ..., N-1]
  const path = allPoints.map((_, i) => i);

  // Pack into Float32Array
  const positions = new Float32Array(allPoints.length * 3);
  for (let i = 0; i < allPoints.length; i++) {
    positions[i * 3] = allPoints[i][0];
    positions[i * 3 + 1] = allPoints[i][1];
    positions[i * 3 + 2] = allPoints[i][2];
  }

  return { positions, path };
}

// ── Buffer size ───────────────────────────────────────────
const MAX_BUFFER_VERTICES = 1400;

// ── Component ─────────────────────────────────────────────
export default function ConstellationFlash({
  starPositions,
  starCount,
  bounds = 20,
}: ConstellationFlashProps) {
  const meshRef = useRef<THREE.LineSegments>(null);
  const flashesRef = useRef<Flash[]>([]);
  const lastSpawnRef = useRef(0);
  const nextIntervalRef = useRef(FLASH_INTERVAL);
  const introSpawnedRef = useRef(false);

  const neighborGraph = useMemo(() => {
    return buildNeighborGraph(starPositions, starCount, 6, bounds * 0.35);
  }, [starPositions, starCount, bounds]);

  const introData = useMemo(() => {
    return buildIntroData(starPositions, starCount);
  }, [starPositions, starCount]);

  const { positionAttr, alphaAttr } = useMemo(() => {
    const pos = new THREE.BufferAttribute(
      new Float32Array(MAX_BUFFER_VERTICES * 3),
      3
    );
    pos.setUsage(THREE.DynamicDrawUsage);
    const alpha = new THREE.BufferAttribute(
      new Float32Array(MAX_BUFFER_VERTICES),
      1
    );
    alpha.setUsage(THREE.DynamicDrawUsage);
    return { positionAttr: pos, alphaAttr: alpha };
  }, []);

  const shaderMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Vector3(1.0, 1.0, 1.0) },
        },
        vertexShader: flashVertexShader,
        fragmentShader: flashFragmentShader,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        linewidth: 1,
      }),
    []
  );

  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", positionAttr);
    geo.setAttribute("aAlpha", alphaAttr);
    geo.setDrawRange(0, 0);
    return geo;
  }, [positionAttr, alphaAttr]);

  function spawnFlash(now: number): Flash {
    const pathLen = 3 + Math.floor(Math.random() * (SEGMENTS_PER_FLASH - 2));
    const start = Math.floor(Math.random() * starCount);

    const path: number[] = [start];
    const visited = new Set<number>([start]);

    for (let step = 0; step < pathLen; step++) {
      const current = path[path.length - 1];
      const nbrs = neighborGraph[current];
      if (!nbrs || nbrs.length === 0) break;

      const unvisited = nbrs.filter((n) => !visited.has(n));
      if (unvisited.length === 0) break;

      const next = unvisited[Math.floor(Math.random() * unvisited.length)];
      path.push(next);
      visited.add(next);
    }

    return {
      active: true,
      path,
      startTime: now,
      speed: REGULAR_SPEED,
      trailFade: REGULAR_TRAIL_FADE,
      brightness: 0.6,
      plateau: 0,
    };
  }

  useFrame(() => {
    const now = performance.now() / 1000;
    const flashes = flashesRef.current;

    // ── Spawn single intro flash on first frame ──
    if (!introSpawnedRef.current) {
      introSpawnedRef.current = true;

      flashes.push({
        active: true,
        path: introData.path,
        startTime: now,
        speed: INTRO_SPEED,
        trailFade: INTRO_TRAIL_FADE,
        brightness: INTRO_BRIGHTNESS,
        plateau: INTRO_PLATEAU,
        customPositions: introData.positions,
      });

      // Delay regular flashes until intro fades
      const introDuration =
        (introData.path.length - 1) / INTRO_SPEED + INTRO_TRAIL_FADE;
      lastSpawnRef.current = now + introDuration + 0.5;
    }

    // ── Spawn regular flashes periodically ──
    if (now - lastSpawnRef.current > nextIntervalRef.current) {
      const activeCount = flashes.filter((f) => f.active).length;
      if (activeCount < MAX_FLASHES) {
        flashes.push(spawnFlash(now));
        lastSpawnRef.current = now;
        nextIntervalRef.current =
          FLASH_INTERVAL * (0.6 + Math.random() * 0.8);
      }
    }

    // ── Update vertex data ──
    const posArr = positionAttr.array as Float32Array;
    const alphaArr = alphaAttr.array as Float32Array;
    let vertexIdx = 0;

    for (let fi = flashes.length - 1; fi >= 0; fi--) {
      const flash = flashes[fi];
      if (!flash.active) continue;

      const elapsed = now - flash.startTime;
      if (elapsed < 0) continue;

      const totalSegments = flash.path.length - 1;
      if (totalSegments <= 0) {
        flash.active = false;
        continue;
      }

      const headPos = elapsed * flash.speed;
      const totalDuration = totalSegments / flash.speed + flash.trailFade;

      if (elapsed > totalDuration) {
        flash.active = false;
        continue;
      }

      const fadeSegments = flash.speed * flash.trailFade;
      const positions = flash.customPositions ?? starPositions;

      const computeTrailAlpha = (headPast: number): number => {
        if (headPast < 0) return 0;
        const progress = headPast / fadeSegments;
        if (progress >= 1) return 0;
        if (flash.plateau > 0 && progress < flash.plateau) return 1.0;
        const fadeProgress =
          flash.plateau > 0
            ? (progress - flash.plateau) / (1.0 - flash.plateau)
            : progress;
        return Math.max(0, 1.0 - fadeProgress);
      };

      for (let seg = 0; seg < totalSegments; seg++) {
        if (vertexIdx + 2 > MAX_BUFFER_VERTICES) break;

        const segStart = seg;
        const segEnd = seg + 1;
        const headPastStart = headPos - segStart;
        const headPastEnd = headPos - segEnd;

        if (headPastStart < 0) continue;

        const startAlpha = computeTrailAlpha(headPastStart);
        const endAlpha =
          headPastEnd >= 0
            ? computeTrailAlpha(headPastEnd)
            : 0.3 + 0.7 * Math.max(0, Math.min(1, headPastStart));

        const i0 = flash.path[segStart];
        const i1 = flash.path[segEnd];

        posArr[vertexIdx * 3] = positions[i0 * 3];
        posArr[vertexIdx * 3 + 1] = positions[i0 * 3 + 1];
        posArr[vertexIdx * 3 + 2] = positions[i0 * 3 + 2];
        alphaArr[vertexIdx] = startAlpha * flash.brightness;
        vertexIdx++;

        posArr[vertexIdx * 3] = positions[i1 * 3];
        posArr[vertexIdx * 3 + 1] = positions[i1 * 3 + 1];
        posArr[vertexIdx * 3 + 2] = positions[i1 * 3 + 2];
        alphaArr[vertexIdx] = endAlpha * flash.brightness;
        vertexIdx++;
      }
    }

    for (let i = vertexIdx; i < MAX_BUFFER_VERTICES; i++) {
      alphaArr[i] = 0;
    }

    flashesRef.current = flashes.filter((f) => f.active);

    positionAttr.needsUpdate = true;
    alphaAttr.needsUpdate = true;
    geometry.setDrawRange(0, vertexIdx);
  });

  return (
    <lineSegments
      ref={meshRef}
      geometry={geometry}
      material={shaderMaterial}
    />
  );
}
