import { NextRequest, NextResponse } from "next/server";
import { readGraph, getSessionMessages } from "@/lib/neo4j/queries";
import { generateThoughtCloud } from "@/lib/export/thought-cloud";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  const { sessionId } = await params;

  try {
    const { llmConfig } = await req.json();
    if (!llmConfig) {
      return NextResponse.json(
        { error: "Missing llmConfig in request body" },
        { status: 400 }
      );
    }

    const [graph, messages] = await Promise.all([
      readGraph(sessionId),
      getSessionMessages(sessionId),
    ]);

    if (graph.nodes.length === 0) {
      return NextResponse.json(
        { error: "No graph data found for this session" },
        { status: 404 }
      );
    }

    const thoughtCloud = await generateThoughtCloud(
      graph.nodes,
      graph.edges,
      messages.map((m) => ({ role: m.role, content: m.content })),
      llmConfig
    );

    return NextResponse.json({ thoughtCloud });
  } catch (err) {
    console.error("Thought cloud generation failed:", err);
    return NextResponse.json(
      { error: "Thought cloud generation failed", details: err instanceof Error ? err.message : "Internal server error" },
      { status: 500 }
    );
  }
}
