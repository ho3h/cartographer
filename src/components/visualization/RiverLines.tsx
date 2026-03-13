import { useMemo } from "react";
import { Line } from "@react-three/drei";
import * as THREE from "three";
import type { RiverPath } from "@/lib/terrain/rivers";

const RIVER_COLOR = "#5FAEE3";

interface RiverLinesProps {
  rivers: RiverPath[];
}

export default function RiverLines({ rivers }: RiverLinesProps) {
  // Compute max width across all rivers for opacity scaling
  const maxWidth = useMemo(() => {
    let max = 1;
    for (const river of rivers) {
      for (const w of river.widths) {
        if (w > max) max = w;
      }
    }
    return max;
  }, [rivers]);

  return (
    <>
      {rivers.map((river, i) => {
        if (river.points.length < 2) return null;

        // Use the max width of this river for lineWidth
        const riverMaxWidth = Math.max(...river.widths);
        const opacity = 0.18 + 0.2 * (riverMaxWidth / maxWidth);
        const curve = new THREE.CatmullRomCurve3(
          river.points.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
          false,
          "centripetal",
          0.25
        );
        const curvedPoints = curve.getPoints(
          Math.max(24, river.points.length * 8)
        ).map((p) => [p.x, p.y, p.z] as [number, number, number]);

        return (
          <Line
            key={i}
            points={curvedPoints}
            color={RIVER_COLOR}
            lineWidth={Math.min(4.5, Math.max(2.0, riverMaxWidth * 0.9))}
            opacity={opacity}
            transparent
          />
        );
      })}
    </>
  );
}
