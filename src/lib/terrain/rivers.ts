import type { HeightmapResult } from "./heightmap";

export interface RiverPath {
  points: [number, number, number][]; // world [x, y, z] coordinates
  widths: number[]; // per-point width (proportional to flux)
}

// 8-connected neighbor offsets [dx, dz]
const D8: [number, number][] = [
  [-1, -1], [0, -1], [1, -1],
  [-1,  0],          [1,  0],
  [-1,  1], [0,  1], [1,  1],
];

/**
 * Compute river paths from heightmap using D8 flow accumulation.
 *
 * 1. Build downhill map (each cell points to its lowest neighbor)
 * 2. Accumulate flux from peaks to valleys
 * 3. Extract river paths where flux exceeds threshold
 * 4. Simplify paths and assign widths
 */
export function computeRivers(
  heightmap: HeightmapResult,
  fluxThreshold: number = 0.005,
  seaLevel: number = 0.08
): RiverPath[] {
  const { heights, bounds, gridSize: gs } = heightmap;
  const totalCells = gs * gs;

  // Step 1: Build downhill map
  const downhill = new Int32Array(totalCells).fill(-1);

  for (let z = 0; z < gs; z++) {
    for (let x = 0; x < gs; x++) {
      const idx = z * gs + x;
      const h = heights[idx];
      let lowestH = h;
      let lowestIdx = -1;

      for (const [dx, dz] of D8) {
        const nx = x + dx;
        const nz = z + dz;
        if (nx < 0 || nx >= gs || nz < 0 || nz >= gs) continue;
        const nIdx = nz * gs + nx;
        if (heights[nIdx] < lowestH) {
          lowestH = heights[nIdx];
          lowestIdx = nIdx;
        }
      }

      downhill[idx] = lowestIdx; // -1 if this is a local minimum
    }
  }

  // Step 2: Sort cells by height descending for flux accumulation
  const indices = new Uint32Array(totalCells);
  for (let i = 0; i < totalCells; i++) indices[i] = i;
  indices.sort((a, b) => heights[b] - heights[a]);

  // Step 3: Accumulate flux
  const flux = new Float32Array(totalCells).fill(1.0);
  for (let i = 0; i < totalCells; i++) {
    const idx = indices[i];
    const target = downhill[idx];
    if (target >= 0) {
      flux[target] += flux[idx];
    }
  }

  // Step 4: Find river cells (flux above threshold and above sea level)
  const threshold = fluxThreshold * totalCells;
  const isRiver = new Uint8Array(totalCells);
  for (let i = 0; i < totalCells; i++) {
    if (flux[i] > threshold && heights[i] > seaLevel) {
      isRiver[i] = 1;
    }
  }

  // Step 5: Trace river paths by following downhill from river sources
  // A river source is a river cell whose uphill neighbors are NOT river cells
  const visited = new Uint8Array(totalCells);
  const paths: RiverPath[] = [];

  // Find source cells (river cells with no upstream river neighbors)
  const sources: number[] = [];
  for (let z = 0; z < gs; z++) {
    for (let x = 0; x < gs; x++) {
      const idx = z * gs + x;
      if (!isRiver[idx]) continue;

      let hasUpstreamRiver = false;
      for (const [dx, dz] of D8) {
        const nx = x + dx;
        const nz = z + dz;
        if (nx < 0 || nx >= gs || nz < 0 || nz >= gs) continue;
        const nIdx = nz * gs + nx;
        // A neighbor is "upstream" if its downhill points to us
        if (isRiver[nIdx] && downhill[nIdx] === idx) {
          hasUpstreamRiver = true;
          break;
        }
      }

      if (!hasUpstreamRiver) {
        sources.push(idx);
      }
    }
  }

  // Trace from each source downhill
  const maxFlux = Math.max(1, ...flux);

  for (const sourceIdx of sources) {
    if (visited[sourceIdx]) continue;

    const pathIndices: number[] = [];
    let current = sourceIdx;

    while (current >= 0 && isRiver[current] && !visited[current]) {
      visited[current] = 1;
      pathIndices.push(current);
      current = downhill[current];
    }

    // Include the terminal cell even if not a river cell (to reach the edge/lowland)
    if (current >= 0 && !visited[current] && heights[current] > 0) {
      pathIndices.push(current);
    }

    if (pathIndices.length < 3) continue; // Skip tiny streams

    // Convert to world coordinates and simplify
    const simplified = simplifyPath(pathIndices, gs, 2);
    const points: [number, number, number][] = [];
    const widths: number[] = [];

    for (const cellIdx of simplified) {
      const cx = cellIdx % gs;
      const cz = Math.floor(cellIdx / gs);
      const worldX = bounds.minX + (cx / (gs - 1)) * bounds.width;
      const worldZ = bounds.minZ + (cz / (gs - 1)) * bounds.depth;
      const worldY = heights[cellIdx] * 4 + 0.08; // HEIGHT_SCALE=4, slight lift

      points.push([worldX, worldY, worldZ]);
      widths.push(0.8 + 2.2 * Math.sqrt(flux[cellIdx] / maxFlux));
    }

    paths.push({ points, widths });
  }

  return paths;
}

/**
 * Simplify a path by keeping every Nth point plus start/end.
 * Simple uniform decimation — good enough for smooth terrain rivers.
 */
function simplifyPath(
  indices: number[],
  gridSize: number,
  step: number
): number[] {
  if (indices.length <= 3) return indices;

  const result: number[] = [indices[0]];
  for (let i = step; i < indices.length - 1; i += step) {
    result.push(indices[i]);
  }
  result.push(indices[indices.length - 1]);

  return result;
}
