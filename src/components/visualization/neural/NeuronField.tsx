"use client";

import { useRef, useMemo, useEffect, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Text, Billboard } from "@react-three/drei";
import * as THREE from "three";
import type { GraphNode } from "@/types";

interface NeuronFieldProps {
  nodes: GraphNode[];
  positions: Map<string, [number, number, number]>;
  positionsRef: React.RefObject<Map<string, [number, number, number]>>;
  allTypes: string[];
  edges: { source: string; target: string }[];
  formingNeurons: Set<string>;
  showWeights?: boolean;
  onNodeClick?: (node: GraphNode) => void;
  hoveredNodeId?: string | null;
  onNodeHover?: (nodeId: string | null) => void;
}

const neuronVertexShader = /* glsl */ `
  attribute float aBirthTime;
  attribute float aImportance;
  attribute float aHoverState; // 0 = normal, 1 = hovered, 0.2 = dimmed

  uniform float uTime;

  varying float vAlpha;
  varying float vEmissive;
  varying float vHoverState;
  varying vec3 vNormal;
  varying vec3 vViewPosition;

  void main() {
    float age = uTime - aBirthTime;
    vHoverState = aHoverState;

    // Coalescence: smooth scale-in over 1.2s with slight overshoot for organic feel
    float t = clamp(age / 1.2, 0.0, 1.0);
    float formScale = t * t * (3.0 - 2.0 * t); // smoothstep curve
    // Slight elastic overshoot: peak at ~1.08x then settle to 1.0
    formScale = formScale * (1.0 + 0.08 * sin(t * 3.14159));

    // Dramatic scaling based on importance
    float baseSize = 0.15;
    float importanceScale = baseSize * (1.0 + pow(aImportance, 1.5) * 6.0);

    float hoverScale = 1.0;

    vec3 pos = position * importanceScale * hoverScale * formScale;

    vec4 worldPos = instanceMatrix * vec4(pos, 1.0);
    vNormal = normalize((instanceMatrix * vec4(normal, 0.0)).xyz);

    vec4 mvPosition = modelViewMatrix * worldPos;
    vViewPosition = -mvPosition.xyz;

    // Opacity fade-in over birth period
    float birthAlpha = smoothstep(0.0, 0.8, age);

    // Opacity and brightness based on importance and hover state
    float baseAlpha = mix(0.5, 1.0, aImportance);
    float baseEmissive = mix(0.7, 1.4, aImportance);

    // If dimmed (0.2), reduce opacity and emissive
    float isDimmed = step(0.1, aHoverState) * (1.0 - step(0.5, aHoverState));
    float isHovered = step(0.9, aHoverState);

    vAlpha = baseAlpha * birthAlpha * mix(1.0, 0.2, isDimmed);
    vAlpha = mix(vAlpha, 1.0, isHovered); // Full opacity if hovered

    vEmissive = baseEmissive * mix(1.0, 0.3, isDimmed);
    vEmissive = mix(vEmissive, 1.8, isHovered); // Extra bright if hovered

    gl_Position = projectionMatrix * mvPosition;
  }
`;

const neuronFragmentShader = /* glsl */ `
  varying float vAlpha;
  varying float vEmissive;
  varying float vHoverState;
  varying vec3 vNormal;
  varying vec3 vViewPosition;

  void main() {
    // Pure white core, strict monochromatic palette
    vec3 baseColor = vec3(1.0);
    
    // Dimmed nodes fall back to dark grey, not blue
    float isDimmed = step(0.1, vHoverState) * (1.0 - step(0.5, vHoverState));
    vec3 dimmedColor = vec3(0.25);
    vec3 color = mix(baseColor, dimmedColor, isDimmed);
    
    // Fresnel rim lighting for a frosted glass / subsurface effect
    vec3 viewDir = normalize(vViewPosition);
    float fresnelTerm = dot(viewDir, normalize(vNormal));
    fresnelTerm = clamp(1.0 - fresnelTerm, 0.0, 1.0);
    float fresnelPow = pow(fresnelTerm, 3.0);
    
    // Inner core
    float core = pow(max(dot(viewDir, normalize(vNormal)), 0.0), 2.5);
    
    // Combine core brightness and fresnel glow
    vec3 finalColor = color * (core * 1.2 + fresnelPow * 1.5);
    finalColor *= vEmissive;

    // Adjust alpha to be solid at the core and rim, more transparent in between
    float glassAlpha = mix(vAlpha * 0.4, vAlpha, fresnelPow);
    glassAlpha = max(glassAlpha, core * vAlpha);

    gl_FragColor = vec4(finalColor, glassAlpha);
  }
`;

const MAX_NEURONS = 500;

function inferMass(connCount: number, maxConnections: number): number {
  const importance = maxConnections > 0 ? connCount / maxConnections : 0;
  return 1 + Math.pow(importance, 1.5) * 24;
}

