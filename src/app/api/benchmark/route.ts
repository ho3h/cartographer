import { NextResponse } from "next/server";
import { createProvider } from "@/lib/llm/provider-factory";
import { readGraph, createSession } from "@/lib/neo4j/queries";
import { buildExtractionOnlyPrompt } from "@/lib/interview/prompts";
import { readGraphSummary } from "@/lib/neo4j/queries";
import { parseExtractionJson } from "@/lib/interview/extraction";
import { writeExtractionToNeo4j } from "@/lib/interview/write-extraction";
import { compareGraphs } from "@/lib/benchmark/compare-extraction";
import type { LLMConfig, LLMMessage } from "@/lib/llm/types";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { mode, llmConfig }: { mode: string; llmConfig: LLMConfig } = body;

    if (mode === "batch") {
      // Run full-transcript batch extraction
      const { transcript, sessionId }: { transcript: string; sessionId: string } = body;

      if (!transcript || !sessionId) {
        return NextResponse.json(
          { error: "transcript and sessionId are required for batch mode" },
          { status: 400 }
        );
      }

      // Create a new session for the batch extraction
      const batchSessionId = `${sessionId}-batch`;
      await createSession(batchSessionId, `Batch: ${transcript.slice(0, 50)}`).catch(() => {});

      // Send full transcript to LLM in one shot
      const { summary, ontology } = await readGraphSummary(batchSessionId);
      const prompt = buildExtractionOnlyPrompt(summary, ontology);

      const messages: LLMMessage[] = [
        { role: "system", content: prompt },
        {
          role: "user",
          content: `Extract all entities and relationships from this complete transcript:\n\n${transcript}`,
        },
      ];

      const provider = createProvider(llmConfig);
      const response = await provider.complete(messages);
      const extraction = parseExtractionJson(response);
      const delta = await writeExtractionToNeo4j(batchSessionId, extraction, 0);

      return NextResponse.json({
        batchSessionId,
        delta,
        entityCount: extraction.entities.length,
        relationshipCount: extraction.relationships.length,
      });
    }

    if (mode === "compare") {
      // Compare two sessions' graphs
      const {
        progressiveSessionId,
        batchSessionId,
      }: { progressiveSessionId: string; batchSessionId: string } = body;

      if (!progressiveSessionId || !batchSessionId) {
        return NextResponse.json(
          { error: "progressiveSessionId and batchSessionId are required" },
          { status: 400 }
        );
      }

      const progressive = await readGraph(progressiveSessionId);
      const batch = await readGraph(batchSessionId);

      const report = compareGraphs(
        progressive.nodes,
        progressive.edges,
        batch.nodes,
        batch.edges
      );

      return NextResponse.json({ report });
    }

    return NextResponse.json(
      { error: "mode must be 'batch' or 'compare'" },
      { status: 400 }
    );
  } catch (error) {
    console.error("Benchmark error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
