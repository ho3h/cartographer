import { useRef, useMemo, useEffect } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { HeightmapResult } from "@/lib/terrain/heightmap";
import {
  createTerrainMaterial,
  updateTerrainMaterialTime,
  updateFogLerp,
  updateSentimentMap,
  updateSlopeMap,
  updateTerrainScale,
} from "./shaders/terrain-material";

const HEIGHT_SCALE = 4;
const MORPH_SPEED = 2.5; // height morph completes in ~0.4s
const NORMAL_RECOMPUTE_INTERVAL = 0.12;

interface TerrainMeshProps {
  heightmap: HeightmapResult;
  explorationMap: Float32Array | null;
  sentimentColorMap: Uint8Array | null;
  slopeMap: Uint8Array | null;
  performanceMode?: boolean;
}

export default function TerrainMesh({
  heightmap,
  explorationMap,
  sentimentColorMap,
  slopeMap,
  performanceMode = false,
}: TerrainMeshProps) {
  const meshRef = useRef<THREE.Mesh>(null);
  const materialRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const prevFogTextureRef = useRef<THREE.DataTexture | null>(null);
  const fogLerpProgressRef = useRef(1.0);

  // Height morphing refs
  const currentYRef = useRef<Float32Array | null>(null);
  const targetYRef = useRef<Float32Array | null>(null);
  const morphTRef = useRef(1.0);
  const normalRecomputeTimerRef = useRef(0);

  const { gridSize } = heightmap;
  // Higher tessellation for improved terrain definition on modern hardware.
  const segments = performanceMode ? 63 : 127;

  // Create DataTextures (stable — gridSize is always 256)
  const fogTexture = useMemo(() => {
    const tex = new THREE.DataTexture(
      new Float32Array(gridSize * gridSize),
      gridSize,
      gridSize,
      THREE.RedFormat,
      THREE.FloatType
    );
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }, [gridSize]);

  const sentimentTexture = useMemo(() => {
    const data = new Uint8Array(gridSize * gridSize * 4);
    for (let i = 0; i < gridSize * gridSize; i++) {
      data[i * 4] = 139;
      data[i * 4 + 1] = 115;
      data[i * 4 + 2] = 85;
      data[i * 4 + 3] = 255;
    }
    const tex = new THREE.DataTexture(
      data,
      gridSize,
      gridSize,
      THREE.RGBAFormat,
      THREE.UnsignedByteType
    );
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }, [gridSize]);

  const slopeTexture = useMemo(() => {
    const data = new Uint8Array(gridSize * gridSize * 4);
    const tex = new THREE.DataTexture(
      data,
      gridSize,
      gridSize,
      THREE.RGBAFormat,
      THREE.UnsignedByteType
    );
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }, [gridSize]);

  // Geometry — created ONCE, vertex positions updated via effects
  const geometry = useMemo(() => {
    const geo = new THREE.PlaneGeometry(1, 1, segments, segments);
    geo.rotateX(-Math.PI / 2);
    // Large bounding sphere prevents frustum culling during morphing
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 200);
    return geo;
  }, [segments]);

  // Material — created ONCE, terrainScale updated via uniform
  const material = useMemo(() => {
    const mat = createTerrainMaterial(
      fogTexture, sentimentTexture,
      slopeTexture, [1, 1]
    );
    materialRef.current = mat;
    return mat;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fogTexture, sentimentTexture, slopeTexture]);

  // Apply heightmap: update vertex XZ positions, set morph targets for Y
  useEffect(() => {
    if (!meshRef.current) return;
    const geo = meshRef.current.geometry;
    const posAttr = geo.getAttribute("position");
    const { heights, gridSize: gs, bounds } = heightmap;
    const vertexCount = posAttr.count;
    const newTargetY = new Float32Array(vertexCount);

    for (let i = 0; i < vertexCount; i++) {
      const gx = i % (segments + 1);
      const gz = Math.floor(i / (segments + 1));
      const tx = gx / segments;
      const tz = gz / segments;

      // Set X/Z to world coordinates directly
      posAttr.setX(i, bounds.minX + tx * bounds.width);
      posAttr.setZ(i, bounds.minZ + tz * bounds.depth);

      // Compute target Y from heightmap
      const hx = Math.round(tx * (gs - 1));
      const hz = Math.round(tz * (gs - 1));
      newTargetY[i] = (heights[hz * gs + hx] ?? 0) * HEIGHT_SCALE;
    }

    if (currentYRef.current && currentYRef.current.length === vertexCount) {
      // If a new target arrives mid-morph, start from currently displayed heights.
      const currentDisplayedY = new Float32Array(vertexCount);
      for (let i = 0; i < vertexCount; i++) {
        currentDisplayedY[i] = posAttr.getY(i);
      }
      currentYRef.current = currentDisplayedY;

      posAttr.needsUpdate = true;
      targetYRef.current = newTargetY;
      morphTRef.current = 0;
      normalRecomputeTimerRef.current = 0;
      geo.computeVertexNormals();
    } else {
      // First render — snap immediately
      for (let i = 0; i < vertexCount; i++) {
        posAttr.setY(i, newTargetY[i]);
      }
      currentYRef.current = new Float32Array(newTargetY);
      posAttr.needsUpdate = true;
      normalRecomputeTimerRef.current = 0;
      geo.computeVertexNormals();
    }

    // Update terrain scale uniform for slope hatching shader
    if (materialRef.current) {
      updateTerrainScale(materialRef.current, [bounds.width, bounds.depth]);
    }
  }, [heightmap, segments]);

  // When exploration map changes, snapshot prev texture for GPU lerp
  useEffect(() => {
    if (!explorationMap) return;

    // Clone the current fog texture as "previous" for GPU lerp
    if (fogTexture.image.data) {
      const prevData = new Float32Array(fogTexture.image.data as Float32Array);
      const prevTex = new THREE.DataTexture(
        prevData, gridSize, gridSize, THREE.RedFormat, THREE.FloatType
      );
      prevTex.needsUpdate = true;
      prevFogTextureRef.current = prevTex;
      fogLerpProgressRef.current = 0;
    }

    // Update current fog texture data
    (fogTexture.image.data as Float32Array).set(explorationMap);
    fogTexture.needsUpdate = true;
  }, [explorationMap, fogTexture, gridSize]);

  // Update sentiment texture
  useEffect(() => {
    if (!sentimentColorMap) return;
    (sentimentTexture.image.data as Uint8Array).set(sentimentColorMap);
    sentimentTexture.needsUpdate = true;
    if (materialRef.current) {
      updateSentimentMap(materialRef.current, sentimentTexture);
    }
  }, [sentimentColorMap, sentimentTexture]);

  // Update slope texture
  useEffect(() => {
    if (!slopeMap) return;
    (slopeTexture.image.data as Uint8Array).set(slopeMap);
    slopeTexture.needsUpdate = true;
    if (materialRef.current) {
      updateSlopeMap(materialRef.current, slopeTexture);
    }
  }, [slopeMap, slopeTexture]);

  // Animation: height morphing + fog transition + time uniform
  useFrame((_, delta) => {
    if (!materialRef.current) return;

    // Update shader time
    updateTerrainMaterialTime(
      materialRef.current,
      performance.now() / 1000
    );

    // Smooth height morphing
    if (
      meshRef.current &&
      targetYRef.current &&
      morphTRef.current < 1.0
    ) {
      morphTRef.current = Math.min(1.0, morphTRef.current + delta * MORPH_SPEED);
      const t = morphTRef.current;
      // Smooth ease-in-out
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

      const geo = meshRef.current.geometry;
      const posAttr = geo.getAttribute("position");
      const current = currentYRef.current!;
      const target = targetYRef.current;

      for (let i = 0; i < posAttr.count; i++) {
        posAttr.setY(i, current[i] + (target[i] - current[i]) * eased);
      }

      posAttr.needsUpdate = true;

      // Refresh normals during long morphs so lighting stays stable on reload.
      normalRecomputeTimerRef.current += delta;
      if (normalRecomputeTimerRef.current >= NORMAL_RECOMPUTE_INTERVAL || t >= 1.0) {
        normalRecomputeTimerRef.current = 0;
        geo.computeVertexNormals();
      }

      if (t >= 1.0) {
        currentYRef.current = new Float32Array(target);
        targetYRef.current = null;
      }
    }

    // GPU-side fog lerp — just update the uniform, no CPU texture loop
    if (prevFogTextureRef.current && fogLerpProgressRef.current < 1.0) {
      fogLerpProgressRef.current = Math.min(1.0, fogLerpProgressRef.current + delta);
      updateFogLerp(
        materialRef.current,
        prevFogTextureRef.current,
        fogTexture,
        fogLerpProgressRef.current
      );
      if (fogLerpProgressRef.current >= 1.0) {
        prevFogTextureRef.current = null;
      }
    }
  });

  return (
    <mesh
      ref={meshRef}
      geometry={geometry}
      material={material}
      receiveShadow
    />
  );
}
