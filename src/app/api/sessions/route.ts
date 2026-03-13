import { NextRequest, NextResponse } from "next/server";
import { createSession, listSessions } from "@/lib/neo4j/queries";

export async function GET() {
  try {
    const sessions = await listSessions();
    return NextResponse.json({ sessions });
  } catch (err) {
    console.error("Failed to list sessions:", err);
    return NextResponse.json(
      { error: "Failed to list sessions", details: err instanceof Error ? err.message : "Internal server error" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const { sessionId, title } = await req.json();
    if (!sessionId) {
      return NextResponse.json(
        { error: "sessionId is required" },
        { status: 400 }
      );
    }
    await createSession(sessionId, title || "Untitled Session");
    return NextResponse.json({ sessionId });
  } catch (err) {
    console.error("Failed to create session:", err);
    return NextResponse.json(
      { error: "Failed to create session", details: err instanceof Error ? err.message : "Internal server error" },
      { status: 500 }
    );
  }
}
