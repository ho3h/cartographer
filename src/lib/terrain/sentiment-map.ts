import type { GraphNode, TerrainBounds, SentimentValue } from "@/types";

const SENTIMENT_COLORS: Record<SentimentValue, [number, number, number]> = {
  frustrated: [239, 68, 68],    // #ef4444 warm red
  anxious: [249, 115, 22],      // #f97316 warm orange
  excited: [59, 130, 246],      // #3b82f6 cool blue
  proud: [139, 92, 246],        // #8b5cf6 cool purple
  curious: [6, 182, 212],       // #06b6d4 teal
  conflicted: [245, 158, 11],   // #f59e0b amber
  resigned: [107, 114, 128],    // #6b7280 gray
  neutral: [139, 115, 85],      // #8B7355 earth brown
};

const EARTH_BASE: [number, number, number] = [139, 115, 85]; // neutral earth

/**
 * Compute a sentiment color map as RGBA Uint8Array for a DataTexture.
 * Each grid cell interpolates nearest nodes' sentiment colors weighted
 * by inverse distance. Sentiment intensity modulates saturation.
 */
export function computeSentimentColorMap(
  nodes: GraphNode[],
  bounds: TerrainBounds,
  gridSize: number = 64
): Uint8Array {
  const data = new Uint8Array(gridSize * gridSize * 4);

  if (nodes.length === 0) {
    // Fill with earth base
    for (let i = 0; i < gridSize * gridSize; i++) {
      data[i * 4] = EARTH_BASE[0];
      data[i * 4 + 1] = EARTH_BASE[1];
      data[i * 4 + 2] = EARTH_BASE[2];
      data[i * 4 + 3] = 255;
    }
    return data;
  }

  // Precompute per-node color blends outside grid loop
  const nodeCount = nodes.length;
  const nodeXs = new Float64Array(nodeCount);
  const nodeZs = new Float64Array(nodeCount);
  const nodeRs = new Float64Array(nodeCount);
  const nodeGs = new Float64Array(nodeCount);
  const nodeBs = new Float64Array(nodeCount);

  for (let i = 0; i < nodeCount; i++) {
    const node = nodes[i];
    nodeXs[i] = node.x ?? 0;
    nodeZs[i] = node.z ?? 0;
    const sentiment = node.sentiment ?? "neutral";
    const intensity = node.sentimentIntensity ?? 0.5;
    const sentimentColor = SENTIMENT_COLORS[sentiment] ?? EARTH_BASE;
    nodeRs[i] = sentimentColor[0] * intensity + EARTH_BASE[0] * (1 - intensity);
    nodeGs[i] = sentimentColor[1] * intensity + EARTH_BASE[1] * (1 - intensity);
    nodeBs[i] = sentimentColor[2] * intensity + EARTH_BASE[2] * (1 - intensity);
  }

  const invGridM1 = 1 / (gridSize - 1);

  for (let gz = 0; gz < gridSize; gz++) {
    const worldZ = bounds.minZ + (gz * invGridM1) * bounds.depth;
    for (let gx = 0; gx < gridSize; gx++) {
      const worldX = bounds.minX + (gx * invGridM1) * bounds.width;

      let totalWeight = 0;
      let r = 0, g = 0, b = 0;

      for (let i = 0; i < nodeCount; i++) {
        const dx = worldX - nodeXs[i];
        const dz = worldZ - nodeZs[i];
        const distSq = dx * dx + dz * dz;

        if (distSq > 100) continue;

        const weight = 1 / (1 + distSq);
        r += nodeRs[i] * weight;
        g += nodeGs[i] * weight;
        b += nodeBs[i] * weight;
        totalWeight += weight;
      }

      const idx = (gz * gridSize + gx) * 4;
      if (totalWeight > 0) {
        data[idx] = Math.round(r / totalWeight);
        data[idx + 1] = Math.round(g / totalWeight);
        data[idx + 2] = Math.round(b / totalWeight);
      } else {
        data[idx] = EARTH_BASE[0];
        data[idx + 1] = EARTH_BASE[1];
        data[idx + 2] = EARTH_BASE[2];
      }
      data[idx + 3] = 255;
    }
  }

  return data;
}
