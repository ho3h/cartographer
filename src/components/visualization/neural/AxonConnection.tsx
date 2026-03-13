"use client";

import { useRef, useMemo, useEffect } from "react";
import { useFrame } from "@react-three/fiber";
import { Text, Billboard } from "@react-three/drei";
import * as THREE from "three";

interface AxonConnectionProps {
  start: [number, number, number];
  end: [number, number, number];
  label?: string;
  isForming: boolean;
  edgeKey: string;
  hoveredNodeId?: string | null;
  sourceId: string;
  targetId: string;
  groupIndex?: number;
  groupTotal?: number;
  sourceDegree?: number;
  targetDegree?: number;
}

const axonVertexShader = /* glsl */ `
  attribute float pathT;

  uniform float uProgress;

  varying float vPathT;

  void main() {
    vPathT = pathT;

    vec3 pos = position;

    // Collapse ungrown portion to the wavefront
    if (pathT > uProgress) {
      pos = position;
    }

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const axonFragmentShader = /* glsl */ `
  varying float vPathT;
  uniform float uProgress;
  uniform float uOpacityMult;

  void main() {
    // Smooth growth front instead of harsh discard
    float growthAlpha = 1.0 - smoothstep(uProgress - 0.05, uProgress + 0.01, vPathT);
    if (growthAlpha <= 0.01) discard;

    // Fade out edges smoothly behind the growth front
    float frontGlow = 1.0 - smoothstep(0.0, 0.08, max(0.0, uProgress - vPathT));
    
    // Fade out softly at the midpoint (vPathT = 0.5) to reduce visual clutter
    // Brightest at the ends (0.0 and 1.0), dimmest in the middle
    float distanceToMid = abs(vPathT - 0.5) * 2.0; // 0 at mid, 1 at ends
    float midFade = mix(0.1, 1.0, pow(distanceToMid, 1.5)); 

    float alpha = mix(0.1, 0.6, frontGlow) * midFade * uOpacityMult * growthAlpha;

    gl_FragColor = vec4(1.0, 1.0, 1.0, alpha);
  }
