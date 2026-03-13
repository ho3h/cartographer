import type { GraphNode, GraphEdge } from "@/types";

export interface GapAnalysis {
  leafNodes: string[];
  isolatedNodes: string[];
  denseRegions: { type: string; nodeCount: number; edgeCount: number }[];
  sparseTypes: string[];
  energyFrontier: string[];
  underdescribed: string[];
  suggestedQuestionTargets: string[];
}

/**
 * Analyze the graph structure to identify gaps, energy zones,
 * and areas needing richer detail. Prioritizes user interest
 * over structural completeness.
 */
export function analyzeGraphGaps(
  nodes: GraphNode[],
  edges: GraphEdge[]
): GapAnalysis {
  if (nodes.length === 0) {
    return {
      leafNodes: [],
      isolatedNodes: [],
      denseRegions: [],
      sparseTypes: [],
      energyFrontier: [],
      underdescribed: [],
      suggestedQuestionTargets: [],
    };
  }

  // Build degree map (count edges per node)
  const degree = new Map<string, number>();
  for (const node of nodes) {
    degree.set(node.id, 0);
  }
  for (const edge of edges) {
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
    degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
  }

  // Isolated nodes: 0 edges
  const isolatedNodes = nodes
    .filter((n) => (degree.get(n.id) ?? 0) === 0)
    .map((n) => n.name);

  // Leaf nodes: exactly 1 edge (shallow, likely needs deeper exploration)
  const leafNodes = nodes
    .filter((n) => (degree.get(n.id) ?? 0) === 1)
    .map((n) => n.name);

  // Group by type for density analysis
  const typeGroups = new Map<string, { nodes: string[]; edgeCount: number }>();
  for (const node of nodes) {
    if (!typeGroups.has(node.type)) {
      typeGroups.set(node.type, { nodes: [], edgeCount: 0 });
    }
    typeGroups.get(node.type)!.nodes.push(node.id);
  }

  // Count edges within each type group
  for (const edge of edges) {
    const sourceNode = nodes.find((n) => n.id === edge.source);
    const targetNode = nodes.find((n) => n.id === edge.target);
    if (sourceNode && targetNode) {
      const sourceGroup = typeGroups.get(sourceNode.type);
      if (sourceGroup) sourceGroup.edgeCount++;
      if (sourceNode.type !== targetNode.type) {
        const targetGroup = typeGroups.get(targetNode.type);
        if (targetGroup) targetGroup.edgeCount++;
      }
    }
  }

  // Dense regions: types with high edge-to-node ratio
  const denseRegions: GapAnalysis["denseRegions"] = [];
  const sparseTypes: string[] = [];
  const avgDegree =
    nodes.length > 0
      ? Array.from(degree.values()).reduce((a, b) => a + b, 0) / nodes.length
      : 0;

  for (const [type, group] of typeGroups) {
    const ratio =
      group.nodes.length > 0 ? group.edgeCount / group.nodes.length : 0;
    if (ratio > avgDegree && group.nodes.length >= 2) {
      denseRegions.push({
        type,
        nodeCount: group.nodes.length,
        edgeCount: group.edgeCount,
      });
    }
    if (group.nodes.length === 1 || ratio < avgDegree * 0.5) {
      sparseTypes.push(type);
    }
  }

  // Energy frontier: recently discussed nodes with high sentiment or low connectivity
  // These represent active user interest — explore AROUND them, not away from them
  const energyFrontier: string[] = [];
  const sortedByRecency = [...nodes]
    .filter((n) => n.lastExchangeIndex != null)
    .sort((a, b) => (b.lastExchangeIndex ?? 0) - (a.lastExchangeIndex ?? 0));

  for (const node of sortedByRecency.slice(0, 5)) {
    const deg = degree.get(node.id) ?? 0;
    const intensity = node.sentimentIntensity ?? 0;
    // High energy = recently discussed AND (low connectivity OR high sentiment)
    if (deg <= 2 || intensity >= 0.5) {
      energyFrontier.push(node.name);
    }
  }

  // Underdescribed: entities that exist with connections but have no description
  // These are the biggest gaps for the "planning cloud" use case
  const underdescribed = nodes
    .filter((n) => !n.description && (degree.get(n.id) ?? 0) >= 1)
    .map((n) => n.name)
    .slice(0, 3);

  // Suggest question targets: prioritize energy > underdescribed > structural
  const suggestedQuestionTargets: string[] = [];

  // 1. Energy frontier — what the user is actively interested in
  for (const name of energyFrontier.slice(0, 2)) {
    suggestedQuestionTargets.push(
      `The user seems engaged with "${name}" — explore what's around it or what makes it important`
    );
  }

  // 2. Underdescribed — entities that need richer detail for planning value
  for (const name of underdescribed.slice(0, 2)) {
    if (suggestedQuestionTargets.length >= 3) break;
    suggestedQuestionTargets.push(
      `"${name}" exists on the map but lacks detail — what is it exactly, and why does it matter?`
    );
  }

  // 3. Structural gaps — only if nothing better
  if (suggestedQuestionTargets.length < 3) {
    for (const name of isolatedNodes.slice(0, 1)) {
      suggestedQuestionTargets.push(
        `"${name}" was mentioned but isn't connected to anything yet`
      );
    }
  }

  return {
    leafNodes,
    isolatedNodes,
    denseRegions,
    sparseTypes,
    energyFrontier,
    underdescribed,
    suggestedQuestionTargets,
  };
}

/**
 * Format gap analysis as structured text for injection into the system prompt.
 */
export function formatGapAnalysis(analysis: GapAnalysis): string {
  if (
    analysis.leafNodes.length === 0 &&
    analysis.isolatedNodes.length === 0 &&
    analysis.denseRegions.length === 0 &&
    analysis.energyFrontier.length === 0 &&
    analysis.underdescribed.length === 0
  ) {
    return "";
  }

  const sections: string[] = [];

  if (analysis.energyFrontier.length > 0) {
    sections.push(
      `Active exploration zone (recent user energy): ${analysis.energyFrontier.join(", ")}`
    );
  }

  if (analysis.underdescribed.length > 0) {
    sections.push(
      `Need richer detail (no description yet): ${analysis.underdescribed.join(", ")}`
    );
  }

  if (analysis.isolatedNodes.length > 0) {
    sections.push(
      `Isolated concepts (no connections yet): ${analysis.isolatedNodes.join(", ")}`
    );
  }

  if (analysis.leafNodes.length > 0) {
    sections.push(
      `Shallow nodes (only 1 connection): ${analysis.leafNodes.join(", ")}`
    );
  }

  if (analysis.denseRegions.length > 0) {
    const dense = analysis.denseRegions
      .map((r) => `${r.type} (${r.nodeCount} nodes, ${r.edgeCount} edges)`)
      .join("; ");
    sections.push(`Well-explored regions: ${dense}`);
  }

  if (analysis.suggestedQuestionTargets.length > 0) {
    sections.push(
      `Suggested exploration targets:\n${analysis.suggestedQuestionTargets.map((t) => `- ${t}`).join("\n")}`
    );
  }

  return `\n## Gap Analysis\n${sections.join("\n")}`;
}
