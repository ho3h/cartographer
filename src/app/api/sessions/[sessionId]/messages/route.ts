import { NextRequest, NextResponse } from "next/server";
import { getSessionMessages } from "@/lib/neo4j/queries";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  const { sessionId } = await params;
  try {
    const messages = await getSessionMessages(sessionId);
    return NextResponse.json(messages);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Internal server error" }, { status: 500 });
  }
}
