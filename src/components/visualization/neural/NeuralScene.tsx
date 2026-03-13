"use client";

import { useMemo, useState } from "react";
import type { GraphNode, GraphEdge } from "@/types";
import { useForceLayout } from "@/hooks/useForceLayout";
import { useFormationQueue } from "@/hooks/useFormationQueue";
import { useParticleBudget } from "@/hooks/useParticleBudget";
import NeuronField from "./NeuronField";
import AxonConnection from "./AxonConnection";
import AmbientParticles, { generateStarPositions } from "./AmbientParticles";
import ConstellationFlash from "./ConstellationFlash";
import NeuralPostEffects from "./NeuralPostEffects";
import CameraController from "../CameraController";
import * as THREE from "three";

function edgeKey(e: GraphEdge): string {
  return `${e.source}-${e.type}-${e.target}`;
}

function edgeInstanceKey(e: GraphEdge, index: number): string {
  return `${e.source}-${e.type}-${e.target}-${index}`;
}

interface NeuralSceneProps {
  nodes: GraphNode[];
  edges: GraphEdge[];
  currentExchangeIndex: number;
  performanceMode: boolean;
  orbitPhysicsEnabled?: boolean;
  orbitPhysicsConfig?: {
    centralGravity: number;
    pairwiseGravity: number;
    damping: number;
    orbitalAssist: number;
  };
  orbitResetKey?: number;
  onNodeClick?: (node: GraphNode) => void;
}

