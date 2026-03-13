import { getDriver, getDatabase } from "./driver";
import { toJsNumber } from "./utils";
import type { GraphNode, GraphEdge } from "@/types";

function openSession() {
  const driver = getDriver();
  const db = getDatabase();
  return db ? driver.session({ database: db }) : driver.session();
}

export async function createSession(sessionId: string, title: string) {
  const session = openSession();
  try {
    await session.run(
      `CREATE (s:CRT_Session {id: $sessionId, title: $title, createdAt: datetime(), status: 'active'})
       RETURN s`,
      { sessionId, title }
    );
  } finally {
    await session.close();
  }
}

export async function updateSessionTitle(sessionId: string, title: string) {
  const session = openSession();
  try {
    await session.run(
      `MATCH (s:CRT_Session {id: $sessionId})
       SET s.title = $title`,
      { sessionId, title }
    );
  } finally {
    await session.close();
  }
}

export async function createEntity(
  sessionId: string,
  entity: {
    name: string;
    type: string;
    description?: string;
    userQuote?: string;
    status?: string;
    priority?: string;
    sentiment?: string;
    sentimentSignal?: string;
    typeHypotheses?: string; // JSON-serialized TypeHypothesis[]
  }
) {
  const session = openSession();
  try {
    await session.run(
      `MATCH (s:CRT_Session {id: $sessionId})
       MERGE (e:CRT_Entity {name: $name, sessionId: $sessionId})
       SET e.type = $type,
           e.description = CASE WHEN $description IS NOT NULL THEN $description ELSE e.description END,
           e.userQuote = CASE WHEN $userQuote IS NOT NULL THEN $userQuote ELSE e.userQuote END,
           e.status = CASE WHEN $status IS NOT NULL THEN $status ELSE e.status END,
           e.priority = CASE WHEN $priority IS NOT NULL THEN $priority ELSE e.priority END,
           e.sentiment = $sentiment,
           e.sentimentSignal = $sentimentSignal,
           e.typeHypotheses = CASE WHEN $typeHypotheses IS NOT NULL THEN $typeHypotheses ELSE e.typeHypotheses END,
           e.updatedAt = datetime()
       MERGE (s)-[:HAS_ENTITY]->(e)
       RETURN e`,
      {
        sessionId,
        name: entity.name,
        type: entity.type,
        description: entity.description || null,
        userQuote: entity.userQuote || null,
        status: entity.status || null,
        priority: entity.priority || null,
        sentiment: entity.sentiment || null,
        sentimentSignal: entity.sentimentSignal || null,
        typeHypotheses: entity.typeHypotheses || null,
      }
    );
  } finally {
    await session.close();
  }
}

export async function mergeEntities(
  sessionId: string,
  fromName: string,
  intoName: string
) {
  const session = openSession();
  try {
    // Transfer all relationships from the source entity to the target entity,
    // then delete the source entity.
    await session.run(
      `MATCH (from:CRT_Entity {name: $fromName, sessionId: $sessionId})
       MATCH (into:CRT_Entity {name: $intoName, sessionId: $sessionId})
       OPTIONAL MATCH (from)-[r:CRT_REL]->(other:CRT_Entity)
       WHERE other <> into
       FOREACH (rel IN CASE WHEN r IS NOT NULL THEN [r] ELSE [] END |
         MERGE (into)-[:CRT_REL {type: rel.type, sessionId: $sessionId}]->(other)
       )
       WITH from, into
       OPTIONAL MATCH (other2:CRT_Entity)-[r2:CRT_REL]->(from)
       WHERE other2 <> into
       FOREACH (rel IN CASE WHEN r2 IS NOT NULL THEN [r2] ELSE [] END |
         MERGE (other2)-[:CRT_REL {type: rel.type, sessionId: $sessionId}]->(into)
       )
       WITH from
       DETACH DELETE from`,
      { sessionId, fromName, intoName }
    );
  } finally {
    await session.close();
  }
}

