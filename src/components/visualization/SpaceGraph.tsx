"use client";

import { Suspense } from "react";
import { Canvas } from "@react-three/fiber";
import type { GraphNode, GraphEdge } from "@/types";
import NeuralScene from "./neural/NeuralScene";

export default function SpaceGraph({
  nodes,
  edges,
  currentExchangeIndex = 0,
  performanceMode = true,
  orbitPhysicsEnabled = false,
  orbitPhysicsConfig,
  orbitResetKey,
  onNodeClick,
}: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  currentExchangeIndex?: number;
  performanceMode?: boolean;
  orbitPhysicsEnabled?: boolean;
  orbitPhysicsConfig?: {
    centralGravity: number;
    pairwiseGravity: number;
    damping: number;
    orbitalAssist: number;
  };
  orbitResetKey?: number;
  onNodeClick?: (node: GraphNode) => void;
}) {
  return (
    <Canvas
      camera={{ position: [0, 8, 15], fov: 55 }}
      style={{ background: "#000000" }}
      dpr={performanceMode ? [0.75, 1] : [1, 1.5]}
      gl={{ antialias: !performanceMode, powerPreference: "high-performance" }}
      onCreated={({ gl }) => {
        gl.setClearColor("#000000", 1);
        const canvas = gl.domElement;
        canvas.addEventListener("webglcontextlost", (e) => {
          e.preventDefault();
          console.warn("[Canvas] WebGL context lost - will attempt restore");
        });
        canvas.addEventListener("webglcontextrestored", () => {
          console.log("[Canvas] WebGL context restored");
        });
      }}
    >
      <ambientLight intensity={0.5} color="#ffffff" />
      <directionalLight position={[5, 10, 5]} intensity={0.5} color="#ffffff" />
      <Suspense fallback={null}>
        <NeuralScene
          nodes={nodes}
          edges={edges}
          currentExchangeIndex={currentExchangeIndex}
          performanceMode={performanceMode}
          orbitPhysicsEnabled={orbitPhysicsEnabled}
          orbitPhysicsConfig={orbitPhysicsConfig}
          orbitResetKey={orbitResetKey}
          onNodeClick={onNodeClick}
        />
      </Suspense>
    </Canvas>
  );
}
