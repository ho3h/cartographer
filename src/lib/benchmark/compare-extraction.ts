import type { GraphNode, GraphEdge } from "@/types";

export interface BenchmarkReport {
  progressive: GraphMetrics;
  batch: GraphMetrics;
  entitiesOnlyInProgressive: string[];
  entitiesOnlyInBatch: string[];
  matchedEntities: {
    name: string;
    progressiveType: string;
    batchType: string;
    typeMatch: boolean;
  }[];
  relationshipsOnlyInProgressive: string[];
  relationshipsOnlyInBatch: string[];
  matchedRelationships: string[];
  scores: {
    entityRecall: number; // % of batch entities found by progressive
    entityPrecision: number; // % of progressive entities also in batch
    relationshipRecall: number;
    relationshipPrecision: number;
    typeConsistency: number; // % of matched entities with same type
    overallScore: number; // weighted average
  };
}

interface GraphMetrics {
  nodeCount: number;
  edgeCount: number;
  avgDegree: number;
  isolatedNodes: number;
  typeDistribution: Record<string, number>;
}

function computeMetrics(nodes: GraphNode[], edges: GraphEdge[]): GraphMetrics {
  const degreeMap = new Map<string, number>();
  for (const n of nodes) degreeMap.set(n.id, 0);
  for (const e of edges) {
    degreeMap.set(e.source, (degreeMap.get(e.source) || 0) + 1);
    degreeMap.set(e.target, (degreeMap.get(e.target) || 0) + 1);
  }

  const degrees = Array.from(degreeMap.values());
  const avgDegree = degrees.length > 0 ? degrees.reduce((a, b) => a + b, 0) / degrees.length : 0;
  const isolatedNodes = degrees.filter((d) => d === 0).length;

  const typeDistribution: Record<string, number> = {};
  for (const n of nodes) {
    typeDistribution[n.type] = (typeDistribution[n.type] || 0) + 1;
  }

  return {
    nodeCount: nodes.length,
    edgeCount: edges.length,
    avgDegree,
    isolatedNodes,
    typeDistribution,
  };
}

function edgeKey(e: { source: string; target: string; type: string }): string {
  return `${e.source}-[${e.type}]->${e.target}`;
}

function normalizeEntityName(name: string): string {
  return name.toLowerCase().trim().replace(/\s+/g, " ");
}

/**
 * Compare two graphs (progressive vs. batch extraction) and produce a report.
 */
export function compareGraphs(
  progressiveNodes: GraphNode[],
  progressiveEdges: GraphEdge[],
  batchNodes: GraphNode[],
  batchEdges: GraphEdge[]
): BenchmarkReport {
  const progressive = computeMetrics(progressiveNodes, progressiveEdges);
  const batch = computeMetrics(batchNodes, batchEdges);

  // Entity comparison (case-insensitive)
  const progEntityMap = new Map(
    progressiveNodes.map((n) => [normalizeEntityName(n.name), n])
  );
  const batchEntityMap = new Map(
    batchNodes.map((n) => [normalizeEntityName(n.name), n])
  );

  const allEntityNames = new Set([...progEntityMap.keys(), ...batchEntityMap.keys()]);
  const entitiesOnlyInProgressive: string[] = [];
  const entitiesOnlyInBatch: string[] = [];
  const matchedEntities: BenchmarkReport["matchedEntities"] = [];

  for (const name of allEntityNames) {
    const inProg = progEntityMap.get(name);
    const inBatch = batchEntityMap.get(name);

    if (inProg && !inBatch) {
      entitiesOnlyInProgressive.push(inProg.name);
    } else if (!inProg && inBatch) {
      entitiesOnlyInBatch.push(inBatch.name);
    } else if (inProg && inBatch) {
      matchedEntities.push({
        name: inProg.name,
        progressiveType: inProg.type,
        batchType: inBatch.type,
        typeMatch: inProg.type.toLowerCase() === inBatch.type.toLowerCase(),
      });
    }
  }

  // Relationship comparison
  const progEdgeKeys = new Set(progressiveEdges.map(edgeKey));
  const batchEdgeKeys = new Set(batchEdges.map(edgeKey));

  const relationshipsOnlyInProgressive = [...progEdgeKeys].filter((k) => !batchEdgeKeys.has(k));
  const relationshipsOnlyInBatch = [...batchEdgeKeys].filter((k) => !progEdgeKeys.has(k));
  const matchedRelationships = [...progEdgeKeys].filter((k) => batchEdgeKeys.has(k));

  // Scores
  const entityRecall = batchEntityMap.size > 0 ? matchedEntities.length / batchEntityMap.size : 1;
  const entityPrecision = progEntityMap.size > 0 ? matchedEntities.length / progEntityMap.size : 1;
  const relationshipRecall = batchEdgeKeys.size > 0 ? matchedRelationships.length / batchEdgeKeys.size : 1;
  const relationshipPrecision = progEdgeKeys.size > 0 ? matchedRelationships.length / progEdgeKeys.size : 1;
  const typeConsistency = matchedEntities.length > 0
    ? matchedEntities.filter((m) => m.typeMatch).length / matchedEntities.length
    : 1;

  const overallScore =
    entityRecall * 0.25 +
    entityPrecision * 0.15 +
    relationshipRecall * 0.25 +
    relationshipPrecision * 0.15 +
    typeConsistency * 0.2;

  return {
    progressive,
    batch,
    entitiesOnlyInProgressive,
    entitiesOnlyInBatch,
    matchedEntities,
    relationshipsOnlyInProgressive,
    relationshipsOnlyInBatch,
    matchedRelationships,
    scores: {
      entityRecall,
      entityPrecision,
      relationshipRecall,
      relationshipPrecision,
      typeConsistency,
      overallScore,
    },
  };
}