export async function updateEntityDescription(
  sessionId: string,
  name: string,
  description: string
) {
  const session = openSession();
  try {
    await session.run(
      `MATCH (e:CRT_Entity {name: $name, sessionId: $sessionId})
       SET e.description = $description, e.updatedAt = datetime()`,
      { sessionId, name, description }
    );
  } finally {
    await session.close();
  }
}

export async function createRelationship(
  sessionId: string,
  rel: {
    from: string;
    to: string;
    type: string;
    description?: string;
    sentiment?: string;
    sentimentSignal?: string;
  }
) {
  const session = openSession();
  try {
    await session.run(
      `MATCH (from:CRT_Entity {name: $fromName, sessionId: $sessionId})
       MATCH (to:CRT_Entity {name: $toName, sessionId: $sessionId})
       MERGE (from)-[r:CRT_REL {type: $relType, sessionId: $sessionId}]->(to)
       SET r.extractedAt = datetime(),
           r.description = CASE WHEN $description IS NOT NULL THEN $description ELSE r.description END,
           r.sentiment = $sentiment,
           r.sentimentSignal = $sentimentSignal
       RETURN r`,
      {
        sessionId,
        fromName: rel.from,
        toName: rel.to,
        relType: rel.type,
        description: rel.description || null,
        sentiment: rel.sentiment || null,
        sentimentSignal: rel.sentimentSignal || null,
      }
    );
  } finally {
    await session.close();
  }
}

export async function deleteRelationship(
  sessionId: string,
  from: string,
  to: string,
  relType: string
) {
  const session = openSession();
  try {
    await session.run(
      `MATCH (a:CRT_Entity {name: $from, sessionId: $sessionId})
             -[r:CRT_REL {type: $relType, sessionId: $sessionId}]->
             (b:CRT_Entity {name: $to, sessionId: $sessionId})
       DELETE r`,
      { sessionId, from, to, relType }
    );
  } finally {
    await session.close();
  }
}

export async function applyOntologyChange(
  sessionId: string,
  change: { action: string; type: string; mergeInto?: string }
) {
  if (change.action === "merge" && change.mergeInto) {
    const session = openSession();
    try {
      await session.run(
        `MATCH (e:CRT_Entity {sessionId: $sessionId, type: $oldType})
         SET e.type = $newType`,
        { sessionId, oldType: change.type, newType: change.mergeInto }
      );
    } finally {
      await session.close();
    }
  } else if (change.action === "rename" && change.mergeInto) {
    const session = openSession();
    try {
      await session.run(
        `MATCH (e:CRT_Entity {sessionId: $sessionId, type: $oldType})
         SET e.type = $newType`,
        { sessionId, oldType: change.type, newType: change.mergeInto }
      );
    } finally {
      await session.close();
    }
  }
  // "create" action needs no DB operation — the type is created when an entity uses it
}

export async function createSentimentEvent(
  sessionId: string,
  entityName: string,
  sentiment: {
    value: string;
    intensity?: number;
    signal: string;
    exchangeIndex: number;
  }
) {
  const session = openSession();
  try {
    await session.run(
      `MATCH (e:CRT_Entity {name: $entityName, sessionId: $sessionId})
       CREATE (se:CRT_SentimentEvent {
         value: $value,
         intensity: $intensity,
         signal: $signal,
         exchangeIndex: $exchangeIndex,
         createdAt: datetime()
       })
       CREATE (e)-[:HAS_SENTIMENT]->(se)
       RETURN se`,
      {
        sessionId,
        entityName,
        value: sentiment.value,
        intensity: sentiment.intensity ?? null,
        signal: sentiment.signal,
        exchangeIndex: sentiment.exchangeIndex,
      }
    );
  } finally {
    await session.close();
  }
}

