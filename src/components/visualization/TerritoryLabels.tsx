import { useMemo } from "react";
import { Text } from "@react-three/drei";
import type { GraphNode } from "@/types";
import { sampleHeightmap, type HeightmapResult } from "@/lib/terrain/heightmap";

const HEIGHT_SCALE = 4;
const LABEL_OFFSET_Y = 3.0;

const TYPE_COLORS_CARTO = [
  "#6B8E6B", "#8B6D5C", "#5B7B8C", "#A0855B", "#7B6B8C",
  "#8C7B6B", "#5C8C7B", "#8C6B6B", "#6B8C5C", "#7B7B6B",
];

function darkenHex(hex: string, factor: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const dr = Math.round(r * factor);
  const dg = Math.round(g * factor);
  const db = Math.round(b * factor);
  return `#${dr.toString(16).padStart(2, "0")}${dg.toString(16).padStart(2, "0")}${db.toString(16).padStart(2, "0")}`;
}

interface TerritoryLabelsProps {
  nodes: GraphNode[];
  heightmap: HeightmapResult;
  positions: Map<string, [number, number, number]>;
}

interface TerritoryRegion {
  type: string;
  centroid: [number, number, number];
  nodeCount: number;
  colorIndex: number;
}

export default function TerritoryLabels({
  nodes,
  heightmap,
  positions,
}: TerritoryLabelsProps) {
  const regions = useMemo(() => {
    // Group nodes by type
    const groups = new Map<string, GraphNode[]>();
    for (const node of nodes) {
      const group = groups.get(node.type) ?? [];
      group.push(node);
      groups.set(node.type, group);
    }

    // Stable type ordering (alphabetical)
    const allTypes = [...groups.keys()].sort();

    const result: TerritoryRegion[] = [];

    for (const type of allTypes) {
      const group = groups.get(type)!;
      if (group.length < 2) continue; // Only label regions with 2+ nodes

      // Compute centroid from force-layout positions
      let cx = 0, cz = 0, count = 0;
      for (const node of group) {
        const pos = positions.get(node.id);
        if (!pos) continue;
        cx += pos[0];
        cz += pos[2];
        count++;
      }
      if (count === 0) continue;

      cx /= count;
      cz /= count;

      // Sample heightmap for Y position
      const terrainY = sampleHeightmap(heightmap, cx, cz) * HEIGHT_SCALE;
      const colorIndex = allTypes.indexOf(type) % TYPE_COLORS_CARTO.length;

      result.push({
        type,
        centroid: [cx, terrainY + LABEL_OFFSET_Y, cz],
        nodeCount: group.length,
        colorIndex,
      });
    }

    return result;
  }, [nodes, heightmap, positions]);

  return (
    <>
      {regions.map((region) => {
        const fontSize = 0.45 + Math.sqrt(region.nodeCount) * 0.12;
        const color = darkenHex(TYPE_COLORS_CARTO[region.colorIndex], 0.7);

        return (
          <Text
            key={region.type}
            position={region.centroid}
            fontSize={fontSize}
            color={color}
            anchorX="center"
            anchorY="middle"
            letterSpacing={0.15}
            outlineWidth={0.02}
            outlineColor="#f4ece1"
          >
            {region.type.toUpperCase()}
          </Text>
        );
      })}
    </>
  );
}
