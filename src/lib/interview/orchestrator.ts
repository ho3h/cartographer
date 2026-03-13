import { createProvider } from "../llm/provider-factory";
import { buildSystemPrompt } from "./prompts";
import { parseExtraction, parseExtractionJson } from "./extraction";
import {
  readGraph,
  readGraphSummary,
  readMetaGraph,
  readPropertyCoverage,
  readAmbiguousEntities,
} from "../neo4j/queries";
import { analyzeGraphGaps, formatGapAnalysis } from "./gap-analysis";
import { writeExtractionToNeo4j } from "./write-extraction";
import { createSessionLogger } from "../debug/logger";
import type { LLMConfig, LLMMessage } from "../llm/types";
import type {
  OrchestratorOutput,
  InterviewStreamEvent,
  ExtractionResult,
  GraphDelta,
} from "./types";

const EXTRACTION_DELIMITER = /---\s*EXTRACTION\s*---/;

/**
 * Run a complete interview exchange (non-streaming).
 * Kept for backward compatibility / testing.
 */
export async function runInterviewExchange(
  sessionId: string,
  userMessage: string,
  conversationHistory: { role: string; content: string }[],
  llmConfig: LLMConfig
): Promise<OrchestratorOutput> {
  // 1. Read current graph state for prompt context
  const { summary, ontology } = await readGraphSummary(sessionId);
  const { nodes, edges } = await readGraph(sessionId);
  const gapAnalysis = analyzeGraphGaps(nodes, edges);
  const gapAnalysisText = formatGapAnalysis(gapAnalysis);
  const exchangeCount = conversationHistory.filter(
    (m) => m.role === "user"
  ).length;

  // 2. Build the layered system prompt (no meta-graph context in non-streaming path)
  const systemPrompt = buildSystemPrompt(
    summary,
    ontology,
    exchangeCount,
    gapAnalysisText
  );

  // 3. Assemble messages
  const messages: LLMMessage[] = [
    { role: "system", content: systemPrompt },
    ...conversationHistory.map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    })),
    { role: "user", content: userMessage },
  ];

  // 4. Call LLM
  const provider = createProvider(llmConfig);
  const fullResponse = await provider.complete(messages);

  // 5. Parse the response (supports both two-phase and legacy formats)
  const parsed = parseExtraction(fullResponse);

  // 6. Write extraction to Neo4j
  await writeExtractionToNeo4j(sessionId, parsed.extraction, exchangeCount);

  return parsed;
}

/**
 * Stream an interview exchange token-by-token.
 *
 * Uses the two-phase output format:
 * 1. Conversational text is yielded as {type: "text"} events (streamed to user)
 * 2. After the ---EXTRACTION--- delimiter, JSON is buffered
 * 3. On stream completion, extraction JSON is parsed and written to Neo4j
 * 4. {type: "extraction_complete"} is yielded
 */
