import { NextRequest, NextResponse } from "next/server";
import {
  getTranscriptEntries,
  saveTranscriptEntries,
} from "@/lib/neo4j/queries";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  const { sessionId } = await params;
  try {
    const entries = await getTranscriptEntries(sessionId);
    return NextResponse.json(entries);
  } catch (err) {
    console.error("Failed to fetch transcript:", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Internal server error" }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  const { sessionId } = await params;
  try {
    const { entries } = await req.json();
    if (!Array.isArray(entries) || entries.length === 0) {
      return NextResponse.json({ saved: 0 });
    }
    await saveTranscriptEntries(sessionId, entries);
    return NextResponse.json({ saved: entries.length });
  } catch (err) {
    console.error("Failed to save transcript:", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Internal server error" }, { status: 500 });
  }
}
