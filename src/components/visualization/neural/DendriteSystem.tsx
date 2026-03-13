"use client";

import { useRef, useMemo, useEffect } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { GraphNode } from "@/types";

interface DendriteSystemProps {
  nodes: GraphNode[];
  positions: Map<string, [number, number, number]>;
  edges: { source: string; target: string }[];
  formingNeurons: Set<string>;
}

const MAX_SEGMENTS = 2000;

const dendriteVertexShader = /* glsl */ `
  attribute float aBirthTime;
  attribute float aDepth;

  uniform float uTime;

  varying float vAlpha;
  varying float vDepth;
  varying float vPulse;

  void main() {
    float age = uTime - aBirthTime;
    vDepth = aDepth;

    // Staggered growth: deeper segments appear later
    float growDelay = aDepth * 0.3;
    float growProgress = smoothstep(growDelay, growDelay + 0.8, age);

    // Scale from 0 to 1
    vec3 pos = position;
    pos.y *= growProgress;

    vec4 worldPos = instanceMatrix * vec4(pos, 1.0);
    vec4 mvPosition = modelViewMatrix * worldPos;

    // Very faint — dendrites should be barely-visible wisps
    vAlpha = mix(0.18, 0.05, aDepth / 3.0) * growProgress;
    
    // Energy pulse passing through dendrites
    vPulse = sin(age * 2.5 - aDepth * 1.5) * 0.5 + 0.5;

    gl_Position = projectionMatrix * mvPosition;
  }
`;

const dendriteFragmentShader = /* glsl */ `
  varying float vAlpha;
  varying float vDepth;
  varying float vPulse;

  void main() {
    // Gradient from base to tip
    vec3 baseColor = vec3(0.2, 0.4, 0.7);
    vec3 tipColor = vec3(0.6, 0.2, 0.5);
    vec3 color = mix(baseColor, tipColor, vDepth / 3.0);
    
    // Add glowing pulse highlight
    color += vec3(0.3, 0.5, 0.8) * vPulse * 0.6;

    gl_FragColor = vec4(color, vAlpha);
  }
`;

interface Branch {
  nodeId: string;
  position: THREE.Vector3;
  direction: THREE.Vector3;
  length: number;
  depth: number;
}

function generateBranches(
  nodeId: string,
  center: [number, number, number],
  neighborPositions: THREE.Vector3[],
  rng: () => number
): Branch[] {
  const branches: Branch[] = [];
  const origin = new THREE.Vector3(...center);
  const numBranches = 2 + Math.floor(rng() * 2); // 2-3 branches

  for (let b = 0; b < numBranches; b++) {
    // Direction: random but biased toward neighbors
    let dir: THREE.Vector3;
    if (neighborPositions.length > 0 && rng() > 0.4) {
      const neighbor = neighborPositions[Math.floor(rng() * neighborPositions.length)];
      dir = neighbor.clone().sub(origin).normalize();
      // Add randomness
      dir.x += (rng() - 0.5) * 0.8;
      dir.y += (rng() - 0.5) * 0.8;
      dir.z += (rng() - 0.5) * 0.8;
      dir.normalize();
    } else {
      // Random direction on unit sphere
      const theta = rng() * Math.PI * 2;
      const phi = Math.acos(2 * rng() - 1);
      dir = new THREE.Vector3(
        Math.sin(phi) * Math.cos(theta),
        Math.sin(phi) * Math.sin(theta),
        Math.cos(phi)
      );
    }

    // Main branch — short wispy tendrils
    const mainLen = 0.15 + rng() * 0.2;
    branches.push({
      nodeId,
      position: origin.clone(),
      direction: dir.clone(),
      length: mainLen,
      depth: 0,
    });

    // Sub-branches (0-1)
    const numSub = Math.floor(rng() * 2);
    let tipPos = origin.clone().add(dir.clone().multiplyScalar(mainLen));

    for (let s = 0; s < numSub; s++) {
      // Slight twist from parent direction
      const subDir = dir.clone();
      subDir.x += (rng() - 0.5) * 1.2;
      subDir.y += (rng() - 0.5) * 1.2;
      subDir.z += (rng() - 0.5) * 1.2;
      subDir.normalize();

      const subLen = mainLen * (0.5 + rng() * 0.3);
      branches.push({
        nodeId,
        position: tipPos.clone(),
        direction: subDir,
        length: subLen,
        depth: s + 1,
      });

      tipPos = tipPos.clone().add(subDir.clone().multiplyScalar(subLen));
    }
  }

  return branches;
}