export async function* streamInterviewExchange(
  sessionId: string,
  userMessage: string,
  conversationHistory: { role: string; content: string }[],
  llmConfig: LLMConfig
): AsyncGenerator<InterviewStreamEvent> {
  const log = createSessionLogger(sessionId, "orchestrator");
  log.info("Exchange started", {
    exchangeIndex: conversationHistory.filter((m) => m.role === "user").length,
    userMessageLength: userMessage.length,
    historyLength: conversationHistory.length,
    provider: llmConfig.provider,
    model: llmConfig.model,
  });

  // 1. Read current graph state for prompt context
  const { summary, ontology } = await readGraphSummary(sessionId);
  const { nodes, edges } = await readGraph(sessionId);
  log.info("Graph context loaded", {
    existingNodes: nodes.length,
    existingEdges: edges.length,
    ontologyTypes: ontology,
  });
  const gapAnalysis = analyzeGraphGaps(nodes, edges);
  const gapAnalysisText = formatGapAnalysis(gapAnalysis);
  const exchangeCount = conversationHistory.filter(
    (m) => m.role === "user"
  ).length;

  // 1.1 Read meta-graph context (schema patterns, property coverage, ambiguous entities)
  const [metaGraph, propertyCoverage, ambiguousEntities] = await Promise.all([
    readMetaGraph(sessionId),
    readPropertyCoverage(sessionId),
    readAmbiguousEntities(sessionId),
  ]);
  log.info("Meta-graph context loaded", {
    typeCount: metaGraph.types.length,
    relPatternCount: metaGraph.relPatterns.length,
    propertyCoverageTypes: propertyCoverage.length,
    ambiguousEntityCount: ambiguousEntities.length,
  });

  // 1.5 Pre-extraction: detect existing entity mentions in user message
  // for immediate terrain feedback (zero-cost, no LLM call)
  const userMessageLower = userMessage.toLowerCase();
  const mentionedNodes = nodes.filter((n) =>
    userMessageLower.includes(n.name.toLowerCase())
  );
  if (mentionedNodes.length > 0) {
    const touchDelta: GraphDelta = {
      newNodes: [],
      newEdges: [],
      updatedNodes: mentionedNodes.map((n) => ({
        id: n.id,
        lastExchangeIndex: exchangeCount,
      })),
    };
    yield { type: "graph_delta", delta: touchDelta };
  }

  // Signal that streaming is starting
  yield { type: "thinking" };

  // 2. Build the layered system prompt
  const systemPrompt = buildSystemPrompt(
    summary,
    ontology,
    exchangeCount,
    gapAnalysisText,
    { metaGraph, propertyCoverage, ambiguousEntities }
  );

  // 3. Assemble messages
  const messages: LLMMessage[] = [
    { role: "system", content: systemPrompt },
    ...conversationHistory.map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    })),
    { role: "user", content: userMessage },
  ];

  log.info("System prompt built", {
    promptLength: systemPrompt.length,
    totalMessages: messages.length,
  });

  // 4. Stream from LLM, splitting on the extraction delimiter
  const provider = createProvider(llmConfig);
  let fullOutput = "";
  let pastDelimiter = false;
  let extractionBuffer = "";
  let emittedTextLength = 0;
  const streamStart = performance.now();

  try {
    for await (const event of provider.stream(messages)) {
      if (event.type === "done") break;
      if (!event.text) continue;

      fullOutput += event.text;

      if (!pastDelimiter) {
        // Check if the accumulated output now contains the delimiter
        const delimiterMatch = fullOutput.match(EXTRACTION_DELIMITER);
        if (delimiterMatch && delimiterMatch.index !== undefined) {
          const conversationalEnd = delimiterMatch.index;
          if (conversationalEnd > emittedTextLength) {
            yield {
              type: "text",
              text: fullOutput.slice(emittedTextLength, conversationalEnd),
            };
            emittedTextLength = conversationalEnd;
          }
          pastDelimiter = true;
          extractionBuffer = fullOutput.slice(
            delimiterMatch.index + delimiterMatch[0].length
          );
        } else {
          // Buffer text that could be a partial delimiter match.
          // The delimiter starts with "---", so hold back any trailing
          // content that begins with dashes until we can confirm it's
          // not the start of ---EXTRACTION---.
          const partialDelimiterPattern = /-{1,3}\s*(?:E(?:X(?:T(?:R(?:A(?:C(?:T(?:I(?:O(?:N(?:\s*-{0,3})?)?)?)?)?)?)?)?)?)?)?$/;
          const safeEnd = fullOutput.replace(partialDelimiterPattern, "");
          if (safeEnd.length > emittedTextLength) {
            yield { type: "text", text: safeEnd.slice(emittedTextLength) };
            emittedTextLength = safeEnd.length;
          }
        }
      } else {
        // Past the delimiter — buffer extraction JSON
        extractionBuffer += event.text;
      }
    }

    // 5. Parse extraction and write to Neo4j
    const streamDurationMs = Math.round(performance.now() - streamStart);
    log.info("LLM stream complete", {
      durationMs: streamDurationMs,
      outputLength: fullOutput.length,
      delimiterFound: pastDelimiter,
      extractionBufferLength: extractionBuffer.trim().length,
    });

    let extraction: ExtractionResult | undefined;
    if (extractionBuffer.trim()) {
      extraction = parseExtractionJson(extractionBuffer);
      log.info("Extraction parsed (two-phase)", {
        entities: extraction.entities.length,
        relationships: extraction.relationships.length,
        inferredRelationships: extraction.inferredRelationships?.length ?? 0,
        ontologyChanges: extraction.ontologyChanges?.length ?? 0,
        branchOptions: extraction.branchOptions?.length ?? 0,
        entityNames: extraction.entities.map((e) => e.name),
      });
      const delta = await writeExtractionToNeo4j(sessionId, extraction, exchangeCount);
      log.info("Neo4j write complete", {
        newNodes: delta.newNodes.length,
        newEdges: delta.newEdges.length,
        updatedNodes: delta.updatedNodes.length,
      });
      if (delta.newNodes.length > 0 || delta.newEdges.length > 0) {
        yield { type: "graph_delta", delta };
      }
    } else if (!pastDelimiter) {
      // No delimiter found — try legacy full-response parsing
      log.warn("No extraction delimiter found, trying legacy parse");
      const parsed = parseExtraction(fullOutput);
      extraction = parsed.extraction;
      log.info("Extraction parsed (legacy)", {
        entities: extraction.entities.length,
        relationships: extraction.relationships.length,
      });
      const delta = await writeExtractionToNeo4j(sessionId, extraction, exchangeCount);
      log.info("Neo4j write complete (legacy)", {
        newNodes: delta.newNodes.length,
        newEdges: delta.newEdges.length,
      });
      if (delta.newNodes.length > 0 || delta.newEdges.length > 0) {
        yield { type: "graph_delta", delta };
      }
    } else {
      log.warn("Delimiter found but extraction buffer is empty");
    }

    // 6. Emit reflection event if this is a reflection exchange
    const isReflection =
      exchangeCount > 0 && exchangeCount % 5 === 0;
    if (isReflection) {
      yield { type: "reflection" };
    }

    // 7. Emit branch options if present
    if (extraction?.branchOptions && extraction.branchOptions.length > 0) {
      yield { type: "branch_options", options: extraction.branchOptions };
    }

    log.info("Exchange complete", { exchangeIndex: exchangeCount });
    yield { type: "extraction_complete" };
  } catch (error) {
    log.error("Exchange failed", {
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });
    yield {
      type: "error",
      message: error instanceof Error ? error.message : "Unknown error",
    };
  }
}
