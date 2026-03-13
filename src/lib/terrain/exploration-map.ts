import type { GraphNode, GraphEdge, TerrainBounds } from "@/types";

const BASE_REVEAL_RADIUS = 2.0;

/**
 * Compute an exploration map where each cell is 0.0 (unexplored/fog)
 * to 1.0 (fully explored/revealed). Each node paints a Gaussian
 * reveal circle, with radius proportional to its degree (connectivity).
 *
 * Three-state staleness:
 * - Active nodes (within 1 exchange of current): full reveal (1.0)
 * - Stale nodes (within 5 exchanges): dimmed reveal (0.6)
 * - Old nodes (older than 5 exchanges): faded reveal (0.35)
 * - Nodes without lastExchangeIndex: treated as old (0.35)
 */
export function computeExplorationMap(
  nodes: GraphNode[],
  edges: GraphEdge[],
  bounds: TerrainBounds,
  gridSize: number = 64,
  currentExchangeIndex: number = 0
): Float32Array {
  const map = new Float32Array(gridSize * gridSize);

  if (nodes.length === 0) return map;

  // Build degree map
  const degree = new Map<string, number>();
  for (const node of nodes) degree.set(node.id, 0);
  for (const edge of edges) {
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
    degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
  }

  const maxDegree = Math.max(1, ...Array.from(degree.values()));

  // Precompute staleness caps per node
  const staleCap = new Map<string, number>();
  for (const node of nodes) {
    const age =
      node.lastExchangeIndex != null
        ? currentExchangeIndex - node.lastExchangeIndex
        : Infinity;

    if (age <= 1) {
      staleCap.set(node.id, 1.0);    // Active — full reveal
    } else if (age <= 5) {
      staleCap.set(node.id, 0.6);    // Stale — dimmed
    } else {
      staleCap.set(node.id, 0.35);   // Old — faded
    }
  }

  // Precompute per-node data to avoid repeated lookups in inner loop
  const nodeCount = nodes.length;
  const nodeXs = new Float64Array(nodeCount);
  const nodeZs = new Float64Array(nodeCount);
  const nodeCutoffDistSqs = new Float64Array(nodeCount);
  const nodeInvSigmaSqs = new Float64Array(nodeCount);
  const nodeCaps = new Float64Array(nodeCount);

  for (let i = 0; i < nodeCount; i++) {
    const node = nodes[i];
    nodeXs[i] = node.x ?? 0;
    nodeZs[i] = node.z ?? 0;
    const degreeNorm = (degree.get(node.id) ?? 0) / maxDegree;
    const radius = BASE_REVEAL_RADIUS * (0.5 + degreeNorm);
    const halfWidth = radius * 0.5;
    nodeCutoffDistSqs[i] = 36 * halfWidth * halfWidth;
    nodeInvSigmaSqs[i] = 1 / (2 * halfWidth * halfWidth);
    nodeCaps[i] = staleCap.get(node.id) ?? 0.35;
  }

  const invGridM1 = 1 / (gridSize - 1);

  for (let gz = 0; gz < gridSize; gz++) {
    const worldZ = bounds.minZ + (gz * invGridM1) * bounds.depth;
    for (let gx = 0; gx < gridSize; gx++) {
      const worldX = bounds.minX + (gx * invGridM1) * bounds.width;

      let maxReveal = 0;
      for (let i = 0; i < nodeCount; i++) {
        const dx = worldX - nodeXs[i];
        const dz = worldZ - nodeZs[i];
        const distSq = dx * dx + dz * dz;

        if (distSq > nodeCutoffDistSqs[i]) continue;

        const reveal = Math.min(nodeCaps[i], Math.exp(-distSq * nodeInvSigmaSqs[i]));
        if (reveal > maxReveal) maxReveal = reveal;
      }

      map[gz * gridSize + gx] = Math.min(1.0, maxReveal);
    }
  }

  return map;
}