export default function NeuronField({
  nodes,
  positions,
  positionsRef,
  edges,
  showWeights = false,
  onNodeClick,
  hoveredNodeId,
  onNodeHover,
}: NeuronFieldProps) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const [internalHoveredId, setInternalHoveredId] = useState<string | null>(null);
  const hoverTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  
  // Use either external hover state or internal fallback
  const activeHoveredId = hoveredNodeId !== undefined ? hoveredNodeId : internalHoveredId;
  
  const birthTimesRef = useRef<Map<string, number>>(new Map());

  // Create geometry with instance attributes
  const geometry = useMemo(() => {
    // Higher detail for smooth, clean spheres
    // Base radius is 1.0 so we can scale easily with importanceScale
    const geo = new THREE.IcosahedronGeometry(1.0, 3);
    geo.setAttribute("aBirthTime", new THREE.InstancedBufferAttribute(new Float32Array(MAX_NEURONS), 1));
    geo.setAttribute("aImportance", new THREE.InstancedBufferAttribute(new Float32Array(MAX_NEURONS), 1));
    geo.setAttribute("aHoverState", new THREE.InstancedBufferAttribute(new Float32Array(MAX_NEURONS), 1));
    return geo;
  }, []);

  const shaderMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
        },
        vertexShader: neuronVertexShader,
        fragmentShader: neuronFragmentShader,
        transparent: true,
        depthWrite: false, // Prevents transparent sorting issues
        side: THREE.FrontSide,
      }),
    []
  );

  // Count connections per node for importance
  const connectionCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of edges) {
      counts.set(e.source, (counts.get(e.source) || 0) + 1);
      counts.set(e.target, (counts.get(e.target) || 0) + 1);
    }
    return counts;
  }, [edges]);

  const maxConnections = useMemo(() => {
    let max = 1;
    for (const c of connectionCounts.values()) {
      if (c > max) max = c;
    }
    return max;
  }, [connectionCounts]);

  // Connected node IDs
  const connectedIds = useMemo(() => {
    const ids = new Set<string>();
    for (const e of edges) {
      ids.add(e.source);
      ids.add(e.target);
    }
    return ids;
  }, [edges]);

  // Visible nodes list (stable order, connected only)
  const visibleNodes = useMemo(() => {
    return nodes.filter((n) => connectedIds.has(n.id));
  }, [nodes, connectedIds]);

  // Build hovered node's immediate neighbors to highlight sub-network
  const hoveredNeighbors = useMemo(() => {
    if (!activeHoveredId) return new Set<string>();
    const neighbors = new Set<string>([activeHoveredId]);
    for (const e of edges) {
      if (e.source === activeHoveredId) neighbors.add(e.target);
      if (e.target === activeHoveredId) neighbors.add(e.source);
    }
    return neighbors;
  }, [activeHoveredId, edges]);

  // Update instance data when nodes/positions change
  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    if (visibleNodes.length === 0) {
      mesh.count = 0;
      return;
    }

    const now = performance.now() / 1000;
    const dummy = new THREE.Object3D();

    const birthTimeArr = (geometry.getAttribute("aBirthTime") as THREE.InstancedBufferAttribute).array as Float32Array;
    const importanceArr = (geometry.getAttribute("aImportance") as THREE.InstancedBufferAttribute).array as Float32Array;
    const hoverStateArr = (geometry.getAttribute("aHoverState") as THREE.InstancedBufferAttribute).array as Float32Array;

    let instanceIdx = 0;
    for (const node of visibleNodes) {
      const pos = positions.get(node.id);
      if (!pos || instanceIdx >= MAX_NEURONS) continue;

      // Track birth time (only set once per node)
      if (!birthTimesRef.current.has(node.id)) {
        birthTimesRef.current.set(node.id, now);
      }

      dummy.position.set(pos[0], pos[1], pos[2]);
      dummy.updateMatrix();
      mesh.setMatrixAt(instanceIdx, dummy.matrix);

      birthTimeArr[instanceIdx] = birthTimesRef.current.get(node.id)!;
      importanceArr[instanceIdx] = (connectionCounts.get(node.id) || 0) / maxConnections;
      
      // Calculate hover state
      if (!activeHoveredId) {
        hoverStateArr[instanceIdx] = 0; // normal
      } else if (node.id === activeHoveredId) {
        hoverStateArr[instanceIdx] = 1.0; // hovered
      } else if (hoveredNeighbors.has(node.id)) {
        hoverStateArr[instanceIdx] = 0.5; // direct neighbor
      } else {
        hoverStateArr[instanceIdx] = 0.2; // dimmed
      }

      instanceIdx++;
    }

    mesh.count = instanceIdx;
    mesh.instanceMatrix.needsUpdate = true;
    (geometry.getAttribute("aBirthTime") as THREE.InstancedBufferAttribute).needsUpdate = true;
    (geometry.getAttribute("aImportance") as THREE.InstancedBufferAttribute).needsUpdate = true;
    (geometry.getAttribute("aHoverState") as THREE.InstancedBufferAttribute).needsUpdate = true;
  }, [visibleNodes, positions, connectionCounts, maxConnections, geometry, activeHoveredId, hoveredNeighbors]);

  // Per-frame: update uniforms + instance matrices from live ref positions
  useFrame(() => {
    const mesh = meshRef.current;
    if (!mesh) return;

    const now = performance.now() / 1000;
    shaderMaterial.uniforms.uTime.value = now;

    // Update instance matrices from live positions ref (for smooth settling)
    const livePositions = positionsRef.current;
    const dummy = new THREE.Object3D();
    let idx = 0;
    for (const node of visibleNodes) {
      const pos = livePositions.get(node.id);
      if (!pos || idx >= MAX_NEURONS) continue;

      dummy.position.set(pos[0], pos[1], pos[2]);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);
      idx++;
    }
    if (idx > 0) mesh.instanceMatrix.needsUpdate = true;
  });

  // Invisible sphere geometry for click targets
  // Based on the base node radius of 1.0, we just need to scale it by importanceScale
  const hitGeometry = useMemo(() => new THREE.SphereGeometry(1.0, 8, 6), []);
  const coronaGeometry = useMemo(() => new THREE.PlaneGeometry(3.0, 3.0), []);
  const coronaMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          color: { value: new THREE.Color("#ffffff") },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 color;
          varying vec2 vUv;
          void main() {
            float dist = length(vUv - 0.5);
            float alpha = smoothstep(0.5, 0.0, dist);
            alpha = pow(alpha, 1.5) * 0.4; // Soft volumetric falloff
            gl_FragColor = vec4(color, alpha);
          }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    []
  );

  // Cleanup geometries and material on unmount
  useEffect(() => {
    return () => {
      geometry.dispose();
      shaderMaterial.dispose();
      hitGeometry.dispose();
      coronaGeometry.dispose();
      coronaMaterial.dispose();
    };
  }, [geometry, shaderMaterial, hitGeometry, coronaGeometry, coronaMaterial]);

  return (
    <>
      <instancedMesh
        ref={meshRef}
        args={[geometry, shaderMaterial, MAX_NEURONS]}
        frustumCulled={false}
        raycast={() => {}} // Disable InstancedMesh raycasting — use hit spheres instead
      />

      {/* Invisible hit targets + labels per node */}
      {visibleNodes.map((node) => {
        const pos = positions.get(node.id);
        if (!pos) return null;
        const isHovered = activeHoveredId === node.id;
        const isDimmed = activeHoveredId && !isHovered && !hoveredNeighbors.has(node.id);
        
        // Calculate importance scale for hit target and label positioning
        const connCount = connectionCounts.get(node.id) || 0;
        const importance = maxConnections > 0 ? connCount / maxConnections : 0;
        // MUST MATCH SHADER: baseSize * (1.0 + pow(importance, 1.5) * 6.0)
        const baseSize = 0.15;
        const importanceScale = baseSize * (1.0 + Math.pow(importance, 1.5) * 6.0);
        let labelOpacity = 0.5 + importance * 0.5;
        if (isDimmed) labelOpacity *= 0.2;
        
        return (
          <group key={node.id} position={pos}>
            {/* Invisible click target sphere - scaled by importance */}
            <mesh
              geometry={hitGeometry}
              scale={[importanceScale * 1.5, importanceScale * 1.5, importanceScale * 1.5]}
              onClick={(e) => {
                e.stopPropagation();
                onNodeClick?.(node);
              }}
              onPointerOver={(e) => {
                e.stopPropagation();
                document.body.style.cursor = "pointer";
                
                // Set immediately for internal snappiness if needed, or rely strictly on timeout
                // Let's rely strictly on timeout for visual changes
                if (hoverTimeoutRef.current) {
                  clearTimeout(hoverTimeoutRef.current);
                }
                
                hoverTimeoutRef.current = setTimeout(() => {
                  setInternalHoveredId(node.id);
                  onNodeHover?.(node.id);
                }, 500);
              }}
              onPointerOut={(e) => {
                e.stopPropagation();
                document.body.style.cursor = "auto";
                
                if (hoverTimeoutRef.current) {
                  clearTimeout(hoverTimeoutRef.current);
                  hoverTimeoutRef.current = null;
                }
                
                setInternalHoveredId(null);
                onNodeHover?.(null);
              }}
              visible={false}
            />
            {isHovered && (
              <Billboard position={[0, 0, 0]} follow={true}>
                <mesh geometry={coronaGeometry} material={coronaMaterial} scale={[importanceScale, importanceScale, 1]} />
              </Billboard>
            )}
            {/* Label - offset further up for larger nodes */}
            <Billboard
              position={[0, importanceScale + 0.1, 0]}
              follow={true}
            >
              <Text
                fontSize={0.22}
                font="/fonts/RobotoMono-Regular.woff"
                color={isHovered ? "#ffffff" : "#a0a0a0"}
                anchorX="center"
                anchorY="bottom"
                outlineWidth={0.015}
                outlineBlur={0}
                outlineColor="#000000"
                depthOffset={-1}
                renderOrder={10}
                fillOpacity={isHovered ? 1.0 : labelOpacity}
                outlineOpacity={isHovered ? 0.9 : labelOpacity * 0.9}
              >
                {showWeights
                  ? `${node.name} · m:${inferMass(connCount, maxConnections).toFixed(1)}`
                  : node.name}
              </Text>
            </Billboard>
          </group>
        );
      })}
    </>
  );
}