export async function readGraph(
  sessionId: string
): Promise<{ nodes: GraphNode[]; edges: GraphEdge[] }> {
  const session = openSession();
  try {
    const result = await session.run(
      `MATCH (s:CRT_Session {id: $sessionId})-[:HAS_ENTITY]->(e:CRT_Entity)
       OPTIONAL MATCH (e)-[:HAS_SENTIMENT]->(se:CRT_SentimentEvent)
       WITH e, collect(se) AS sentEvents, max(se.exchangeIndex) AS lastExIdx
       WITH e, lastExIdx,
            head([x IN sentEvents WHERE x.exchangeIndex = lastExIdx | x.intensity]) AS latestIntensity
       OPTIONAL MATCH (e)-[r:CRT_REL {sessionId: $sessionId}]->(e2:CRT_Entity)
       RETURN e, r, e2, lastExIdx, latestIntensity`,
      { sessionId }
    );

    const nodesMap = new Map<string, GraphNode>();
    const edges: GraphEdge[] = [];

    for (const record of result.records) {
      const e = record.get("e");
      const lastExIdx = record.get("lastExIdx");
      const latestIntensity = record.get("latestIntensity");
      if (e) {
        const props = e.properties;
        nodesMap.set(props.name, {
          id: props.name,
          name: props.name,
          type: props.type,
          description: props.description ?? undefined,
          sentiment: props.sentiment ?? undefined,
          sentimentSignal: props.sentimentSignal ?? undefined,
          sentimentIntensity: latestIntensity != null ? toJsNumber(latestIntensity) : undefined,
          lastExchangeIndex: lastExIdx != null ? toJsNumber(lastExIdx) : undefined,
        });
      }

      const r = record.get("r");
      const e2 = record.get("e2");
      if (r && e2) {
        const fromName = e.properties.name;
        const toName = e2.properties.name;
        const relType = r.properties.type;

        const edgeKey = `${fromName}-${relType}-${toName}`;
        if (!edges.some((edge) => `${edge.source}-${edge.type}-${edge.target}` === edgeKey)) {
          edges.push({
            source: fromName,
            target: toName,
            type: relType,
            description: r.properties.description || undefined,
            sentiment: r.properties.sentiment || undefined,
            sentimentSignal: r.properties.sentimentSignal || undefined,
          });
        }

        nodesMap.set(e2.properties.name, {
          id: e2.properties.name,
          name: e2.properties.name,
          type: e2.properties.type,
          description: e2.properties.description ?? undefined,
          sentiment: e2.properties.sentiment || undefined,
          sentimentSignal: e2.properties.sentimentSignal || undefined,
        });
      }
    }

    return { nodes: Array.from(nodesMap.values()), edges };
  } finally {
    await session.close();
  }
}

export async function readGraphSummary(
  sessionId: string
): Promise<{ summary: string; ontology: string[] }> {
  const { nodes, edges } = await readGraph(sessionId);

  if (nodes.length === 0) {
    return { summary: "", ontology: [] };
  }

  const ontology = [...new Set(nodes.map((n) => n.type))];

  const nodeDescriptions = nodes
    .map((n) => {
      let desc = `- ${n.name} (${n.type})`;
      if (n.description) desc += `: ${n.description}`;
      if (n.sentiment && n.sentiment !== "neutral") {
        desc += ` [${n.sentiment}]`;
      }
      return desc;
    })
    .join("\n");

  const edgeDescriptions = edges
    .map((e) => `- ${e.source} -[${e.type}]-> ${e.target}`)
    .join("\n");

  const summary = `Entities mapped:\n${nodeDescriptions}\n\nRelationships:\n${edgeDescriptions}`;

  return { summary, ontology };
}

export async function saveMessage(
  sessionId: string,
  message: { id: string; role: string; content: string; exchangeIndex: number }
) {
  const session = openSession();
  try {
    await session.run(
      `MATCH (s:CRT_Session {id: $sessionId})
       CREATE (m:CRT_Message {
         id: $messageId,
         role: $role,
         content: $content,
         exchangeIndex: $exchangeIndex,
         timestamp: datetime()
       })
       CREATE (s)-[:HAS_MESSAGE]->(m)
       RETURN m`,
      {
        sessionId,
        messageId: message.id,
        role: message.role,
        content: message.content,
        exchangeIndex: message.exchangeIndex,
      }
    );
  } finally {
    await session.close();
  }
}

