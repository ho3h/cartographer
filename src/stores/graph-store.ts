import { create } from "zustand";
import type { GraphNode, GraphEdge } from "@/types";
import type { GraphDelta } from "@/lib/interview/types";
import { computeHeightmap, type HeightmapResult } from "@/lib/terrain/heightmap";
import { computeExplorationMap } from "@/lib/terrain/exploration-map";
import { computeSentimentColorMap } from "@/lib/terrain/sentiment-map";
import { computeRivers, type RiverPath } from "@/lib/terrain/rivers";
import { computeSlopeMap } from "@/lib/terrain/slope-map";

// Hash graph structure to skip redundant terrain recomputation
function graphHash(nodes: GraphNode[], edges: GraphEdge[]): string {
  const nodeKeys = nodes.map((n) => `${n.id}:${n.type}:${n.sentiment ?? ""}:${n.sentimentIntensity ?? ""}`).join("|");
  const edgeKeys = edges.map((e) => `${e.source}:${e.type}:${e.target}`).join("|");
  return `${nodeKeys}##${edgeKeys}`;
}

let lastTerrainHash = "";

function recomputeTerrain(
  nodes: GraphNode[],
  edges: GraphEdge[],
  positionOverrides?: Map<string, [number, number, number]>,
  currentExchangeIndex: number = 0
) {
  // Apply position overrides from force layout if provided
  const positionedNodes = positionOverrides
    ? nodes.map((n) => {
        const pos = positionOverrides.get(n.id);
        return pos ? { ...n, x: pos[0], z: pos[2] } : n;
      })
    : nodes;

  const heightmap = computeHeightmap(positionedNodes, edges);
  const explorationMap = computeExplorationMap(
    positionedNodes,
    edges,
    heightmap.bounds,
    heightmap.gridSize,
    currentExchangeIndex
  );
  const sentimentColorMap = computeSentimentColorMap(
    positionedNodes,
    heightmap.bounds,
    heightmap.gridSize
  );
  const slopeMap = computeSlopeMap(heightmap.heights, heightmap.gridSize);
  const rivers = computeRivers(heightmap);

  return { heightmap, explorationMap, sentimentColorMap, slopeMap, rivers };
}

function recomputeTerrainIfChanged(nodes: GraphNode[], edges: GraphEdge[], currentExchangeIndex: number = 0) {
  const hash = graphHash(nodes, edges);
  if (hash === lastTerrainHash) return null;
  lastTerrainHash = hash;
  return recomputeTerrain(nodes, edges, undefined, currentExchangeIndex);
}

interface GraphState {
  nodes: GraphNode[];
  edges: GraphEdge[];
  isLoading: boolean;
  isThinking: boolean;
  heightmap: HeightmapResult | null;
  explorationMap: Float32Array | null;
  sentimentColorMap: Uint8Array | null;
  slopeMap: Uint8Array | null;
  rivers: RiverPath[] | null;
  currentExchangeIndex: number;
  fetchGraph: (sessionId: string) => Promise<void>;
  mergeGraphDelta: (delta: GraphDelta) => void;
  setThinking: (v: boolean) => void;
  recomputeTerrainFromPositions: (positions: Map<string, [number, number, number]>) => void;
  updateNodeName: (nodeId: string, newName: string) => void;
  updateEdgeType: (source: string, target: string, oldType: string, newType: string) => void;
  reset: () => void;
}

