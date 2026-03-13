import { NextRequest, NextResponse } from "next/server";
import { getDebugLogs } from "@/lib/neo4j/queries";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  const { sessionId } = await params;
  try {
    const logs = await getDebugLogs(sessionId);
    return NextResponse.json(logs);
  } catch (err) {
    console.error("Failed to fetch debug logs:", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Internal server error" }, { status: 500 });
  }
}
