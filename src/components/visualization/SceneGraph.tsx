"use client";

import { useRef, useMemo, useEffect, useState, Suspense } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Text, Line, Billboard } from "@react-three/drei";
import * as THREE from "three";
import type { GraphNode, GraphEdge, SentimentValue } from "@/types";
import { sampleHeightmap, type HeightmapResult } from "@/lib/terrain/heightmap";
import { useGraphStore } from "@/stores/graph-store";
import TerrainMesh from "./TerrainMesh";
import ParticleField from "./ParticleField";
import CameraController from "./CameraController";
// import RiverLines from "./RiverLines"; // Rivers temporarily hidden
import { forceSimulation, forceLink, forceManyBody, forceCenter } from "d3-force-3d";
import type { RiverPath } from "@/lib/terrain/rivers";

const HEIGHT_SCALE = 4;
const NODE_HOVER_OFFSET = 0.5;

const SENTIMENT_COLORS: Record<string, string> = {
  frustrated: "#cc4444",
  anxious: "#cc7733",
  neutral: "#888888",
  excited: "#4488cc",
  proud: "#8855aa",
  conflicted: "#ccaa33",
  resigned: "#666666",
  curious: "#44aa88",
};

const TYPE_COLORS = [
  "#55aa55", // green
  "#aa7744", // brown
  "#5577aa", // blue
  "#aa8833", // gold
  "#8855aa", // purple
  "#55aa88", // teal
  "#aa5555", // red
  "#88aa44", // lime
  "#aa5588", // pink
  "#5588aa", // steel
];

function getTypeColor(type: string, allTypes: string[]): string {
  const index = allTypes.indexOf(type);
  return TYPE_COLORS[index % TYPE_COLORS.length];
}

function MapMarker({
  position,
  color,
  sentiment,
  name,
  onClick,
}: {
  position: [number, number, number];
  color: string;
  sentiment?: string;
  name: string;
  onClick?: () => void;
}) {
  const markerColor = sentiment ? SENTIMENT_COLORS[sentiment] || color : color;
  const [hovered, setHovered] = useState(false);
  const meshRef = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    if (!meshRef.current) return;
    const t = state.clock.getElapsedTime();
    // Rotate
    meshRef.current.rotation.y = t * 0.5;
    // Float
    meshRef.current.position.y = 0.4 + Math.sin(t * 2 + position[0] * 10) * 0.05;
  });

  return (
    <group position={position}>
      {/* Upgraded marker */}
      <mesh
        ref={meshRef}
        position={[0, 0.4, 0]}
        castShadow
        onClick={(e) => {
          e.stopPropagation();
          onClick?.();
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHovered(true);
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          setHovered(false);
          document.body.style.cursor = "auto";
        }}
      >
        <octahedronGeometry args={[hovered ? 0.24 : 0.18, 0]} />
        <meshStandardMaterial 
          color={hovered ? "#ffffff" : markerColor} 
          metalness={0.2} 
          roughness={0.1}
        />
      </mesh>
      {/* Label */}
      <Billboard position={[0, 0.75, 0]} follow lockX={false} lockY={false} lockZ={false}>
        <Text
          fontSize={0.28}
          color={hovered ? "#ffffff" : "#aaaaaa"}
          anchorX="center"
          anchorY="bottom"
          outlineWidth={0.012}
          outlineBlur={0}
          outlineColor="#000000"
        >
          {name}
        </Text>
      </Billboard>
    </group>
  );
}

function PathEdge({
  start,
  end,
  label,
}: {
  start: [number, number, number];
  end: [number, number, number];
  label?: string;
}) {
  const points = useMemo(
    () => [start, end] as [number, number, number][],
    [start, end]
  );

  // Midpoint for label placement, slightly above the line
  const midpoint = useMemo<[number, number, number]>(
    () => [
      (start[0] + end[0]) / 2,
      (start[1] + end[1]) / 2 + 0.25,
      (start[2] + end[2]) / 2,
    ],
    [start, end]
  );

  // Format label: UPPER_SNAKE_CASE → Title Case
  const displayLabel = useMemo(() => {
    if (!label) return null;
    return label
      .split("_")
      .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
      .join(" ");
  }, [label]);

  return (
    <group>
      <Line
        points={points}
        color="#8877aa"
        lineWidth={1.5}
        opacity={0.6}
        transparent
      />
      {displayLabel && (
        <Billboard position={midpoint} follow lockX={false} lockY={false} lockZ={false}>
          <Text
            fontSize={0.24}
            color="#cccddd"
            anchorX="center"
            anchorY="bottom"
            outlineWidth={0.012}
            outlineBlur={0}
            outlineColor="#000000"
          >
            {displayLabel}
          </Text>
        </Billboard>
      )}
    </group>
  );
}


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

