import { Delaunay } from "d3-delaunay";
import { createNoise2D } from "simplex-noise";
import type { GraphNode, GraphEdge, TerrainBounds } from "@/types";

/**
 * Compute Voronoi territory map from graph nodes grouped by type.
 * Each grid cell gets:
 *   R = region index (integer 0-255)
 *   G = border distance (0 = on border, 255 = far from border)
 *   B = region density (node count in region, for fill intensity)
 *   A = 255
 */
export function computeTerritoryMap(
  nodes: GraphNode[],
  edges: GraphEdge[],
  bounds: TerrainBounds,
  gridSize: number = 256
): Uint8Array {
  const data = new Uint8Array(gridSize * gridSize * 4);

  if (nodes.length < 2) {
    // Need at least 2 nodes for meaningful Voronoi
    return data;
  }

  // Filter to nodes with valid positions
  const positioned = nodes.filter(
    (n) => n.x != null && n.z != null && isFinite(n.x!) && isFinite(n.z!)
  );
  if (positioned.length < 2) return data;

  // Assign stable region indices by sorting types alphabetically
  const types = [...new Set(positioned.map((n) => n.type))].sort();
  const typeIndex = new Map<string, number>();
  types.forEach((t, i) => typeIndex.set(t, i));

  // Count nodes per type for density
  const typeCounts = new Map<string, number>();
  for (const n of positioned) {
    typeCounts.set(n.type, (typeCounts.get(n.type) ?? 0) + 1);
  }
  const maxCount = Math.max(1, ...typeCounts.values());

  // Build Delaunay triangulation
  const xs = positioned.map((n) => n.x!);
  const zs = positioned.map((n) => n.z!);
  const delaunay = Delaunay.from(
    positioned,
    (n) => n.x!,
    (n) => n.z!
  );
  const voronoi = delaunay.voronoi([
    bounds.minX,
    bounds.minZ,
    bounds.maxX,
    bounds.maxZ,
  ]);

  // Create simplex noise for border distortion
  const noise2D = createNoise2D();

  // Precompute neighbor lists for border distance calculation
  const neighbors: number[][] = new Array(positioned.length);
  for (let i = 0; i < positioned.length; i++) {
    neighbors[i] = [...voronoi.neighbors(i)];
  }

  // Rasterize territory map
  const { minX, minZ, width, depth } = bounds;

  for (let gz = 0; gz < gridSize; gz++) {
    for (let gx = 0; gx < gridSize; gx++) {
      const worldX = minX + (gx / (gridSize - 1)) * width;
      const worldZ = minZ + (gz / (gridSize - 1)) * depth;

      // Find owning Voronoi cell
      const cellIdx = delaunay.find(worldX, worldZ);
      const node = positioned[cellIdx];
      const regionIdx = typeIndex.get(node.type) ?? 0;
      const density = (typeCounts.get(node.type) ?? 1) / maxCount;

      // Compute distance to nearest Voronoi edge
      // For each neighbor, the edge is the perpendicular bisector of the
      // segment between this node and the neighbor
      let minBorderDist = Infinity;

      const cx = xs[cellIdx];
      const cz = zs[cellIdx];

      for (const neighborIdx of neighbors[cellIdx]) {
        const nx = xs[neighborIdx];
        const nz = zs[neighborIdx];

        // Midpoint of the segment between cell center and neighbor
        const mx = (cx + nx) / 2;
        const mz = (cz + nz) / 2;

        // Edge normal (direction from cell to neighbor)
        const edx = nx - cx;
        const edz = nz - cz;
        const edLen = Math.sqrt(edx * edx + edz * edz);
        if (edLen === 0) continue;

        // Signed distance from point to the bisector plane
        // (positive = on our side, negative = on neighbor's side)
        const dist = ((worldX - mx) * edx + (worldZ - mz) * edz) / edLen;

        // We want unsigned distance to the border (the bisector)
        // But we only care about the absolute distance
        const absDist = Math.abs(dist);
        if (absDist < minBorderDist) {
          minBorderDist = absDist;
        }
      }

      // Apply simplex noise distortion to border distance
      // This makes borders organic rather than perfectly straight
      const noiseVal =
        noise2D(worldX * 3.0, worldZ * 3.0) * 0.3 +
        noise2D(worldX * 6.0, worldZ * 6.0) * 0.15;
      minBorderDist += noiseVal;
      if (minBorderDist < 0) minBorderDist = 0;

      // Encode into RGBA
      const idx = (gz * gridSize + gx) * 4;
      data[idx] = regionIdx;                                         // R: region index
      data[idx + 1] = Math.min(255, Math.round(minBorderDist * 40)); // G: border distance
      data[idx + 2] = Math.round(density * 255);                    // B: region density
      data[idx + 3] = 255;                                          // A: opaque
    }
  }

  return data;
}
