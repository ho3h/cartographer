"use client";

import { useRef, useEffect, useState } from "react";
import { useFrame } from "@react-three/fiber";
import type { GraphNode, GraphEdge } from "@/types";
import {
  forceSimulation,
  forceLink,
  forceManyBody,
  forceCenter,
  forceX,
  forceY,
  forceZ,
} from "d3-force-3d";

interface SimNode extends GraphNode {
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
  fx?: number | undefined;
  fy?: number | undefined;
  fz?: number | undefined;
}

interface OrbitalBodyState {
  id: string;
  isPrimary: boolean;
  mass: number;
  restRadius: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

interface ForceLayoutOptions {
  orbitEnabled?: boolean;
  orbitResetKey?: number;
  orbitPhysics?: {
    centralGravity?: number;
    pairwiseGravity?: number;
    damping?: number;
    orbitalAssist?: number;
  };
}

export interface ForceLayoutResult {
  /** Stable positions map — updated via setState after layout settles */
  positions: Map<string, [number, number, number]>;
  /** Ref to latest positions — for useFrame consumers that need live data */
  positionsRef: React.RefObject<Map<string, [number, number, number]>>;
  isSettling: boolean;
}

const ORBIT_GRAVITY = 0.05;
const CENTRAL_BODY_MASS = 280;
const MIN_ORBIT_RADIUS = 2.8;
const MAX_ORBIT_RADIUS = 18;
const PAIRWISE_GRAVITY_SCALE = 0.01;
const SOFTENING_SQ = 0.2 * 0.2;
const ORBIT_DAMPING_PER_FRAME = 0.998;
const MAX_SIM_RADIUS = 42;
const MAX_SPEED = 10;
const OUTER_RESTORE_ACCEL = 0.08;
const INNER_REPEL_ACCEL = 0.18;
const ORBITAL_ASSIST = 0.14;
const RADIAL_SPRING = 0.22;

function hashToUnit(id: string, salt: number = 0): number {
  let hash = 2166136261 ^ salt;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 100000) / 100000;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function inferMass(
  node: GraphNode,
  connectionCounts: Map<string, number>,
  maxConnections: number
): number {
  const connCount = connectionCounts.get(node.id) || 0;
  const importance = maxConnections > 0 ? connCount / maxConnections : 0;
  // Keep mass aligned with visual importance so largest rendered node has highest mass.
  return 1 + Math.pow(importance, 1.5) * 24;
}

export function useForceLayout(
  nodes: GraphNode[],
  edges: GraphEdge[],
  options: ForceLayoutOptions = {}
): ForceLayoutResult {
  const [positions, setPositions] = useState<Map<string, [number, number, number]>>(new Map());
  const positionsRef = useRef<Map<string, [number, number, number]>>(new Map());
  const simRef = useRef<{
    sim: ReturnType<typeof forceSimulation>;
    simNodes: SimNode[];
  } | null>(null);
  const orbitalBodiesRef = useRef<Map<string, OrbitalBodyState>>(new Map());
  const lastOrbitResetKeyRef = useRef<number>(options.orbitResetKey ?? 0);
  const isFirstLayoutRef = useRef(true);
  const isSettlingRef = useRef(false);
  const renderSyncAccumulatorRef = useRef(0);
  const orbitEnabledRef = useRef(!!options.orbitEnabled);

  orbitEnabledRef.current = !!options.orbitEnabled;

  useEffect(() => {
    const s = simRef.current;
    if (!s) return;
    if (orbitEnabledRef.current) return;
    s.sim.alphaTarget(0);
  }, [options.orbitEnabled]);

  useEffect(() => {
    if (nodes.length === 0) {
      orbitalBodiesRef.current.clear();
      simRef.current = null;
      return;
    }

    if (orbitEnabledRef.current) {
      const centralGravity = options.orbitPhysics?.centralGravity ?? ORBIT_GRAVITY;
      const resetKey = options.orbitResetKey ?? 0;
      const shouldReset = resetKey !== lastOrbitResetKeyRef.current;
      lastOrbitResetKeyRef.current = resetKey;
      const nowStates = new Map<string, OrbitalBodyState>();
      const prevStates = shouldReset ? new Map<string, OrbitalBodyState>() : orbitalBodiesRef.current;
      const existingPositions = positionsRef.current;
      const connectionCounts = new Map<string, number>();
      for (const e of edges) {
        connectionCounts.set(e.source, (connectionCounts.get(e.source) || 0) + 1);
        connectionCounts.set(e.target, (connectionCounts.get(e.target) || 0) + 1);
      }
      let maxConnections = 0;
      for (const count of connectionCounts.values()) {
        if (count > maxConnections) maxConnections = count;
      }
      const nodeMasses = new Map<string, number>();
      for (const node of nodes) {
        nodeMasses.set(node.id, inferMass(node, connectionCounts, maxConnections));
      }

      let primaryBodyId = nodes[0].id;
      let primaryBodyMass = nodeMasses.get(primaryBodyId) || 0;
      for (const node of nodes) {
        const mass = nodeMasses.get(node.id) || 0;
        if (mass > primaryBodyMass || (mass === primaryBodyMass && node.id < primaryBodyId)) {
          primaryBodyId = node.id;
          primaryBodyMass = mass;
        }
      }

      for (const node of nodes) {
        const prev = prevStates.get(node.id);
        const pos =
          (!shouldReset ? existingPositions.get(node.id) : undefined) ||
          (prev ? ([prev.x, prev.y, prev.z] as [number, number, number]) : undefined);
        const mass = nodeMasses.get(node.id) || inferMass(node, connectionCounts, maxConnections);
        const isPrimary = node.id === primaryBodyId;

        if (isPrimary) {
          nowStates.set(node.id, {
            id: node.id,
            isPrimary: true,
            mass,
            restRadius: 0,
            x: 0,
            y: 0,
            z: 0,
            vx: 0,
            vy: 0,
            vz: 0,
          });
          continue;
        }

        if (prev) {
          nowStates.set(node.id, {
            id: node.id,
            isPrimary: false,
            mass,
            restRadius: prev.restRadius || Math.max(MIN_ORBIT_RADIUS, Math.hypot(prev.x, prev.z)),
            x: prev.x,
            y: prev.y,
            z: prev.z,
            vx: prev.vx,
            vy: prev.vy,
            vz: prev.vz,
          });
          continue;
        }

        const fallbackRadius =
          MIN_ORBIT_RADIUS + hashToUnit(node.id, 17) * (MAX_ORBIT_RADIUS - MIN_ORBIT_RADIUS);
        const prevRadius = pos ? Math.hypot(pos[0], pos[2]) : fallbackRadius;
        const semiMajorAxis = clamp(prevRadius, MIN_ORBIT_RADIUS, MAX_ORBIT_RADIUS);
        const eccentricity = clamp(hashToUnit(node.id, 29) * 0.16, 0.01, 0.2);
        const inclination = (hashToUnit(node.id, 41) - 0.5) * 0.42;
        const angle = pos
          ? Math.atan2(pos[2], pos[0])
          : hashToUnit(node.id, 53) * Math.PI * 2;
        const verticalPhase = hashToUnit(node.id, 71) * Math.PI * 2;
        const verticalAmplitude = 0.04 + hashToUnit(node.id, 83) * 0.22;

        const radius =
          (semiMajorAxis * (1 - eccentricity * eccentricity)) /
          (1 + eccentricity * Math.cos(angle));
        const x = radius * Math.cos(angle);
        const orbitalZ = radius * Math.sin(angle);
        const y =
          orbitalZ * Math.sin(inclination) +
          Math.sin(angle * 0.6 + verticalPhase) * verticalAmplitude;
        const z = orbitalZ * Math.cos(inclination);

        const mu = centralGravity * (CENTRAL_BODY_MASS + primaryBodyMass);
        const tangentialSpeed = Math.sqrt(
          Math.max(0.0001, mu * (2 / Math.max(0.001, radius) - 1 / semiMajorAxis))
        );
        const vx = -Math.sin(angle) * tangentialSpeed;
        const vz = Math.cos(angle) * tangentialSpeed;
        const vy = Math.cos(angle * 0.6 + verticalPhase) * verticalAmplitude * 0.2;

        nowStates.set(node.id, {
          id: node.id,
          isPrimary: false,
          mass,
          restRadius: radius,
          x,
          y,
          z,
          vx,
          vy,
          vz,
        });
      }

      orbitalBodiesRef.current = nowStates;
      simRef.current = null;
      isSettlingRef.current = false;

      const newPositions = new Map<string, [number, number, number]>();
      for (const body of nowStates.values()) {
        newPositions.set(body.id, [body.x, body.y, body.z]);
      }
      positionsRef.current = newPositions;
      setPositions(newPositions);
      return;
    }

    const existingPositions = positionsRef.current;
    const neighborIds = new Map<string, string[]>();
    for (const e of edges) {
      if (!neighborIds.has(e.source)) neighborIds.set(e.source, []);
      if (!neighborIds.has(e.target)) neighborIds.set(e.target, []);
      neighborIds.get(e.source)!.push(e.target);
      neighborIds.get(e.target)!.push(e.source);
    }

    const simNodes: SimNode[] = nodes.map((n) => {
      const existing = existingPositions.get(n.id);
      const knownNeighborPositions = (neighborIds.get(n.id) || [])
        .map((id) => existingPositions.get(id))
        .filter(Boolean) as [number, number, number][];

      const neighborAnchor =
        knownNeighborPositions.length > 0
          ? knownNeighborPositions.reduce(
              (acc, p) => [acc[0] + p[0], acc[1] + p[1], acc[2] + p[2]] as [number, number, number],
              [0, 0, 0] as [number, number, number]
            ).map((v) => v / knownNeighborPositions.length) as [number, number, number]
          : null;

      return {
        ...n,
        // Spawn new nodes near already-placed neighbors when possible.
        // This prevents disconnected-looking "islands" from appearing far away.
        x:
          existing?.[0] ??
          (neighborAnchor ? neighborAnchor[0] : 0) +
            (Math.random() - 0.5) * (neighborAnchor ? 0.9 : 4),
        y:
          existing?.[1] ??
          (neighborAnchor ? neighborAnchor[1] : 0) +
            (Math.random() - 0.5) * (neighborAnchor ? 0.9 : 4),
        z:
          existing?.[2] ??
          (neighborAnchor ? neighborAnchor[2] : 0) +
            (Math.random() - 0.5) * (neighborAnchor ? 0.9 : 4),
        // Pin existing nodes so they don't drift
        fx: existing ? existing[0] : undefined,
        fy: existing ? existing[1] : undefined,
        fz: existing ? existing[2] : undefined,
      };
    });

    const simEdges = edges
      .map((e) => ({
        source: simNodes.find((n) => n.id === e.source),
        target: simNodes.find((n) => n.id === e.target),
        type: e.type,
      }))
      .filter((e) => e.source && e.target);

    const sim = forceSimulation(simNodes, 3)
      .force("link", forceLink(simEdges).distance(3).strength(0.5))
      .force("charge", forceManyBody().strength(-4).distanceMax(9))
      .force("center", forceCenter(0, 0, 0))
      // Soft containment so components don't drift to distant space.
      .force("x", forceX(0).strength(0.035))
      .force("y", forceY(0).strength(0.035))
      .force("z", forceZ(0).strength(0.035))
      .stop();

    sim.alphaTarget(0);

    if (isFirstLayoutRef.current) {
      sim.alpha(0.5);
      for (let i = 0; i < 80; i++) sim.tick();
      isFirstLayoutRef.current = false;
    } else {
      sim.alpha(0.15);
      sim.alphaDecay(0.08);
      for (let i = 0; i < 30; i++) sim.tick();

      // Unpin all after initial settle
      for (const n of simNodes) {
        n.fx = undefined;
        n.fy = undefined;
        n.fz = undefined;
      }
    }

    const newPositions = new Map<string, [number, number, number]>();
    for (const n of simNodes) {
      newPositions.set(n.id, [n.x, n.y, n.z]);
    }
    positionsRef.current = newPositions;
    isSettlingRef.current = sim.alpha() > 0.005;

    // Trigger re-render with computed positions
    setPositions(newPositions);

    simRef.current = { sim, simNodes };
  }, [nodes, edges, options.orbitEnabled, options.orbitResetKey]);

  // Animate force simulation smoothly across frames
  useFrame((_, delta) => {
    if (orbitEnabledRef.current) {
      const bodies = orbitalBodiesRef.current;
      if (bodies.size === 0) return;
      const dt = clamp(delta, 1 / 120, 1 / 20);
      const centralGravity = options.orbitPhysics?.centralGravity ?? ORBIT_GRAVITY;
      const pairwiseGravity = options.orbitPhysics?.pairwiseGravity ?? PAIRWISE_GRAVITY_SCALE;
      const dampingBase = options.orbitPhysics?.damping ?? ORBIT_DAMPING_PER_FRAME;
      const orbitalAssist = options.orbitPhysics?.orbitalAssist ?? ORBITAL_ASSIST;
      const damping = Math.pow(dampingBase, dt * 60);
      const bodyList = Array.from(bodies.values());
      const primary = bodyList.find((b) => b.isPrimary) || null;
      const mu = centralGravity * (CENTRAL_BODY_MASS + (primary?.mass || 0));

      for (const body of bodyList) {
        if (body.isPrimary) {
          body.x = 0;
          body.y = 0;
          body.z = 0;
          body.vx = 0;
          body.vy = 0;
          body.vz = 0;
          continue;
        }

        let ax = 0;
        let ay = 0;
        let az = 0;

        const r2 = body.x * body.x + body.y * body.y + body.z * body.z + SOFTENING_SQ;
        const invR = 1 / Math.sqrt(r2);
        const invR3 = invR * invR * invR;
        ax += -mu * body.x * invR3;
        ay += -mu * body.y * invR3;
        az += -mu * body.z * invR3;

        for (const other of bodyList) {
          if (other.id === body.id || other.isPrimary) continue;
          const dx = other.x - body.x;
          const dy = other.y - body.y;
          const dz = other.z - body.z;
          const d2 = dx * dx + dy * dy + dz * dz + SOFTENING_SQ;
          const invD = 1 / Math.sqrt(d2);
          const invD3 = invD * invD * invD;
          const g = centralGravity * pairwiseGravity * other.mass * invD3;
          ax += dx * g;
          ay += dy * g;
          az += dz * g;
        }

        ay += -body.y * 0.006;

        const centerDist = Math.hypot(body.x, body.y, body.z);
        if (centerDist < MIN_ORBIT_RADIUS * 0.75) {
          const repel = (MIN_ORBIT_RADIUS * 0.75 - centerDist) * INNER_REPEL_ACCEL;
          const invDist = 1 / Math.max(0.001, centerDist);
          ax += body.x * invDist * repel;
          ay += body.y * invDist * repel;
          az += body.z * invDist * repel;
        }

        // Nudge velocity toward a stable tangential orbital speed to avoid center collapse.
        const planarRadius = Math.max(0.001, Math.hypot(body.x, body.z));
        const radialDirX = body.x / planarRadius;
        const radialDirZ = body.z / planarRadius;

        // Keep each body near its seeded orbit radius unless user changes physics aggressively.
        const radialError = planarRadius - Math.max(MIN_ORBIT_RADIUS, body.restRadius);
        ax += -radialDirX * radialError * RADIAL_SPRING;
        az += -radialDirZ * radialError * RADIAL_SPRING;

        const tx = -body.z / planarRadius;
        const tz = body.x / planarRadius;
        const targetTangentialSpeed = Math.sqrt(mu / planarRadius);
        const currentTangentialSpeed = body.vx * tx + body.vz * tz;
        const tangentialAccel = (targetTangentialSpeed - currentTangentialSpeed) * orbitalAssist;
        ax += tx * tangentialAccel;
        az += tz * tangentialAccel;
        if (centerDist > MAX_ORBIT_RADIUS * 1.35) {
          const restore = (centerDist - MAX_ORBIT_RADIUS * 1.35) * OUTER_RESTORE_ACCEL;
          const invDist = 1 / Math.max(0.001, centerDist);
          ax += -body.x * invDist * restore;
          ay += -body.y * invDist * restore;
          az += -body.z * invDist * restore;
        }

        body.vx = (body.vx + ax * dt) * damping;
        body.vy = (body.vy + ay * dt) * damping;
        body.vz = (body.vz + az * dt) * damping;

        const speed = Math.hypot(body.vx, body.vy, body.vz);
        if (speed > MAX_SPEED) {
          const scale = MAX_SPEED / speed;
          body.vx *= scale;
          body.vy *= scale;
          body.vz *= scale;
        }

        body.x += body.vx * dt;
        body.y += body.vy * dt;
        body.z += body.vz * dt;

        // Hard safety: recover any unstable body back into a valid orbital band.
        if (
          !Number.isFinite(body.x) ||
          !Number.isFinite(body.y) ||
          !Number.isFinite(body.z) ||
          Math.hypot(body.x, body.y, body.z) > MAX_SIM_RADIUS
        ) {
          const resetAngle = hashToUnit(body.id, 401) * Math.PI * 2;
          const resetRadius =
            MIN_ORBIT_RADIUS + hashToUnit(body.id, 402) * (MAX_ORBIT_RADIUS - MIN_ORBIT_RADIUS);
          body.x = Math.cos(resetAngle) * resetRadius;
          body.y = (hashToUnit(body.id, 403) - 0.5) * 1.2;
          body.z = Math.sin(resetAngle) * resetRadius;
          body.vx = 0;
          body.vy = 0;
          body.vz = 0;
        }
      }

      const newPositions = new Map<string, [number, number, number]>();
      for (const body of bodyList) {
        newPositions.set(body.id, [body.x, body.y, body.z]);
      }

      positionsRef.current = newPositions;
      renderSyncAccumulatorRef.current += delta;
      if (renderSyncAccumulatorRef.current >= 1 / 30) {
        setPositions(newPositions);
        renderSyncAccumulatorRef.current = 0;
      }
      return;
    }

    const s = simRef.current;
    if (!s || s.sim.alpha() < 0.005) {
      if (isSettlingRef.current) isSettlingRef.current = false;
      // Ensure the final settled positions are reflected in React state.
      if (positionsRef.current.size > 0) {
        setPositions(positionsRef.current);
      }
      renderSyncAccumulatorRef.current = 0;
      return;
    }

    isSettlingRef.current = true;
    const ticks = Math.min(3, Math.ceil(delta * 60));
    for (let i = 0; i < ticks; i++) {
      s.sim.tick();
    }

    const newPositions = new Map<string, [number, number, number]>();
    for (const n of s.simNodes) {
      newPositions.set(n.id, [n.x, n.y, n.z]);
    }
    positionsRef.current = newPositions;
    // Keep render-time consumers (labels/edges/hit targets) in sync while settling.
    renderSyncAccumulatorRef.current += delta;
    if (renderSyncAccumulatorRef.current >= 1 / 30) {
      setPositions(newPositions);
      renderSyncAccumulatorRef.current = 0;
    }
  });

  return {
    positions,
    positionsRef,
    isSettling: isSettlingRef.current,
  };
}