export async function getSessionMessages(
  sessionId: string
): Promise<
  { id: string; role: string; content: string; timestamp: string }[]
> {
  const session = openSession();
  try {
    const result = await session.run(
      `MATCH (s:CRT_Session {id: $sessionId})-[:HAS_MESSAGE]->(m:CRT_Message)
       RETURN m ORDER BY m.exchangeIndex ASC`,
      { sessionId }
    );
    return result.records.map((r) => {
      const props = r.get("m").properties;
      return {
        id: props.id,
        role: props.role,
        content: props.content,
        timestamp: props.timestamp?.toString() || "",
      };
    });
  } finally {
    await session.close();
  }
}

export async function deleteSession(sessionId: string) {
  const session = openSession();
  try {
    await session.run(
      `MATCH (s:CRT_Session {id: $sessionId})
       OPTIONAL MATCH (s)-[:HAS_ENTITY]->(e:CRT_Entity)
       OPTIONAL MATCH (e)-[r:CRT_REL]-()
       OPTIONAL MATCH (s)-[:HAS_MESSAGE]->(m:CRT_Message)
       OPTIONAL MATCH (s)-[:HAS_DEBUG_LOG]->(d:CRT_DebugLog)
       OPTIONAL MATCH (s)-[:HAS_TRANSCRIPT]->(t:CRT_Transcript)
       OPTIONAL MATCH (s)-[:HAS_TYPE]->(typ:CRT_Type)
       OPTIONAL MATCH (p:CRT_TypeRelPattern {sessionId: $sessionId})
       DETACH DELETE s, e, m, d, t, typ, p`,
      { sessionId }
    );
  } finally {
    await session.close();
  }
}

export async function listSessions() {
  const session = openSession();
  try {
    const result = await session.run(
      `MATCH (s:CRT_Session)
       OPTIONAL MATCH (s)-[:HAS_ENTITY]->(e:CRT_Entity)
       OPTIONAL MATCH (s)-[:HAS_MESSAGE]->(m:CRT_Message)
       WITH s, count(DISTINCT e) AS entityCount, count(DISTINCT m) AS messageCount
       RETURN s, entityCount, messageCount ORDER BY s.createdAt DESC`
    );
    return result.records.map((r) => {
      const props = r.get("s").properties;
      const entityCount = r.get("entityCount");
      const messageCount = r.get("messageCount");
      return {
        id: props.id,
        title: props.title,
        createdAt: props.createdAt?.toString() || "",
        status: props.status,
        entityCount: toJsNumber(entityCount),
        messageCount: toJsNumber(messageCount),
      };
    });
  } finally {
    await session.close();
  }
}

// ─── Transcript Persistence ───────────────────────────────────────

export async function saveTranscriptEntries(
  sessionId: string,
  entries: { id: string; text: string; timestamp: number; isFinal: boolean }[]
) {
  if (entries.length === 0) return;
  const session = openSession();
  try {
    await session.run(
      `MATCH (s:CRT_Session {id: $sessionId})
       UNWIND $entries AS entry
       CREATE (t:CRT_Transcript {
         entryId: entry.id,
         text: entry.text,
         timestamp: entry.timestamp,
         isFinal: entry.isFinal
       })
       CREATE (s)-[:HAS_TRANSCRIPT]->(t)`,
      {
        sessionId,
        entries: entries.map((e) => ({
          id: e.id,
          text: e.text,
          timestamp: e.timestamp,
          isFinal: e.isFinal,
        })),
      }
    );
  } finally {
    await session.close();
  }
}

