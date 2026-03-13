import { NextResponse } from "next/server";
import { createProvider } from "@/lib/llm/provider-factory";
import { readGraphSummary, readGraph, updateSessionTitle, writeDebugLogs } from "@/lib/neo4j/queries";
import { buildChunkExtractionPrompt, buildExtractionOnlyPrompt } from "@/lib/interview/prompts";
import { parseExtractionJson } from "@/lib/interview/extraction";
import { writeExtractionToNeo4j } from "@/lib/interview/write-extraction";
import { runConsolidation } from "@/lib/interview/consolidation";
import { createSessionLogger, drainSessionLogs } from "@/lib/debug/logger";
import type { LLMConfig, LLMMessage } from "@/lib/llm/types";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const {
      sessionId,
      llmConfig,
      debugMode,
    }: {
      sessionId: string;
      llmConfig: LLMConfig;
      debugMode?: boolean;
    } = body;

    if (!sessionId) {
      return NextResponse.json(
        { error: "sessionId is required" },
        { status: 400 }
      );
    }

    const log = createSessionLogger(sessionId, "voice-extract");

    // Handle consolidation mode
    if (body.mode === "consolidation") {
      log.info("Consolidation started");
      const delta = await runConsolidation(sessionId, llmConfig);
      log.info("Consolidation complete", {
        newNodes: delta.newNodes.length,
        newEdges: delta.newEdges.length,
        updatedNodes: delta.updatedNodes.length,
      });
      const debugLogs = await flushDebugLogs(sessionId, debugMode);
      return NextResponse.json({ delta, debugLogs });
    }

    // Support both chunked extraction (new) and transcript extraction (legacy/Q&A)
    const chunk: string | undefined = body.chunk;
    const recentChunks: string[] | undefined = Array.isArray(body.recentChunks)
      ? body.recentChunks.filter((c: unknown): c is string => typeof c === "string")
      : undefined;
    const rollingContext: string | undefined = body.rollingContext;
    const chunkIndex: number = body.chunkIndex ?? 0;
    const transcript: { role: string; content: string }[] | undefined = body.transcript;

    // Determine the text to extract from
    let extractionText: string;
    if (chunk) {
      // Monologue mode: single chunk of user speech
      if (!chunk.trim()) {
        return NextResponse.json({
          delta: { newNodes: [], newEdges: [], updatedNodes: [] },
        });
      }
      extractionText = chunk;
    } else if (transcript) {
      // Q&A / legacy mode: array of transcript turns
      const validTranscript = transcript.filter(
        (t) => t.content && t.content.trim().length > 0
      );
      if (validTranscript.length === 0) {
        return NextResponse.json({
          delta: { newNodes: [], newEdges: [], updatedNodes: [] },
        });
      }
      extractionText = validTranscript
        .map((t) => `${t.role === "user" ? "User" : "Cartographer"}: ${t.content}`)
        .join("\n");
    } else {
      return NextResponse.json(
        { error: "Either chunk or transcript is required" },
        { status: 400 }
      );
    }

    log.info("Chunk extraction started", {
      mode: chunk ? "monologue" : "transcript",
      textLength: extractionText.length,
      chunkIndex,
      hasRollingContext: !!rollingContext,
    });

    // Read current graph state for context
    const { summary, ontology } = await readGraphSummary(sessionId);
    const { nodes } = await readGraph(sessionId);

    log.info("Graph context for chunk", {
      existingNodes: nodes.length,
      ontologyTypes: ontology,
    });

    // Build prompt based on mode
    const extractionPrompt = chunk
      ? buildChunkExtractionPrompt(summary, ontology, rollingContext, recentChunks)
      : buildExtractionOnlyPrompt(summary, ontology, rollingContext);

    const userMessage = chunk
      ? `Extract entities and relationships from this speech:\n\n${extractionText}`
      : `Extract entities and relationships from this conversation:\n\n${extractionText}`;

    const messages: LLMMessage[] = [
      { role: "system", content: extractionPrompt },
      { role: "user", content: userMessage },
    ];

    // Call LLM for extraction
    const provider = createProvider(llmConfig);
    const llmStart = performance.now();
    const response = await provider.complete(messages);
    const llmDuration = Math.round(performance.now() - llmStart);
    log.info("LLM extraction response", {
      durationMs: llmDuration,
      responseLength: response.length,
    });

    // Parse extraction JSON
    const extraction = parseExtractionJson(response);
    log.info("Chunk extraction parsed", {
      entities: extraction.entities.length,
      relationships: extraction.relationships.length,
      entityNames: extraction.entities.map((e) => e.name),
    });

    // Update session title from first meaningful text if graph is empty
    if (nodes.length === 0 && extractionText.length > 5) {
      const title = extractionText.slice(0, 100).toLowerCase();
      await updateSessionTitle(sessionId, title).catch(() => {});
    }

    // Write to Neo4j
    const delta = await writeExtractionToNeo4j(
      sessionId,
      extraction,
      chunkIndex
    );

    log.info("Chunk write complete", {
      newNodes: delta.newNodes.length,
      newEdges: delta.newEdges.length,
    });

    const debugLogs = await flushDebugLogs(sessionId, debugMode);
    return NextResponse.json({ delta, debugLogs });
  } catch (error) {
    console.error("Voice extraction error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}

async function flushDebugLogs(sessionId: string, debugMode?: boolean) {
  if (!debugMode) return undefined;
  const logs = drainSessionLogs(sessionId);
  if (logs.length === 0) return undefined;
  try {
    await writeDebugLogs(
      sessionId,
      logs.map((l) => ({
        id: l.id,
        timestamp: l.timestamp,
        level: l.level,
        category: l.category,
        message: l.message,
        data: l.data ? JSON.stringify(l.data) : undefined,
        durationMs: l.data?.durationMs as number | undefined,
      }))
    );
  } catch (err) {
    console.error("Failed to flush voice extract debug logs:", err);
  }
  // Return logs for realtime client display
  return logs;
}