// Seeded random from node id
function seededRandom(seed: string): () => number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) {
    h = ((h << 5) - h + seed.charCodeAt(i)) | 0;
  }
  return () => {
    h = (h * 1103515245 + 12345) | 0;
    return ((h >>> 16) & 0x7fff) / 0x7fff;
  };
}

export default function DendriteSystem({
  nodes,
  positions,
  edges,
  formingNeurons,
}: DendriteSystemProps) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const birthTimesRef = useRef<Map<string, number>>(new Map());

  // Build neighbor map
  const neighbors = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const e of edges) {
      if (!map.has(e.source)) map.set(e.source, []);
      if (!map.has(e.target)) map.set(e.target, []);
      map.get(e.source)!.push(e.target);
      map.get(e.target)!.push(e.source);
    }
    return map;
  }, [edges]);

  // Only render for connected nodes
  const connectedIds = useMemo(() => {
    const ids = new Set<string>();
    for (const e of edges) {
      ids.add(e.source);
      ids.add(e.target);
    }
    return ids;
  }, [edges]);

  // Generate all branches
  const allBranches = useMemo(() => {
    const branches: Branch[] = [];
    for (const node of nodes) {
      if (!connectedIds.has(node.id)) continue;
      const pos = positions.get(node.id);
      if (!pos) continue;

      const neighborNodes = neighbors.get(node.id) || [];
      const neighborPos = neighborNodes
        .map((id) => positions.get(id))
        .filter(Boolean)
        .map((p) => new THREE.Vector3(...p!));

      const rng = seededRandom(node.id);
      const nodeBranches = generateBranches(node.id, pos, neighborPos, rng);
      branches.push(...nodeBranches);
    }
    return branches.slice(0, MAX_SEGMENTS);
  }, [nodes, positions, edges, connectedIds, neighbors]);

  // Component-local geometry with instance attributes baked in
  const segmentGeometry = useMemo(() => {
    const geo = new THREE.CylinderGeometry(0.003, 0.001, 1, 3);
    geo.translate(0, 0.5, 0); // pivot from base
    geo.setAttribute("aBirthTime", new THREE.InstancedBufferAttribute(new Float32Array(MAX_SEGMENTS), 1));
    geo.setAttribute("aDepth", new THREE.InstancedBufferAttribute(new Float32Array(MAX_SEGMENTS), 1));
    return geo;
  }, []);

  const shaderMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
        },
        vertexShader: dendriteVertexShader,
        fragmentShader: dendriteFragmentShader,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    []
  );

  // Update instance matrices and attributes
  useFrame(() => {
    const mesh = meshRef.current;
    if (!mesh) return;

    const now = performance.now() / 1000;
    shaderMaterial.uniforms.uTime.value = now;

    const birthTimeArr = (segmentGeometry.getAttribute("aBirthTime") as THREE.InstancedBufferAttribute).array as Float32Array;
    const depthArr = (segmentGeometry.getAttribute("aDepth") as THREE.InstancedBufferAttribute).array as Float32Array;

    const dummy = new THREE.Object3D();
    const up = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i < allBranches.length; i++) {
      const branch = allBranches[i];

      // Track birth time
      if (!birthTimesRef.current.has(branch.nodeId)) {
        birthTimesRef.current.set(branch.nodeId, now);
      }

      dummy.position.copy(branch.position);

      // Orient cylinder along branch direction
      const quat = new THREE.Quaternion().setFromUnitVectors(up, branch.direction);
      dummy.quaternion.copy(quat);
      dummy.scale.set(1, branch.length, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      birthTimeArr[i] = birthTimesRef.current.get(branch.nodeId)!;
      depthArr[i] = branch.depth;
    }

    mesh.count = allBranches.length;
    mesh.instanceMatrix.needsUpdate = true;
    (segmentGeometry.getAttribute("aBirthTime") as THREE.InstancedBufferAttribute).needsUpdate = true;
    (segmentGeometry.getAttribute("aDepth") as THREE.InstancedBufferAttribute).needsUpdate = true;
  });

  // Cleanup geometry and material on unmount
  useEffect(() => {
    return () => {
      segmentGeometry.dispose();
      shaderMaterial.dispose();
    };
  }, [segmentGeometry, shaderMaterial]);

  return (
    <instancedMesh
      ref={meshRef}
      args={[segmentGeometry, shaderMaterial, MAX_SEGMENTS]}
      frustumCulled={false}
    />
  );
}