export const useGraphStore = create<GraphState>((set, get) => ({
  nodes: [],
  edges: [],
  isLoading: false,
  isThinking: false,
  heightmap: null,
  explorationMap: null,
  sentimentColorMap: null,
  slopeMap: null,
  rivers: null,
  currentExchangeIndex: 0,

  fetchGraph: async (sessionId: string) => {
    set({ isLoading: true });
    try {
      const res = await fetch(`/api/graph/${sessionId}`);
      if (!res.ok) {
        console.error("Failed to fetch graph:", res.statusText);
        set({ isLoading: false });
        return;
      }
      const data = await res.json();
      const nodes: GraphNode[] = data.nodes;
      const edges: GraphEdge[] = data.edges;

      // Derive currentExchangeIndex from node data
      let fetchedExIdx = 0;
      for (const n of nodes) {
        if (n.lastExchangeIndex != null && n.lastExchangeIndex > fetchedExIdx) {
          fetchedExIdx = n.lastExchangeIndex;
        }
      }
      const terrain = recomputeTerrainIfChanged(nodes, edges, fetchedExIdx) ?? recomputeTerrain(nodes, edges, undefined, fetchedExIdx);
      set({ nodes, edges, currentExchangeIndex: fetchedExIdx, ...terrain, isLoading: false });
    } catch (err) {
      console.error("Failed to fetch graph:", err);
      set({ isLoading: false });
    }
  },

  mergeGraphDelta: (delta: GraphDelta) => {
    const state = get();
    const existingNodeIds = new Set(state.nodes.map((n) => n.id));
    const existingEdgeKeys = new Set(
      state.edges.map((e) => `${e.source}-${e.type}-${e.target}`)
    );

    // Merge new nodes (add or update)
    const updatedNodes = [...state.nodes];
    for (const newNode of delta.newNodes) {
      const node: GraphNode = {
        id: newNode.id,
        name: newNode.name,
        type: newNode.type,
        description: newNode.description,
        sentiment: newNode.sentiment as GraphNode["sentiment"],
        sentimentSignal: newNode.sentimentSignal,
        sentimentIntensity: newNode.sentimentIntensity,
        lastExchangeIndex: newNode.lastExchangeIndex,
      };

      if (existingNodeIds.has(newNode.id)) {
        const idx = updatedNodes.findIndex((n) => n.id === newNode.id);
        if (idx >= 0) updatedNodes[idx] = { ...updatedNodes[idx], ...node };
      } else {
        updatedNodes.push(node);
      }
    }

    // Apply updated nodes (sentiment changes, exchange index updates)
    for (const update of delta.updatedNodes) {
      const idx = updatedNodes.findIndex((n) => n.id === update.id);
      if (idx >= 0) {
        updatedNodes[idx] = {
          ...updatedNodes[idx],
          description: update.description ?? updatedNodes[idx].description,
          sentiment: (update.sentiment as GraphNode["sentiment"]) ?? updatedNodes[idx].sentiment,
          sentimentSignal: update.sentimentSignal ?? updatedNodes[idx].sentimentSignal,
          sentimentIntensity: update.sentimentIntensity ?? updatedNodes[idx].sentimentIntensity,
          lastExchangeIndex: update.lastExchangeIndex ?? updatedNodes[idx].lastExchangeIndex,
        };
      }
    }

    // Merge new edges (deduplicate)
    const updatedEdges = [...state.edges];
    for (const newEdge of delta.newEdges) {
      const key = `${newEdge.source}-${newEdge.type}-${newEdge.target}`;
      if (!existingEdgeKeys.has(key)) {
        updatedEdges.push({
          source: newEdge.source,
          target: newEdge.target,
          type: newEdge.type,
          description: newEdge.description,
          sentiment: newEdge.sentiment,
          sentimentSignal: newEdge.sentimentSignal,
        });
      }
    }

    // Track current exchange index from incoming nodes and updates
    let maxExIdx = get().currentExchangeIndex;
    for (const n of delta.newNodes) {
      const node = updatedNodes.find((un) => un.id === n.id);
      if (node?.lastExchangeIndex != null && node.lastExchangeIndex > maxExIdx) {
        maxExIdx = node.lastExchangeIndex;
      }
    }
    for (const u of delta.updatedNodes) {
      if (u.lastExchangeIndex != null && u.lastExchangeIndex > maxExIdx) {
        maxExIdx = u.lastExchangeIndex;
      }
    }

    // Don't recompute terrain here — the force layout in SceneGraph will
    // call recomputeTerrainFromPositions after settling, avoiding a
    // double-compute and main-thread block that causes flash/freeze.
    set({ nodes: updatedNodes, edges: updatedEdges, currentExchangeIndex: maxExIdx });
  },

  setThinking: (v: boolean) => set({ isThinking: v }),

  updateNodeName: (nodeId: string, newName: string) => {
    const { nodes } = get();
    const updated = nodes.map((n) =>
      n.id === nodeId ? { ...n, name: newName, id: newName } : n
    );
    // Also update edges that reference the old node id
    const { edges } = get();
    const updatedEdges = edges.map((e) => ({
      ...e,
      source: e.source === nodeId ? newName : e.source,
      target: e.target === nodeId ? newName : e.target,
    }));
    set({ nodes: updated, edges: updatedEdges });
  },

  updateEdgeType: (source: string, target: string, oldType: string, newType: string) => {
    const { edges } = get();
    const formatted = newType.toUpperCase().replace(/\s+/g, "_");
    const updated = edges.map((e) =>
      e.source === source && e.target === target && e.type === oldType
        ? { ...e, type: formatted }
        : e
    );
    set({ edges: updated });
  },

  recomputeTerrainFromPositions: (positions: Map<string, [number, number, number]>) => {
    const { nodes, edges } = get();
    if (nodes.length === 0) return;
    // Build a position-aware hash to avoid redundant computation
    const posKeys = nodes.map((n) => {
      const p = positions.get(n.id);
      return p ? `${n.id}:${p[0].toFixed(2)}:${p[2].toFixed(2)}` : n.id;
    }).join("|");
    const hash = `pos:${posKeys}`;
    if (hash === lastTerrainHash) return;
    lastTerrainHash = hash;
    const terrain = recomputeTerrain(nodes, edges, positions, get().currentExchangeIndex);
    set(terrain);
  },

  reset: () =>
    set({
      nodes: [],
      edges: [],
      isLoading: false,
      isThinking: false,
      heightmap: null,
      explorationMap: null,
      sentimentColorMap: null,
      slopeMap: null,
      rivers: null,
      currentExchangeIndex: 0,
    }),
}));