export async function getTranscriptEntries(
  sessionId: string
): Promise<{ id: string; text: string; timestamp: number; isFinal: boolean }[]> {
  const session = openSession();
  try {
    const result = await session.run(
      `MATCH (s:CRT_Session {id: $sessionId})-[:HAS_TRANSCRIPT]->(t:CRT_Transcript)
       RETURN t ORDER BY t.timestamp ASC`,
      { sessionId }
    );
    return result.records.map((r) => {
      const props = r.get("t").properties;
      return {
        id: props.entryId,
        text: props.text,
        timestamp:
          typeof props.timestamp === "object" && "toNumber" in props.timestamp
            ? props.timestamp.toNumber()
            : Number(props.timestamp),
        isFinal: props.isFinal ?? true,
      };
    });
  } finally {
    await session.close();
  }
}

// ─── Debug Logging ─────────────────────────────────────────────────

export async function writeDebugLogs(
  sessionId: string,
  logs: {
    id: string;
    timestamp: number;
    level: string;
    category: string;
    message: string;
    data?: string; // JSON-serialized
    durationMs?: number;
  }[]
) {
  if (logs.length === 0) return;
  const session = openSession();
  try {
    await session.run(
      `MATCH (s:CRT_Session {id: $sessionId})
       UNWIND $logs AS log
       CREATE (d:CRT_DebugLog {
         id: log.id,
         timestamp: log.timestamp,
         level: log.level,
         category: log.category,
         message: log.message,
         data: log.data,
         durationMs: log.durationMs
       })
       CREATE (s)-[:HAS_DEBUG_LOG]->(d)`,
      {
        sessionId,
        logs: logs.map((l) => ({
          ...l,
          data: l.data ?? null,
          durationMs: l.durationMs ?? null,
        })),
      }
    );
  } finally {
    await session.close();
  }
}

export async function getDebugLogs(
  sessionId: string
): Promise<
  {
    id: string;
    timestamp: number;
    level: string;
    category: string;
    message: string;
    data?: string;
    durationMs?: number;
  }[]
> {
  const session = openSession();
  try {
    const result = await session.run(
      `MATCH (s:CRT_Session {id: $sessionId})-[:HAS_DEBUG_LOG]->(d:CRT_DebugLog)
       RETURN d ORDER BY d.timestamp ASC`,
      { sessionId }
    );
    return result.records.map((r) => {
      const props = r.get("d").properties;
      return {
        id: props.id,
        timestamp:
          typeof props.timestamp === "object" && "toNumber" in props.timestamp
            ? props.timestamp.toNumber()
            : Number(props.timestamp),
        level: props.level,
        category: props.category,
        message: props.message,
        data: props.data ?? undefined,
        durationMs:
          props.durationMs != null
            ? typeof props.durationMs === "object" && "toNumber" in props.durationMs
              ? props.durationMs.toNumber()
              : Number(props.durationMs)
            : undefined,
      };
    });
  } finally {
    await session.close();
  }
}

// ─── Meta-Graph: Type Nodes & Relationship Patterns ──────────────

export async function upsertTypeNode(
  sessionId: string,
  typeName: string,
  exchangeIndex: number
) {
  const session = openSession();
  try {
    await session.run(
      `MATCH (s:CRT_Session {id: $sessionId})
       MERGE (t:CRT_Type {name: $typeName, sessionId: $sessionId})
       ON CREATE SET t.frequency = 1, t.firstSeenExchange = $exchangeIndex, t.lastSeenExchange = $exchangeIndex
       ON MATCH SET t.frequency = t.frequency + 1, t.lastSeenExchange = $exchangeIndex
       MERGE (s)-[:HAS_TYPE]->(t)
       RETURN t`,
      { sessionId, typeName, exchangeIndex }
    );
  } finally {
    await session.close();
  }
}

