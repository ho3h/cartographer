import type { GraphNode, GraphEdge, TerrainBounds } from "@/types";

const PADDING = 6;
const GAUSSIAN_SIGMA = 1.4;

export interface HeightmapResult {
  heights: Float32Array;
  bounds: TerrainBounds;
  gridSize: number;
}

function distToSegmentSq(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const l2 = (ax - bx) * (ax - bx) + (az - bz) * (az - bz);
  if (l2 === 0) return (px - ax) * (px - ax) + (pz - az) * (pz - az);
  let t = ((px - ax) * (bx - ax) + (pz - az) * (bz - az)) / l2;
  t = Math.max(0, Math.min(1, t));
  const projx = ax + t * (bx - ax);
  const projz = az + t * (bz - az);
  return (px - projx) * (px - projx) + (pz - projz) * (pz - projz);
}

/**
 * Compute terrain heightmap from graph node positions and connectivity.
 * Dense, well-connected clusters produce peaks; isolated nodes produce plains.
 */
export function computeHeightmap(
  nodes: GraphNode[],
  edges: GraphEdge[],
  gridSize: number = 128
): HeightmapResult {
  const heights = new Float32Array(gridSize * gridSize);

  if (nodes.length === 0) {
    return {
      heights,
      bounds: { minX: -10, maxX: 10, minZ: -10, maxZ: 10, width: 20, depth: 20 },
      gridSize,
    };
  }

  // Use x/z positions from force layout (y is "up" in Three.js)
  const xs = nodes.map((n) => n.x ?? 0);
  const zs = nodes.map((n) => n.z ?? 0);

  const minX = Math.min(...xs) - PADDING;
  const maxX = Math.max(...xs) + PADDING;
  const minZ = Math.min(...zs) - PADDING;
  const maxZ = Math.max(...zs) + PADDING;
  const width = maxX - minX || 1;
  const depth = maxZ - minZ || 1;

  const bounds: TerrainBounds = { minX, maxX, minZ, maxZ, width, depth };

  // Build degree map
  const degree = new Map<string, number>();
  for (const node of nodes) {
    degree.set(node.id, 0);
  }
  for (const edge of edges) {
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
    degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
  }

  const maxDegree = Math.max(1, ...Array.from(degree.values()));
  const invSigmaSq = 1 / (2 * GAUSSIAN_SIGMA * GAUSSIAN_SIGMA);
  const edgeInvSigmaSq = 1 / (2 * 0.8 * 0.8); // Thinner ridges
  // Spatial cutoff: contributions beyond 6σ are negligible (<0.0001)
  const cutoffDistSq = 6 * GAUSSIAN_SIGMA * 6 * GAUSSIAN_SIGMA;

  // Precompute per-node data to avoid repeated lookups in inner loop
  const nodeCount = nodes.length;
  const nodeXs = new Float64Array(nodeCount);
  const nodeZs = new Float64Array(nodeCount);
  const nodeDegreeWeights = new Float64Array(nodeCount);
  for (let i = 0; i < nodeCount; i++) {
    nodeXs[i] = nodes[i].x ?? 0;
    nodeZs[i] = nodes[i].z ?? 0;
    const nodeDegree = degree.get(nodes[i].id) ?? 0;
    nodeDegreeWeights[i] = 0.1 + 0.9 * Math.pow(nodeDegree / maxDegree, 0.6);
  }

  // Precompute edges for mountain ridges
  const validEdges = edges.filter(e => 
    nodes.find(n => n.id === e.source) && nodes.find(n => n.id === e.target)
  );
  const edgeCount = validEdges.length;
  const edgeA_x = new Float64Array(edgeCount);
  const edgeA_z = new Float64Array(edgeCount);
  const edgeB_x = new Float64Array(edgeCount);
  const edgeB_z = new Float64Array(edgeCount);
  for (let i = 0; i < edgeCount; i++) {
    const e = validEdges[i];
    const source = nodes.find(n => n.id === e.source)!;
    const target = nodes.find(n => n.id === e.target)!;
    edgeA_x[i] = source.x ?? 0;
    edgeA_z[i] = source.z ?? 0;
    edgeB_x[i] = target.x ?? 0;
    edgeB_z[i] = target.z ?? 0;
  }

  const invGridM1 = 1 / (gridSize - 1);

  // For each grid cell, sum Gaussian contributions from all nodes
  for (let gz = 0; gz < gridSize; gz++) {
    const worldZ = minZ + (gz * invGridM1) * depth;
    for (let gx = 0; gx < gridSize; gx++) {
      const worldX = minX + (gx * invGridM1) * width;

      // Base rolling hills
      let value = Math.max(0, 0.08 * (Math.sin(worldX * 0.4) * Math.sin(worldZ * 0.4)) + 0.04 * (Math.sin(worldX * 0.9 + 2) * Math.sin(worldZ * 0.9 + 1)));

      for (let i = 0; i < nodeCount; i++) {
        const dx = worldX - nodeXs[i];
        const dz = worldZ - nodeZs[i];
        const distSq = dx * dx + dz * dz;

        if (distSq > cutoffDistSq) continue;

        value += nodeDegreeWeights[i] * Math.exp(-distSq * invSigmaSq);
      }

      let edgeValue = 0;
      for (let i = 0; i < edgeCount; i++) {
        const distSq = distToSegmentSq(worldX, worldZ, edgeA_x[i], edgeA_z[i], edgeB_x[i], edgeB_z[i]);
        if (distSq > cutoffDistSq) continue;
        edgeValue = Math.max(edgeValue, 0.45 * Math.exp(-distSq * edgeInvSigmaSq));
      }
      value += edgeValue;

      heights[gz * gridSize + gx] = value;
    }
  }

  normalizeHeightmap(heights, gridSize);
  boxBlur(heights, gridSize, 1);

  return { heights, bounds, gridSize };
}