`;

/**
 * Build straight line curve. Exported so NeuralScene can call it
 * with the same start/end to get matching particle paths if needed.
 */
export function buildAxonCurve(
  start: [number, number, number],
  end: [number, number, number],
  edgeKey: string,
  groupIndex: number = 0,
  groupTotal: number = 1,
  sourceDegree: number = 0,
  targetDegree: number = 0
): THREE.Curve<THREE.Vector3> {
  const s = new THREE.Vector3(...start);
  const e = new THREE.Vector3(...end);
  const dist = s.distanceTo(e);
  const dir = e.clone().sub(s).normalize();

  // Use a mostly screen-plane perpendicular so opposite bends are visibly separated.
  let safePerp = new THREE.Vector3(-dir.y, dir.x, 0);
  if (safePerp.lengthSq() < 1e-6) {
    safePerp = new THREE.Vector3(-dir.z, 0, dir.x);
  }
  if (safePerp.lengthSq() < 1e-6) {
    safePerp = new THREE.Vector3(1, 0, 0);
  }
  safePerp.normalize();
  const midpoint = s.clone().lerp(e, 0.5);
  
  // If it's a single edge, just use a straight line
  if (groupTotal <= 1) {
    // Still bend slightly for fan-out/fan-in so nearby branches don't visually merge.
    const branchPressure = Math.max(sourceDegree, targetDegree) - 1;
    if (branchPressure <= 0 || dist < 0.2) {
      return new THREE.LineCurve3(s, e);
    }

    let hash = 0;
    for (let i = 0; i < edgeKey.length; i++) {
      hash = (hash * 31 + edgeKey.charCodeAt(i)) >>> 0;
    }
    const signedSeed = ((hash % 2000) / 1000 - 1) || 0.25; // [-1, 1], avoid near-zero
    const bendStrength = THREE.MathUtils.clamp(branchPressure / 4, 0.25, 1.0);
    const bendAmount = dist * 0.12 * bendStrength * signedSeed;
    const control = midpoint.add(safePerp.multiplyScalar(bendAmount));
    return new THREE.QuadraticBezierCurve3(s, control, e);
  }

  // Multiple edges in same direction: distribute lanes around the edge axis so they never overlap.
  const outwardHint = midpoint.clone().normalize();
  const axisA = outwardHint.sub(dir.clone().multiplyScalar(outwardHint.dot(dir)));
  if (axisA.lengthSq() < 1e-6) {
    axisA.copy(safePerp);
  } else {
    axisA.normalize();
  }

  const axisB = new THREE.Vector3().crossVectors(dir, axisA);
  if (axisB.lengthSq() < 1e-6) {
    axisB.copy(new THREE.Vector3().crossVectors(dir, safePerp));
  }
  axisB.normalize();

  // Evenly place each relation on a circle around the segment axis.
  // For total=2 this yields exact opposite bends (angle 0 and pi).
  const angle = (Math.PI * 2 * groupIndex) / groupTotal;
  const radialDir = axisA
    .clone()
    .multiplyScalar(Math.cos(angle))
    .add(axisB.clone().multiplyScalar(Math.sin(angle)))
    .normalize();

  const spread = dist * THREE.MathUtils.clamp(0.12 + groupTotal * 0.02, 0.14, 0.26);
  const control = midpoint.add(radialDir.multiplyScalar(spread));

  return new THREE.QuadraticBezierCurve3(s, control, e);
}

function AxonLabel({
  text,
  position,
  progressRef,
  opacityMult = 1.0,
}: {
  text: string;
  position: [number, number, number];
  progressRef: React.MutableRefObject<number>;
  opacityMult?: number;
}) {
  const textRef = useRef<any>(null);

  useFrame(() => {
    if (textRef.current) {
      // Fade in smoothly between progress 0.5 and 0.8
      const p = progressRef.current;
      const opacity = THREE.MathUtils.clamp((p - 0.5) / 0.3, 0, 1) * 0.7 * opacityMult; // max 0.7 opacity
      textRef.current.fillOpacity = opacity;
      textRef.current.outlineOpacity = opacity;
    }
  });

  return (
    <Billboard position={position} follow={true}>
      <Text
        ref={textRef}
        fontSize={0.15}
        font="/fonts/RobotoMono-Regular.woff"
        color="#c0c0c0"
        anchorX="center"
        anchorY="middle"
        outlineWidth={0.012}
        outlineBlur={0}
        outlineColor="#000000"
        depthOffset={-1}
        renderOrder={5}
        fillOpacity={0}
        outlineOpacity={0}
      >
        {text}
      </Text>
    </Billboard>
  );
}

export default function AxonConnection({
  start,
  end,
  label,
  isForming,
  edgeKey,
  hoveredNodeId,
  sourceId,
  targetId,
  groupIndex = 0,
  groupTotal = 1,
  sourceDegree = 0,
  targetDegree = 0,
}: AxonConnectionProps) {
  const meshRef = useRef<THREE.Mesh>(null);
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const progressRef = useRef(isForming ? 0 : 1);

  // Reset progress when isForming changes to true
  useEffect(() => {
    if (isForming) {
      progressRef.current = 0;
    }
  }, [isForming]);

  // Build the tube geometry with pathT attribute
  const { geometry, midpoint, angle } = useMemo(() => {
    const s = new THREE.Vector3(...start);
    const e = new THREE.Vector3(...end);
    const curve = buildAxonCurve(
      start,
      end,
      edgeKey,
      groupIndex,
      groupTotal,
      sourceDegree,
      targetDegree
    );
    const segments = groupTotal > 1 ? 16 : 1; // Straight line needs very few segments, curves need more
    const radialSegments = 4; // Minimal geometry for performance
    const radius = 0.008; // keep stable width; orbit model is mass-driven, not relation-driven

    const tubeGeo = new THREE.TubeGeometry(curve, segments, radius, radialSegments, false);

    // Compute pathT for each vertex (progress along the tube 0-1)
    const posAttr = tubeGeo.getAttribute("position");
    const pathTValues = new Float32Array(posAttr.count);

    // TubeGeometry lays out vertices in rings along the path
    const ringSize = radialSegments + 1;
    const numRings = segments + 1;
    for (let ring = 0; ring < numRings; ring++) {
      const t = ring / segments;
      for (let j = 0; j < ringSize; j++) {
        const vertIdx = ring * ringSize + j;
        if (vertIdx < pathTValues.length) {
          pathTValues[vertIdx] = t;
        }
      }
    }

    tubeGeo.setAttribute("pathT", new THREE.BufferAttribute(pathTValues, 1));

    // Evaluate curve at exactly t=0.5 to get true midpoint
    const trueMidpoint = curve.getPoint(0.5);
    
    // Calculate direction vector for label alignment
    const direction = new THREE.Vector3().subVectors(e, s).normalize();
    // Get angle in XY plane for rotation (Billboard will handle facing camera)
    const angle = Math.atan2(direction.y, direction.x);
    
    // Slight offset perpendicular to the line to prevent overlap
    const offset = new THREE.Vector3(-direction.y, direction.x, 0).multiplyScalar(0.05);
    
    const labelPos: [number, number, number] = [
      trueMidpoint.x + offset.x,
      trueMidpoint.y + offset.y,
      trueMidpoint.z + offset.z,
    ];

    return { geometry: tubeGeo, midpoint: labelPos, angle };
  }, [
    start[0],
    start[1],
    start[2],
    end[0],
    end[1],
    end[2],
    edgeKey,
    groupIndex,
    groupTotal,
    sourceDegree,
    targetDegree,
  ]);

  const shaderMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uProgress: { value: isForming ? 0 : 1 },
          uOpacityMult: { value: 1.0 },
        },
        vertexShader: axonVertexShader,
        fragmentShader: axonFragmentShader,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    [isForming]
  );

  // Animate growth
  useFrame((_, delta) => {
    if (!materialRef.current) return;

    // Determine opacity multiplier based on hover state
    let targetOpacity = 1.0;
    if (hoveredNodeId) {
      if (sourceId === hoveredNodeId || targetId === hoveredNodeId) {
        targetOpacity = 1.0; // keep full opacity for connected edges
      } else {
        targetOpacity = 0.15; // dim unconnected edges strongly
      }
    }
    
    // Smoothly animate uniforms toward target
    materialRef.current.uniforms.uOpacityMult.value = THREE.MathUtils.lerp(
      materialRef.current.uniforms.uOpacityMult.value,
      targetOpacity,
      delta * 5.0
    );

    // Animate progress
    if (progressRef.current < 1) {
      // Slower, more organic growth curve
      progressRef.current = Math.min(1, progressRef.current + delta / 2.0);
      const easedProgress = 1 - Math.pow(1 - progressRef.current, 4); // Quartic ease-out
      materialRef.current.uniforms.uProgress.value = easedProgress;
    }
  });

  // Cleanup geometry and material on unmount
  useEffect(() => {
    return () => {
      geometry.dispose();
      shaderMaterial.dispose();
    };
  }, [geometry, shaderMaterial]);

  // Format label
  const displayLabel = useMemo(() => {
    if (!label) return null;
    return label
      .split("_")
      .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
      .join(" ");
  }, [label]);

  const opacityMult = !hoveredNodeId ? 1.0 : (sourceId === hoveredNodeId || targetId === hoveredNodeId ? 1.0 : 0.15);

  return (
    <group>
      <mesh ref={meshRef} geometry={geometry}>
        <primitive object={shaderMaterial} ref={materialRef} attach="material" />
      </mesh>
      {displayLabel && (
        <AxonLabel text={displayLabel} position={midpoint} progressRef={progressRef} opacityMult={opacityMult} />
      )}
    </group>
  );
}
