import type { GraphEdge, GraphNode } from "@/types";

const NODE_WIDTH = 210;
const NODE_HEIGHT = 88;
const HORIZONTAL_GAP = 220;
const VERTICAL_GAP = 140;

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function deterministicPosition(nodeId: string) {
  const hash = hashString(nodeId);
  return {
    xOffset: ((hash & 0xff) % 41) - 20,
    yOffset: (((hash >> 8) & 0xff) % 41) - 20,
  };
}

function prettifyText(text: string, maxLength = 28) {
  const spaced = text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim();
  if (spaced.length <= maxLength) return spaced;
  return `${spaced.slice(0, maxLength - 1)}...`;
}

function nodeLabel(node: GraphNode) {
  const nameLine = prettifyText(node.name, 30);
  const typeLine = node.type ? `\n${prettifyText(node.type, 20)}` : "";
  return `${nameLine}${typeLine}`;
}

function anchorPoint(
  source: { x: number; y: number; width: number; height: number },
  target: { x: number; y: number; width: number; height: number }
) {
  const sourceCenterX = source.x + source.width / 2;
  const sourceCenterY = source.y + source.height / 2;
  const targetCenterX = target.x + target.width / 2;
  const targetCenterY = target.y + target.height / 2;
  const dx = targetCenterX - sourceCenterX;
  const dy = targetCenterY - sourceCenterY;

  if (Math.abs(dx) >= Math.abs(dy)) {
    const startX = dx >= 0 ? source.x + source.width : source.x;
    const endX = dx >= 0 ? target.x : target.x + target.width;
    return {
      startX,
      startY: sourceCenterY,
      endX,
      endY: targetCenterY,
    };
  }

  const startY = dy >= 0 ? source.y + source.height : source.y;
  const endY = dy >= 0 ? target.y : target.y + target.height;
  return {
    startX: sourceCenterX,
    startY,
    endX: targetCenterX,
    endY,
  };
}

export function mapGraphToExcalidrawElements(
  nodes: GraphNode[],
  edges: GraphEdge[]
) {
  const sortedNodes = [...nodes].sort((a, b) => a.id.localeCompare(b.id));
  const sortedEdges = [...edges].sort((a, b) =>
    `${a.source}-${a.type}-${a.target}`.localeCompare(
      `${b.source}-${b.type}-${b.target}`
    )
  );

  const nodeCount = sortedNodes.length;
  const columns = Math.max(1, Math.ceil(Math.sqrt(nodeCount)));
  const cellWidth = NODE_WIDTH + HORIZONTAL_GAP;
  const cellHeight = NODE_HEIGHT + VERTICAL_GAP;

  const nodeElements = sortedNodes.map((node, index) => {
    const row = Math.floor(index / columns);
    const column = index % columns;
    const centerColumn = (columns - 1) / 2;
    const centerRow = (Math.ceil(nodeCount / columns) - 1) / 2;
    const { xOffset, yOffset } = deterministicPosition(node.id);

    const x = Math.round((column - centerColumn) * cellWidth + xOffset);
    const y = Math.round((row - centerRow) * cellHeight + yOffset);

    return {
      id: `node-${node.id}`,
      type: "rectangle",
      x,
      y,
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
      strokeColor: "#475569",
      backgroundColor: "#0f172a",
      fillStyle: "solid",
      roundness: { type: 3 },
      label: {
        text: nodeLabel(node),
        fontSize: 16,
        textAlign: "center",
        verticalAlign: "middle",
      },
    };
  });

  const nodeFrameById = new Map<
    string,
    { x: number; y: number; width: number; height: number }
  >();
  for (const node of nodeElements) {
    nodeFrameById.set(node.id, {
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
    });
  }

  const knownNodeIds = new Set(nodeElements.map((node) => node.id));
  const edgeElements = sortedEdges
    .filter(
      (edge) =>
        knownNodeIds.has(`node-${edge.source}`) &&
        knownNodeIds.has(`node-${edge.target}`)
    )
    .map((edge) => {
      const sourceId = `node-${edge.source}`;
      const targetId = `node-${edge.target}`;
      const sourceFrame = nodeFrameById.get(sourceId);
      const targetFrame = nodeFrameById.get(targetId);
      if (!sourceFrame || !targetFrame) return null;
      const { startX, startY, endX, endY } = anchorPoint(sourceFrame, targetFrame);

      return {
        id: `edge-${edge.source}-${edge.type}-${edge.target}`,
        type: "arrow",
        x: startX,
        y: startY,
        points: [
          [0, 0],
          [endX - startX, endY - startY],
        ],
        strokeColor: "#94a3b8",
        endArrowhead: "arrow",
        strokeWidth: 2,
        label: {
          text: prettifyText(edge.type, 24),
          fontSize: 12,
          textAlign: "center",
          verticalAlign: "middle",
        },
      };
    })
    .filter(Boolean);

  return [...nodeElements, ...edgeElements];
}