export default function NeuralScene({
  nodes,
  edges,
  currentExchangeIndex,
  performanceMode,
  orbitPhysicsEnabled = false,
  orbitPhysicsConfig,
  orbitResetKey,
  onNodeClick,
}: NeuralSceneProps) {
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const { positions, positionsRef } = useForceLayout(nodes, edges, {
    orbitEnabled: orbitPhysicsEnabled,
    orbitPhysics: orbitPhysicsConfig,
    orbitResetKey,
  });
      const { formingNeurons, formingAxons } = useFormationQueue(nodes, edges);
  const budget = useParticleBudget(nodes.length, edges.length, performanceMode);
  
  // Track multiple edges by directed pair (source -> target)
  const edgeGroups = useMemo(() => {
    const totals = new Map<string, number>();
    for (const e of edges) {
      const directedPair = `${e.source}->${e.target}`;
      totals.set(directedPair, (totals.get(directedPair) || 0) + 1);
    }

    const currentByPair = new Map<string, number>();
    return edges.map((e) => {
      const directedPair = `${e.source}->${e.target}`;
      const groupIndex = currentByPair.get(directedPair) || 0;
      currentByPair.set(directedPair, groupIndex + 1);
      return {
        groupIndex,
        groupTotal: totals.get(directedPair) || 1,
      };
    });
  }, [edges]);

  const allTypes = useMemo(
    () => [...new Set(nodes.map((n) => n.type))],
    [nodes]
  );

  // Count connections per node for importance sizing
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

  const getEdgeAnchors = useMemo(() => {
    return (edge: GraphEdge) => {
      const sourcePos = positions.get(edge.source);
      const targetPos = positions.get(edge.target);
      if (!sourcePos || !targetPos) return null;

      const rawStart = sourcePos as [number, number, number];
      const rawEnd = targetPos as [number, number, number];
      const s = new THREE.Vector3(...rawStart);
      const e = new THREE.Vector3(...rawEnd);
      const direction = e.clone().sub(s);
      const length = direction.length();

      // Get node sizes to trim the edge exactly to the visual boundary
      // MUST MATCH SHADER: baseSize * (1.0 + pow(importance, 1.5) * 6.0)
      const baseSize = 0.15;
      
      const sourceConnCount = connectionCounts.get(edge.source) || 0;
      const sourceImportance = maxConnections > 0 ? sourceConnCount / maxConnections : 0;
      const sourceScale = baseSize * (1.0 + Math.pow(sourceImportance, 1.5) * 6.0);
      const startTrim = sourceScale + 0.02; // Small padding to prevent z-fighting
      
      const targetConnCount = connectionCounts.get(edge.target) || 0;
      const targetImportance = maxConnections > 0 ? targetConnCount / maxConnections : 0;
      const targetScale = baseSize * (1.0 + Math.pow(targetImportance, 1.5) * 6.0);
      const endTrim = targetScale + 0.02; // Small padding to prevent z-fighting

      const totalTrim = startTrim + endTrim;

      if (length <= totalTrim + 0.02) {
        return { start: rawStart, end: rawEnd };
      }

      direction.normalize();
      const anchoredStart = s.clone().add(direction.clone().multiplyScalar(startTrim));
      const anchoredEnd = e.clone().add(direction.clone().multiplyScalar(-endTrim));

      return {
        start: [anchoredStart.x, anchoredStart.y, anchoredStart.z] as [number, number, number],
        end: [anchoredEnd.x, anchoredEnd.y, anchoredEnd.z] as [number, number, number],
      };
    };
  }, [positions, connectionCounts, maxConnections]);

  // Connected nodes only
  const connectedNodeIds = useMemo(() => {
    const ids = new Set<string>();
    for (const e of edges) {
      ids.add(e.source);
      ids.add(e.target);
    }
    return ids;
  }, [edges]);

  // Fly target: center of most recently added nodes
  const flyTarget = useMemo(() => {
    const recent = nodes.filter(
      (n) =>
        n.lastExchangeIndex === currentExchangeIndex &&
        connectedNodeIds.has(n.id)
    );
    if (recent.length === 0) return null;

    let x = 0,
      y = 0,
      z = 0;
    for (const n of recent) {
      const pos = positions.get(n.id) || [0, 0, 0];
      x += pos[0];
      y += pos[1];
      z += pos[2];
    }
    return [x / recent.length, y / recent.length, z / recent.length] as [
      number,
      number,
      number,
    ];
  }, [nodes, currentExchangeIndex, positions, connectedNodeIds]);

  // Shared star positions for AmbientParticles + ConstellationFlash
  const starBounds = 20;
  const starPositions = useMemo(
    () => generateStarPositions(budget.ambient, starBounds),
    [budget.ambient]
  );

  // Visible nodes count for camera
  const visibleNodeCount = useMemo(() => {
    return nodes.filter((n) => connectedNodeIds.has(n.id)).length;
  }, [nodes, connectedNodeIds]);

  return (
    <>
      <NeuronField
        nodes={nodes}
        positions={positions}
        positionsRef={positionsRef}
        allTypes={allTypes}
        edges={edges}
        formingNeurons={formingNeurons}
        showWeights={orbitPhysicsEnabled}
        onNodeClick={onNodeClick}
        hoveredNodeId={hoveredNodeId}
        onNodeHover={setHoveredNodeId}
      />

      {edges.map((edge, edgeIndex) => {
        const anchors = getEdgeAnchors(edge);
        if (!anchors) return null;
        const instanceKey = edgeInstanceKey(edge, edgeIndex);
        const group = edgeGroups[edgeIndex] || { groupIndex: 0, groupTotal: 1 };
        return (
              <AxonConnection
            key={instanceKey}
            start={anchors.start}
            end={anchors.end}
            label={edge.type}
            isForming={formingAxons.has(edgeKey(edge))}
            edgeKey={instanceKey}
            hoveredNodeId={hoveredNodeId}
            sourceId={edge.source}
            targetId={edge.target}
            groupIndex={group.groupIndex}
            groupTotal={group.groupTotal}
            sourceDegree={connectionCounts.get(edge.source) || 0}
            targetDegree={connectionCounts.get(edge.target) || 0}
          />
        );
      })}

      <AmbientParticles count={budget.ambient} starPositions={starPositions} />
      <ConstellationFlash
        starPositions={starPositions}
        starCount={budget.ambient}
        bounds={starBounds}
      />

      <NeuralPostEffects performanceMode={performanceMode} />
      <CameraController flyTarget={flyTarget} nodeCount={visibleNodeCount} />
    </>
  );
}