function GraphScene({
  nodes,
  edges,
  heightmap,
  explorationMap,
  sentimentColorMap,
  slopeMap,
  rivers,
  currentExchangeIndex,
  performanceMode,
  onNodeClick,
}: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  heightmap: HeightmapResult | null;
  explorationMap: Float32Array | null;
  sentimentColorMap: Uint8Array | null;
  slopeMap: Uint8Array | null;
  rivers: RiverPath[] | null;
  currentExchangeIndex: number;
  performanceMode: boolean;
  onNodeClick?: (node: GraphNode) => void;
}) {
  const positionsRef = useRef<Map<string, [number, number, number]>>(new Map());
  const recomputeTerrainFromPositions = useGraphStore((s) => s.recomputeTerrainFromPositions);
  const simRef = useRef<{ sim: ReturnType<typeof forceSimulation>; simNodes: SimNode[] } | null>(null);
  const isFirstLayoutRef = useRef(true);
  const terrainTimerRef = useRef(0);
  const prevNodeLenRef = useRef(0);
  const prevEdgeLenRef = useRef(0);
  const [visibleNodeCount, setVisibleNodeCount] = useState(0);
  const [visibleEdgeCount, setVisibleEdgeCount] = useState(0);

  useEffect(() => {
    const prevLen = prevNodeLenRef.current;
    const nextLen = nodes.length;

    if (nextLen <= prevLen) {
      setVisibleNodeCount(nextLen);
      prevNodeLenRef.current = nextLen;
      return;
    }

    const step = performanceMode ? 1 : 2;
    const intervalMs = performanceMode ? 130 : 80;
    const timer = setInterval(() => {
      setVisibleNodeCount((count) => {
        const updated = Math.min(nextLen, count + step);
        if (updated >= nextLen) clearInterval(timer);
        return updated;
      });
    }, intervalMs);

    prevNodeLenRef.current = nextLen;
    return () => clearInterval(timer);
  }, [nodes.length, performanceMode]);

  useEffect(() => {
    const prevLen = prevEdgeLenRef.current;
    const nextLen = edges.length;

    if (nextLen <= prevLen) {
      setVisibleEdgeCount(nextLen);
      prevEdgeLenRef.current = nextLen;
      return;
    }

    // Slightly slower edge reveal keeps transitions readable.
    const step = performanceMode ? 1 : 2;
    const intervalMs = performanceMode ? 150 : 100;
    const timer = setInterval(() => {
      setVisibleEdgeCount((count) => {
        const updated = Math.min(nextLen, count + step);
        if (updated >= nextLen) clearInterval(timer);
        return updated;
      });
    }, intervalMs);

    prevEdgeLenRef.current = nextLen;
    return () => clearInterval(timer);
  }, [edges.length, performanceMode]);

  useEffect(() => {
    if (nodes.length === 0) return;

    const simNodes: SimNode[] = nodes.map((n) => {
      const existing = positionsRef.current.get(n.id);
      return {
        ...n,
        x: existing?.[0] ?? (Math.random() - 0.5) * 10,
        y: existing?.[1] ?? (Math.random() - 0.5) * 10,
        z: existing?.[2] ?? (Math.random() - 0.5) * 10,
        // Pin existing nodes so they don't drift — only new nodes move freely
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
      .force("link", forceLink(simEdges).distance(8).strength(0.4))
      .force("charge", forceManyBody().strength(-8).distanceMax(30))
      .force("center", forceCenter())
      .stop();

    if (isFirstLayoutRef.current) {
      // Initial layout: synchronous ticks to show terrain immediately
      sim.alpha(0.5);
      for (let i = 0; i < 80; i++) sim.tick();
      isFirstLayoutRef.current = false;

      const newPositions = new Map<string, [number, number, number]>();
      for (const n of simNodes) {
        newPositions.set(n.id, [n.x, n.y, n.z]);
      }
      positionsRef.current = newPositions;
      // Defer terrain computation to let browser process WebRTC audio + paint a frame
      requestAnimationFrame(() => recomputeTerrainFromPositions(newPositions));
    } else {
      // Incremental: very gentle reheat so new nodes settle without disturbing existing ones
      sim.alpha(0.15);
      sim.alphaDecay(0.08);

      // Run a few synchronous ticks to let new nodes find their place quickly
      for (let i = 0; i < 30; i++) sim.tick();

      // Now unpin all nodes but with very low remaining alpha
      for (const n of simNodes) {
        n.fx = undefined;
        n.fy = undefined;
        n.fz = undefined;
      }

      const newPositions = new Map<string, [number, number, number]>();
      for (const n of simNodes) {
        newPositions.set(n.id, [n.x, n.y, n.z]);
      }
      positionsRef.current = newPositions;
      // Trigger terrain recompute immediately after incremental layout settles
      requestAnimationFrame(() => recomputeTerrainFromPositions(newPositions));
    }

    simRef.current = { sim, simNodes };
    terrainTimerRef.current = 0;
  }, [nodes, edges, recomputeTerrainFromPositions]);

  // Animate force simulation smoothly across frames
  useFrame((_, delta) => {
    const s = simRef.current;
    if (!s || s.sim.alpha() < 0.005) return;

    // Tick 1-3 times per frame (proportional to frame time)
    const ticks = Math.min(3, Math.ceil(delta * 60));
    for (let i = 0; i < ticks; i++) {
      s.sim.tick();
    }

    // Update position refs
    const newPositions = new Map<string, [number, number, number]>();
    for (const n of s.simNodes) {
      newPositions.set(n.id, [n.x, n.y, n.z]);
    }
    positionsRef.current = newPositions;

    // Recompute terrain at intervals (not every frame — it's expensive)
    terrainTimerRef.current += delta;
    const recomputeInterval = performanceMode ? 1.8 : 1.0;
    if (terrainTimerRef.current > recomputeInterval || s.sim.alpha() < 0.01) {
      terrainTimerRef.current = 0;
      recomputeTerrainFromPositions(newPositions);
    }
  });

  // Only show nodes that have at least one edge (connected nodes build fluidly)
  const connectedNodeIds = useMemo(() => {
    const ids = new Set<string>();
    for (const e of edges) {
      ids.add(e.source);
      ids.add(e.target);
    }
    return ids;
  }, [edges]);

  const connectedNodes = useMemo(
    () => nodes.filter((n) => connectedNodeIds.has(n.id)),
    [nodes, connectedNodeIds]
  );

  const visibleNodes = useMemo(
    () => connectedNodes.slice(0, Math.min(visibleNodeCount, connectedNodes.length)),
    [connectedNodes, visibleNodeCount]
  );
  const visibleEdges = useMemo(
    () => edges.slice(0, Math.min(visibleEdgeCount, edges.length)),
    [edges, visibleEdgeCount]
  );

  const allTypes = useMemo(
    () => [...new Set(nodes.map((n) => n.type))],
    [nodes]
  );

  // Compute terrain-aware positions
  const terrainPositions = useMemo(() => {
    const result = new Map<string, [number, number, number]>();
    for (const node of visibleNodes) {
      const forcePos = positionsRef.current.get(node.id);
      if (!forcePos) continue;

      const [fx, , fz] = forcePos;
      if (heightmap) {
        const terrainY = sampleHeightmap(heightmap, fx, fz) * HEIGHT_SCALE;
        result.set(node.id, [fx, terrainY + NODE_HOVER_OFFSET, fz]);
      } else {
        result.set(node.id, forcePos);
      }
    }
    return result;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleNodes, edges, heightmap]);

  // Active nodes for particles (within last 2 exchanges)
  const activeNodes = useMemo(() => {
    return visibleNodes
      .filter((n) => {
        if (n.lastExchangeIndex == null) return false;
        return currentExchangeIndex - n.lastExchangeIndex <= 2;
      })
      .map((n) => ({
        id: n.id,
        position: (terrainPositions.get(n.id) || [0, 0, 0]) as [number, number, number],
        sentiment: n.sentiment as SentimentValue | undefined,
      }));
  }, [visibleNodes, currentExchangeIndex, terrainPositions]);

  // Fly target: center of the most recently added nodes
  const flyTarget = useMemo(() => {
    const recent = visibleNodes.filter(
      (n) => n.lastExchangeIndex === currentExchangeIndex
    );
    if (recent.length === 0) return null;

    let x = 0, y = 0, z = 0;
    for (const n of recent) {
      const pos = terrainPositions.get(n.id) || [0, 0, 0];
      x += pos[0];
      y += pos[1];
      z += pos[2];
    }
    return [x / recent.length, y / recent.length, z / recent.length] as [number, number, number];
  }, [visibleNodes, currentExchangeIndex, terrainPositions]);

  return (
    <>
      {heightmap && (
        <TerrainMesh
          heightmap={heightmap}
          explorationMap={explorationMap}
          sentimentColorMap={sentimentColorMap}
          slopeMap={slopeMap}
          performanceMode={performanceMode}
        />
      )}
      {/* Rivers temporarily hidden */}
      {/* {rivers && rivers.length > 0 && <RiverLines rivers={rivers} />} */}
      {visibleNodes.map((node) => {
        const pos = terrainPositions.get(node.id) || positionsRef.current.get(node.id) || [0, 0, 0];
        return (
          <MapMarker
            key={node.id}
            position={pos as [number, number, number]}
            color={getTypeColor(node.type, allTypes)}
            sentiment={node.sentiment}
            name={node.name}
            onClick={() => onNodeClick?.(node)}
          />
        );
      })}
      {visibleEdges.map((edge, i) => {
        const startPos = terrainPositions.get(edge.source) || positionsRef.current.get(edge.source);
        const endPos = terrainPositions.get(edge.target) || positionsRef.current.get(edge.target);
        if (!startPos || !endPos) return null;
        return (
          <PathEdge
            key={`${edge.source}-${edge.target}-${i}`}
            start={startPos as [number, number, number]}
            end={endPos as [number, number, number]}
            label={edge.type}
          />
        );
      })}
      <ParticleField activeNodes={activeNodes} performanceMode={performanceMode} />
      <CameraController flyTarget={flyTarget} nodeCount={visibleNodes.length} />
    </>
  );
}

export default function SceneGraph({
  nodes,
  edges,
  heightmap,
  explorationMap,
  sentimentColorMap,
  slopeMap,
  rivers,
  currentExchangeIndex = 0,
  performanceMode = true,
  onNodeClick,
}: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  heightmap: HeightmapResult | null;
  explorationMap: Float32Array | null;
  sentimentColorMap: Uint8Array | null;
  slopeMap: Uint8Array | null;
  rivers: RiverPath[] | null;
  currentExchangeIndex?: number;
  performanceMode?: boolean;
  onNodeClick?: (node: GraphNode) => void;
}) {
  return (
    <Canvas
      shadows="percentage"
      camera={{ position: [0, 12, 20], fov: 55 }}
      style={{ background: "#08060a" }}
      dpr={performanceMode ? [1, 1.5] : [1.5, 2]}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      onCreated={({ gl }) => {
        gl.setClearColor("#08060a", 1);
        gl.outputColorSpace = THREE.SRGBColorSpace;
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.1;
        gl.shadowMap.type = THREE.PCFShadowMap;
        const canvas = gl.domElement;
        canvas.addEventListener("webglcontextlost", (e) => {
          e.preventDefault();
          console.warn("[Canvas] WebGL context lost — will attempt restore");
        });
        canvas.addEventListener("webglcontextrestored", () => {
          console.log("[Canvas] WebGL context restored");
        });
      }}
    >
      <ambientLight intensity={0.4} color="#e2d2b1" />
      <hemisphereLight intensity={0.5} color="#ffd4a3" groundColor="#2a2333" />
      <directionalLight position={[8, 14, 6]} intensity={1.5} color="#ffebce" castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0005} />
      <directionalLight position={[-6, 7, -9]} intensity={0.6} color="#9a8db7" />
      <Suspense fallback={null}>
        <GraphScene
          nodes={nodes}
          edges={edges}
          heightmap={heightmap}
          explorationMap={explorationMap}
          sentimentColorMap={sentimentColorMap}
          slopeMap={slopeMap}
          rivers={rivers}
          currentExchangeIndex={currentExchangeIndex}
          performanceMode={performanceMode}
          onNodeClick={onNodeClick}
        />
      </Suspense>
    </Canvas>
  );
}
