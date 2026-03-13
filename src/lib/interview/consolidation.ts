import { createProvider } from "@/lib/llm/provider-factory";
import { readGraph, readGraphSummary } from "@/lib/neo4j/queries";
import { buildConsolidationPrompt } from "./prompts";
import type { GraphDelta } from "./types";
import type { LLMConfig, LLMMessage } from "@/lib/llm/types";
import {
  mergeEntities,
  updateEntityDescription,
  createRelationship,
  deleteRelationship,
  reifyRelationship,
  updateRelationshipType,
} from "@/lib/neo4j/queries";

interface ConsolidationResult {
  mergedEntities: { from: string; into: string; reason: string }[];
  mergedRelationships: {
    from: string;
    to: string;
    duplicateTypes: string[];
    keepType: string;
    reason: string;
  }[];
  enrichedEntities: { name: string; updatedDescription: string }[];
  inferredRelationships: {
    from: string;
    to: string;
    type: string;
    description?: string;
    confidence?: number;
  }[];
  typeHierarchy: { child: string; parent: string }[];
  reifiedRelationships?: {
    from: string;
    to: string;
    originalType: string;
    intermediateEntity: { name: string; type: string; description: string };
    fromToIntermediate: string;
    intermediateToTarget: string;
  }[];
  normalizedRelationships?: {
    from: string;
    to: string;
    oldType: string;
    newType: string;
    updatedDescription?: string;
  }[];
}

/**
 * Run a consolidation pass on the graph for a session.
 * Reads the full graph, asks the LLM to suggest merges/enrichments/inferred relationships,
 * and applies the changes to Neo4j.
 */
export async function runConsolidation(
  sessionId: string,
  llmConfig: LLMConfig
): Promise<GraphDelta> {
  const delta: GraphDelta = {
    newNodes: [],
    newEdges: [],
    updatedNodes: [],
  };

  const { nodes, edges } = await readGraph(sessionId);
  if (nodes.length === 0) return delta;

  const { summary } = await readGraphSummary(sessionId);

  // Build consolidation prompt
  const entities = nodes.map((n) => ({
    name: n.name,
    type: n.type,
    description: n.description,
  }));
  const relationships = edges.map((e) => ({
    from: e.source,
    to: e.target,
    type: e.type,
  }));

  const prompt = buildConsolidationPrompt(summary, entities, relationships);

  const messages: LLMMessage[] = [
    { role: "system", content: prompt },
    {
      role: "user",
      content: "Review the graph and suggest improvements. Output only the JSON object.",
    },
  ];

  const provider = createProvider(llmConfig);
  const response = await provider.complete(messages);

  // Parse consolidation result
  const jsonMatch = response.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    console.warn("Consolidation produced no JSON output");
    return delta;
  }

  let result: ConsolidationResult;
  try {
    result = JSON.parse(jsonMatch[0]);
  } catch {
    console.warn("Failed to parse consolidation JSON");
    return delta;
  }

  // Apply merges
  if (result.mergedEntities) {
    for (const merge of result.mergedEntities) {
      try {
        await mergeEntities(sessionId, merge.from, merge.into);
        delta.updatedNodes.push({ id: merge.into });
      } catch (err) {
        console.error(`Failed to merge ${merge.from} → ${merge.into}:`, err);
      }
    }
  }

  // Apply relationship merges (remove duplicate relationships between same entity pairs)
  if (result.mergedRelationships) {
    for (const merge of result.mergedRelationships) {
      const toRemove = merge.duplicateTypes.filter((t) => t !== merge.keepType);
      for (const relType of toRemove) {
        try {
          await deleteRelationship(sessionId, merge.from, merge.to, relType);
        } catch (err) {
          console.error(`Failed to delete duplicate rel ${merge.from}-[${relType}]->${merge.to}:`, err);
        }
      }
    }
  }

  // Apply relationship type normalization
  if (result.normalizedRelationships) {
    for (const norm of result.normalizedRelationships) {
      try {
        await updateRelationshipType(
          sessionId,
          norm.from,
          norm.to,
          norm.oldType,
          norm.newType,
          norm.updatedDescription
        );
      } catch (err) {
        console.error(`Failed to normalize rel ${norm.from}-[${norm.oldType}]->${norm.to}:`, err);
      }
    }
  }

  // Apply description enrichments
  if (result.enrichedEntities) {
    for (const enrichment of result.enrichedEntities) {
      try {
        await updateEntityDescription(
          sessionId,
          enrichment.name,
          enrichment.updatedDescription
        );
        delta.updatedNodes.push({
          id: enrichment.name,
          description: enrichment.updatedDescription,
        });
      } catch (err) {
        console.error(`Failed to enrich ${enrichment.name}:`, err);
      }
    }
  }

  // Apply inferred relationships
  if (result.inferredRelationships) {
    for (const rel of result.inferredRelationships) {
      try {
        await createRelationship(sessionId, {
          from: rel.from,
          to: rel.to,
          type: rel.type,
          description: rel.description,
        });
        delta.newEdges.push({
          source: rel.from,
          target: rel.to,
          type: rel.type,
          description: rel.description,
          confidence: rel.confidence,
        });
      } catch (err) {
        console.error(`Failed to create inferred rel ${rel.from}->${rel.to}:`, err);
      }
    }
  }

  // Type hierarchy is implicit via parentType field on entities — no action needed.

  // Apply relationship reification (promote heavy edges to intermediate nodes)
  if (result.reifiedRelationships) {
    for (const reif of result.reifiedRelationships) {
      try {
        await reifyRelationship(
          sessionId,
          reif.from,
          reif.to,
          reif.originalType,
          reif.intermediateEntity,
          reif.fromToIntermediate,
          reif.intermediateToTarget
        );
        delta.newNodes.push({
          id: reif.intermediateEntity.name,
          name: reif.intermediateEntity.name,
          type: reif.intermediateEntity.type,
          description: reif.intermediateEntity.description,
        });
        delta.newEdges.push(
          {
            source: reif.from,
            target: reif.intermediateEntity.name,
            type: reif.fromToIntermediate,
          },
          {
            source: reif.intermediateEntity.name,
            target: reif.to,
            type: reif.intermediateToTarget,
          }
        );
      } catch (err) {
        console.error(`Failed to reify ${reif.from}-[${reif.originalType}]->${reif.to}:`, err);
      }
    }
  }

  return delta;
}
