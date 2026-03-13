import { NextRequest, NextResponse } from "next/server";
import { readGraph } from "@/lib/neo4j/queries";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  const { sessionId } = await params;

  try {
    const graph = await readGraph(sessionId);
    return NextResponse.json(graph);
  } catch (err) {
    console.error("Failed to read graph:", err);
    return NextResponse.json(
      { error: "Failed to read graph", details: err instanceof Error ? err.message : "Internal server error" },
      { status: 500 }
    );
  }
}