export async function upsertTypeRelPattern(
  sessionId: string,
  fromType: string,
  toType: string,
  relType: string
) {
  const session = openSession();
  try {
    await session.run(
      `MERGE (p:CRT_TypeRelPattern {fromType: $fromType, toType: $toType, relType: $relType, sessionId: $sessionId})
       ON CREATE SET p.frequency = 1
       ON MATCH SET p.frequency = p.frequency + 1
       RETURN p`,
      { sessionId, fromType, toType, relType }
    );
  } finally {
    await session.close();
  }
}

export interface MetaGraphType {
  name: string;
  frequency: number;
  firstSeenExchange: number;
  lastSeenExchange: number;
}

export interface MetaGraphRelPattern {
  fromType: string;
  toType: string;
  relType: string;
  frequency: number;
}

export interface MetaGraph {
  types: MetaGraphType[];
  relPatterns: MetaGraphRelPattern[];
}

export async function readMetaGraph(sessionId: string): Promise<MetaGraph> {
  const session = openSession();
  try {
    const typeResult = await session.run(
      `MATCH (s:CRT_Session {id: $sessionId})-[:HAS_TYPE]->(t:CRT_Type)
       RETURN t ORDER BY t.frequency DESC`,
      { sessionId }
    );

    const types: MetaGraphType[] = typeResult.records.map((r) => {
      const props = r.get("t").properties;
      return {
        name: props.name,
        frequency: toJsNumber(props.frequency),
        firstSeenExchange: toJsNumber(props.firstSeenExchange),
        lastSeenExchange: toJsNumber(props.lastSeenExchange),
      };
    });

    const patternResult = await session.run(
      `MATCH (p:CRT_TypeRelPattern {sessionId: $sessionId})
       RETURN p ORDER BY p.frequency DESC`,
      { sessionId }
    );

    const relPatterns: MetaGraphRelPattern[] = patternResult.records.map((r) => {
      const props = r.get("p").properties;
      return {
        fromType: props.fromType,
        toType: props.toType,
        relType: props.relType,
        frequency: toJsNumber(props.frequency),
      };
    });

    return { types, relPatterns };
  } finally {
    await session.close();
  }
}

export interface PropertyCoverage {
  typeName: string;
  entityCount: number;
  coverage: {
    description: number;
    status: number;
    priority: number;
    userQuote: number;
  };
}

export async function readPropertyCoverage(sessionId: string): Promise<PropertyCoverage[]> {
  const session = openSession();
  try {
    const result = await session.run(
      `MATCH (s:CRT_Session {id: $sessionId})-[:HAS_ENTITY]->(e:CRT_Entity)
       WITH e.type AS type, count(e) AS total,
            sum(CASE WHEN e.description IS NOT NULL THEN 1 ELSE 0 END) AS hasDesc,
            sum(CASE WHEN e.status IS NOT NULL THEN 1 ELSE 0 END) AS hasStatus,
            sum(CASE WHEN e.priority IS NOT NULL THEN 1 ELSE 0 END) AS hasPriority,
            sum(CASE WHEN e.userQuote IS NOT NULL THEN 1 ELSE 0 END) AS hasQuote
       WHERE total >= 2
       RETURN type, total,
              toFloat(hasDesc)/total AS descCoverage,
              toFloat(hasStatus)/total AS statusCoverage,
              toFloat(hasPriority)/total AS priorityCoverage,
              toFloat(hasQuote)/total AS quoteCoverage`,
      { sessionId }
    );

    return result.records.map((r) => {
      const total = r.get("total");
      return {
        typeName: r.get("type"),
        entityCount: toJsNumber(total),
        coverage: {
          description: r.get("descCoverage") ?? 0,
          status: r.get("statusCoverage") ?? 0,
          priority: r.get("priorityCoverage") ?? 0,
          userQuote: r.get("quoteCoverage") ?? 0,
        },
      };
    });
  } finally {
    await session.close();
  }
}

export interface AmbiguousEntity {
  name: string;
  primaryType: string;
  typeHypotheses: { type: string; confidence: number; evidence: string }[];
}

