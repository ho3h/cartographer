import { NextRequest, NextResponse } from "next/server";
import { readGraph, listSessions } from "@/lib/neo4j/queries";
import { EXPORT_FORMATS, type ExportFormat } from "@/lib/export/serializers";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  const { sessionId } = await params;
  const format = req.nextUrl.searchParams.get("format") as ExportFormat | null;

  if (!format || !EXPORT_FORMATS[format]) {
    return NextResponse.json(
      { error: `Invalid format. Valid: ${Object.keys(EXPORT_FORMATS).join(", ")}` },
      { status: 400 }
    );
  }

  try {
    const [graph, sessions] = await Promise.all([
      readGraph(sessionId),
      listSessions(),
    ]);

    const session = sessions.find((s) => s.id === sessionId);
    if (!session) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }

    const fmt = EXPORT_FORMATS[format];
    const content = fmt.serialize(graph.nodes, graph.edges, session);
    const filename = `${session.title.replace(/[^a-zA-Z0-9-_ ]/g, "")}.${fmt.extension}`;

    return new Response(content, {
      headers: {
        "Content-Type": fmt.contentType,
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (err) {
    console.error("Export failed:", err);
    return NextResponse.json(
      { error: "Export failed", details: err instanceof Error ? err.message : "Internal server error" },
      { status: 500 }
    );
  }
}