/** Normalize all values to 0-1 range */
function normalizeHeightmap(heights: Float32Array, _gridSize: number) {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < heights.length; i++) {
    if (heights[i] < min) min = heights[i];
    if (heights[i] > max) max = heights[i];
  }
  const range = max - min || 1;
  for (let i = 0; i < heights.length; i++) {
    heights[i] = (heights[i] - min) / range;
  }
}

/** Simple box blur smoothing pass */
function boxBlur(heights: Float32Array, gridSize: number, passes: number) {
  const temp = new Float32Array(heights.length);

  for (let pass = 0; pass < passes; pass++) {
    for (let z = 0; z < gridSize; z++) {
      for (let x = 0; x < gridSize; x++) {
        let sum = 0;
        let count = 0;
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            const nz = z + dz;
            if (nx >= 0 && nx < gridSize && nz >= 0 && nz < gridSize) {
              sum += heights[nz * gridSize + nx];
              count++;
            }
          }
        }
        temp[z * gridSize + x] = sum / count;
      }
    }
    heights.set(temp);
  }
}

/**
 * Sample the heightmap at a world position, returning the height value (0-1).
 * Used to position nodes above the terrain surface.
 */
export function sampleHeightmap(
  result: HeightmapResult,
  worldX: number,
  worldZ: number
): number {
  const { heights, bounds, gridSize } = result;
  const rawGx = ((worldX - bounds.minX) / bounds.width) * (gridSize - 1);
  const rawGz = ((worldZ - bounds.minZ) / bounds.depth) * (gridSize - 1);
  const gx = Math.max(0, Math.min(gridSize - 1, rawGx));
  const gz = Math.max(0, Math.min(gridSize - 1, rawGz));

  // Bilinear interpolation
  const x0 = Math.floor(gx);
  const z0 = Math.floor(gz);
  const x1 = Math.min(x0 + 1, gridSize - 1);
  const z1 = Math.min(z0 + 1, gridSize - 1);
  const fx = gx - x0;
  const fz = gz - z0;

  const v00 = heights[z0 * gridSize + x0] ?? 0;
  const v10 = heights[z0 * gridSize + x1] ?? 0;
  const v01 = heights[z1 * gridSize + x0] ?? 0;
  const v11 = heights[z1 * gridSize + x1] ?? 0;

  return (
    v00 * (1 - fx) * (1 - fz) +
    v10 * fx * (1 - fz) +
    v01 * (1 - fx) * fz +
    v11 * fx * fz
  );
}