export async function readAmbiguousEntities(sessionId: string): Promise<AmbiguousEntity[]> {
  const session = openSession();
  try {
    const result = await session.run(
      `MATCH (s:CRT_Session {id: $sessionId})-[:HAS_ENTITY]->(e:CRT_Entity)
       WHERE e.typeHypotheses IS NOT NULL
       RETURN e.name AS name, e.type AS primaryType, e.typeHypotheses AS hypothesesJson`,
      { sessionId }
    );

    const ambiguous: AmbiguousEntity[] = [];
    for (const record of result.records) {
      try {
        const hypotheses = JSON.parse(record.get("hypothesesJson"));
        if (Array.isArray(hypotheses) && hypotheses.length >= 2) {
          const validHypotheses = hypotheses.filter(
            (h: { confidence?: number }) => (h.confidence ?? 0) > 0.3
          );
          if (validHypotheses.length >= 2) {
            ambiguous.push({
              name: record.get("name"),
              primaryType: record.get("primaryType"),
              typeHypotheses: validHypotheses,
            });
          }
        }
      } catch {
        // Skip entities with malformed typeHypotheses JSON
      }
    }
    return ambiguous;
  } finally {
    await session.close();
  }
}

export async function updateRelationshipType(
  sessionId: string,
  from: string,
  to: string,
  oldType: string,
  newType: string,
  updatedDescription?: string
) {
  const session = openSession();
  try {
    await session.run(
      `MATCH (a:CRT_Entity {name: $from, sessionId: $sessionId})
             -[r:CRT_REL {type: $oldType, sessionId: $sessionId}]->
             (b:CRT_Entity {name: $to, sessionId: $sessionId})
       SET r.type = $newType,
           r.description = CASE WHEN $updatedDescription IS NOT NULL THEN $updatedDescription ELSE r.description END`,
      { sessionId, from, to, oldType, newType, updatedDescription: updatedDescription || null }
    );
  } finally {
    await session.close();
  }
}

export async function reifyRelationship(
  sessionId: string,
  from: string,
  to: string,
  originalRelType: string,
  intermediateEntity: { name: string; type: string; description: string },
  fromToIntermediateType: string,
  intermediateToTargetType: string
) {
  const session = openSession();
  try {
    await session.run(
      `MATCH (s:CRT_Session {id: $sessionId})
       MATCH (fromNode:CRT_Entity {name: $from, sessionId: $sessionId})
       MATCH (toNode:CRT_Entity {name: $to, sessionId: $sessionId})
       // Create the intermediate entity
       CREATE (mid:CRT_Entity {
         name: $midName, sessionId: $sessionId, type: $midType,
         description: $midDescription, updatedAt: datetime()
       })
       CREATE (s)-[:HAS_ENTITY]->(mid)
       // Create new relationships
       CREATE (fromNode)-[:CRT_REL {type: $fromToMidType, sessionId: $sessionId, extractedAt: datetime()}]->(mid)
       CREATE (mid)-[:CRT_REL {type: $midToTargetType, sessionId: $sessionId, extractedAt: datetime()}]->(toNode)
       // Delete the original relationship
       WITH fromNode, toNode
       MATCH (fromNode)-[old:CRT_REL {type: $originalRelType, sessionId: $sessionId}]->(toNode)
       DELETE old`,
      {
        sessionId,
        from,
        to,
        originalRelType,
        midName: intermediateEntity.name,
        midType: intermediateEntity.type,
        midDescription: intermediateEntity.description,
        fromToMidType: fromToIntermediateType,
        midToTargetType: intermediateToTargetType,
      }
    );
  } finally {
    await session.close();
  }
}

export async function completeSession(sessionId: string) {
  const session = openSession();
  try {
    await session.run(
      `MATCH (s:CRT_Session {id: $sessionId})
       SET s.status = 'completed', s.completedAt = datetime()
       RETURN s`,
      { sessionId }
    );
  } finally {
    await session.close();
  }
}
