import {
  createEntity,
  createRelationship,
  applyOntologyChange,
  createSentimentEvent,
  upsertTypeNode,
  upsertTypeRelPattern,
} from "../neo4j/queries";
import { createSessionLogger } from "../debug/logger";
import type { ExtractionResult, GraphDelta, ExtractedRelationship } from "./types";

// Minimum confidence to write to the graph (reduces noisy low-confidence extractions)
const MIN_ENTITY_CONFIDENCE = 0.48;
const MIN_RELATIONSHIP_CONFIDENCE = 0.48;
const MIN_INFERRED_CONFIDENCE = 0.42;

function filterExtraction(extraction: ExtractionResult): ExtractionResult {
  const entities = extraction.entities.filter(
    (e) => e.confidence == null || e.confidence >= MIN_ENTITY_CONFIDENCE
  );
  const relationships = extraction.relationships.filter(
    (r) => r.confidence == null || r.confidence >= MIN_RELATIONSHIP_CONFIDENCE
  );
  const inferredRelationships = extraction.inferredRelationships?.filter(
    (r) => r.confidence == null || r.confidence >= MIN_INFERRED_CONFIDENCE
  );
  return {
    ...extraction,
    entities,
    relationships,
    inferredRelationships: inferredRelationships?.length ? inferredRelationships : undefined,
  };
}

const RELATIONSHIP_ALIASES: Record<string, string> = {
  BUILD_ON: "BUILT_ON",
  BUILDS_ON: "BUILT_ON",
  BASED_ON: "BUILT_ON",
};

function normalizeRelationshipType(type: string): string {
  const normalized = type.trim().toUpperCase();
  return RELATIONSHIP_ALIASES[normalized] || normalized;
}

async function writeRelationship(
  sessionId: string,
  rel: ExtractedRelationship,
  delta: GraphDelta,
  log: ReturnType<typeof createSessionLogger>
) {
  const normalizedType = normalizeRelationshipType(rel.type);
  try {
    await createRelationship(sessionId, { ...rel, type: normalizedType });
    log.info(`Relationship written: ${rel.from} -[${normalizedType}]-> ${rel.to}`, {
      confidence: rel.confidence,
    });
  } catch (err) {
    log.error(`Failed to write relationship: ${rel.from} -[${normalizedType}]-> ${rel.to}`, {
      error: err instanceof Error ? err.message : String(err),
    });
    return; // Don't add to delta if write failed
  }

  delta.newEdges.push({
    source: rel.from,
    target: rel.to,
    type: normalizedType,
    description: rel.description,
    sentiment: rel.sentiment,
    sentimentSignal: rel.sentimentSignal,
    confidence: rel.confidence,
  });
}

/**
 * Write extraction results to Neo4j: ontology changes first, then entities,
 * then relationships, then sentiment events, then inferred relationships.
 * Returns a GraphDelta describing what was written.
 */
export async function writeExtractionToNeo4j(
  sessionId: string,
  extraction: ExtractionResult,
  exchangeIndex: number
): Promise<GraphDelta> {
  const log = createSessionLogger(sessionId, "neo4j-write");
  const filtered = filterExtraction(extraction);
  const delta: GraphDelta = {
    newNodes: [],
    newEdges: [],
    updatedNodes: [],
  };

  // 1. Apply ontology changes first (before creating entities with potentially merged types)
  if (filtered.ontologyChanges) {
    for (const change of filtered.ontologyChanges) {
      try {
        await applyOntologyChange(sessionId, change);
        log.info(`Ontology change applied: ${change.action} ${change.type}`, {
          mergeInto: change.mergeInto,
          reason: change.reason,
        });
      } catch (err) {
        log.error(`Ontology change failed: ${change.action} ${change.type}`, {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  // 2. Create/update entities
  for (const entity of filtered.entities) {
    try {
      await createEntity(sessionId, {
        name: entity.name,
        type: entity.type,
        description: entity.description,
        userQuote: entity.userQuote,
        status: entity.status,
        priority: entity.priority,
        sentiment: entity.sentiment,
        sentimentSignal: entity.sentimentSignal,
        typeHypotheses: entity.typeHypotheses
          ? JSON.stringify(entity.typeHypotheses)
          : undefined,
      });
      log.info(`Entity written: ${entity.name} (${entity.type})`, {
        confidence: entity.confidence,
        hasSentiment: entity.sentiment && entity.sentiment !== "neutral",
      });
    } catch (err) {
      log.error(`Failed to write entity: ${entity.name}`, {
        error: err instanceof Error ? err.message : String(err),
      });
      continue; // Skip delta + sentiment if entity write failed
    }

    delta.newNodes.push({
      id: entity.name,
      name: entity.name,
      type: entity.type,
      description: entity.description,
      sentiment: entity.sentiment,
      sentimentSignal: entity.sentimentSignal,
      sentimentIntensity: entity.sentimentIntensity,
      lastExchangeIndex: exchangeIndex,
      confidence: entity.confidence,
      aliases: entity.aliases,
    });

    // 3. Create sentiment event if entity has non-neutral sentiment
    if (entity.sentiment && entity.sentiment !== "neutral") {
      try {
        await createSentimentEvent(sessionId, entity.name, {
          value: entity.sentiment,
          intensity: entity.sentimentIntensity,
          signal: entity.sentimentSignal || "",
          exchangeIndex,
        });
      } catch (err) {
        log.error(`Failed to write sentiment for ${entity.name}`, {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  // 4. Create explicit relationships
  for (const rel of filtered.relationships) {
    await writeRelationship(sessionId, rel, delta, log);
  }

  // 5. Create inferred relationships (lower confidence, suggested by LLM)
  if (filtered.inferredRelationships) {
    for (const rel of filtered.inferredRelationships) {
      await writeRelationship(sessionId, rel, delta, log);
    }
  }

  // 6. Update meta-graph: type nodes and relationship patterns
  const entityTypeMap = new Map<string, string>();
  for (const entity of filtered.entities) {
    entityTypeMap.set(entity.name, entity.type);
  }

  for (const entity of filtered.entities) {
    try {
      await upsertTypeNode(sessionId, entity.type, exchangeIndex);
    } catch (err) {
      log.error(`Failed to upsert type node: ${entity.type}`, {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const allRels = [
    ...filtered.relationships,
    ...(filtered.inferredRelationships ?? []),
  ];
  for (const rel of allRels) {
    const fromType = entityTypeMap.get(rel.from);
    const toType = entityTypeMap.get(rel.to);
    if (fromType && toType) {
      try {
        await upsertTypeRelPattern(sessionId, fromType, toType, normalizeRelationshipType(rel.type));
      } catch (err) {
        log.error(`Failed to upsert type rel pattern: ${fromType}->${toType}`, {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  log.info("Write extraction complete", {
    totalEntities: delta.newNodes.length,
    totalEdges: delta.newEdges.length,
    exchangeIndex,
  });

  return delta;
}
