"use client";

import { useRef, useMemo } from "react";
import type { GraphNode, GraphEdge } from "@/types";

export interface FormationEvent {
  type: "neuron_birth" | "axon_growth" | "burst_fire";
  id: string; // node id or edge key
  timestamp: number;
}

export interface FormationState {
  /** Nodes created within the last N seconds (still animating in) */
  formingNeurons: Set<string>;
  /** Edges created within the last N seconds (tube still growing) */
  formingAxons: Set<string>;
  /** Edges that just completed growth (fire burst) */
  burstEdges: Set<string>;
  /** All formation events for timing */
  events: FormationEvent[];
}

const NEURON_FORM_DURATION = 2.0; // seconds for full neuron formation
const AXON_GROW_DURATION = 1.5;
const BURST_LINGER = 0.5; // extra time after axon completes to trigger burst

function edgeKey(e: GraphEdge): string {
  return `${e.source}-${e.type}-${e.target}`;
}

export function useFormationQueue(
  nodes: GraphNode[],
  edges: GraphEdge[]
): FormationState {
  const prevNodeIdsRef = useRef<Set<string>>(new Set());
  const prevEdgeKeysRef = useRef<Set<string>>(new Set());
  const eventsRef = useRef<FormationEvent[]>([]);

  const state = useMemo(() => {
    const now = performance.now() / 1000;

    // Detect new nodes
    const currentNodeIds = new Set(nodes.map((n) => n.id));
    for (const id of currentNodeIds) {
      if (!prevNodeIdsRef.current.has(id)) {
        eventsRef.current.push({
          type: "neuron_birth",
          id,
          timestamp: now,
        });
      }
    }
    prevNodeIdsRef.current = currentNodeIds;

    // Detect new edges
    const currentEdgeKeys = new Set(edges.map(edgeKey));
    for (const key of currentEdgeKeys) {
      if (!prevEdgeKeysRef.current.has(key)) {
        eventsRef.current.push({
          type: "axon_growth",
          id: key,
          timestamp: now,
        });
      }
    }
    prevEdgeKeysRef.current = currentEdgeKeys;

    // Prune old events (older than max duration + buffer)
    const maxAge = Math.max(NEURON_FORM_DURATION, AXON_GROW_DURATION + BURST_LINGER) + 1;
    eventsRef.current = eventsRef.current.filter(
      (e) => now - e.timestamp < maxAge
    );

    // Build current formation sets
    const formingNeurons = new Set<string>();
    const formingAxons = new Set<string>();
    const burstEdges = new Set<string>();

    for (const event of eventsRef.current) {
      const age = now - event.timestamp;
      if (event.type === "neuron_birth" && age < NEURON_FORM_DURATION) {
        formingNeurons.add(event.id);
      } else if (event.type === "axon_growth") {
        if (age < AXON_GROW_DURATION) {
          formingAxons.add(event.id);
        } else if (age < AXON_GROW_DURATION + BURST_LINGER) {
          burstEdges.add(event.id);
        }
      }
    }

    return {
      formingNeurons,
      formingAxons,
      burstEdges,
      events: eventsRef.current,
    };
  }, [nodes, edges]);

  return state;
}
