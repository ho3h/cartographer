import { NextRequest, NextResponse } from "next/server";
import { streamInterviewExchange } from "@/lib/interview/orchestrator";
import { drainSessionLogs } from "@/lib/debug/logger";
import { writeDebugLogs } from "@/lib/neo4j/queries";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { sessionId, message, history, llmConfig, debugMode } = body;

    if (!sessionId || !message || !llmConfig) {
      return NextResponse.json(
        { error: "Missing required fields: sessionId, message, llmConfig" },
        { status: 400 }
      );
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        try {
          for await (const event of streamInterviewExchange(
            sessionId,
            message,
            history || [],
            llmConfig
          )) {
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(event)}\n\n`)
            );
          }

          // If debug mode is on, flush logs to Neo4j and send them to client
          if (debugMode) {
            const logs = drainSessionLogs(sessionId);
            if (logs.length > 0) {
              // Write to Neo4j for later inspection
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
                console.error("Failed to write debug logs to Neo4j:", err);
              }

              // Send logs to client for real-time display
              controller.enqueue(
                encoder.encode(
                  `data: ${JSON.stringify({ type: "debug_logs", logs })}\n\n`
                )
              );
            }
          }

          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
        } catch (err) {
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ type: "error", message: err instanceof Error ? err.message : "Internal server error" })}\n\n`
            )
          );
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      },
    });
  } catch (err) {
    console.error("Interview API error:", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Internal server error" }, { status: 500 });
  }
}
