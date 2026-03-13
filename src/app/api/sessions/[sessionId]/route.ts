import { NextRequest, NextResponse } from "next/server";
import { getDriver, getDatabase } from "@/lib/neo4j/driver";
import { deleteSession } from "@/lib/neo4j/queries";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  const { sessionId } = await params;
  const driver = getDriver();
  const db = getDatabase();
  const session = db ? driver.session({ database: db }) : driver.session();

  try {
    const result = await session.run(
      `MATCH (s:CRT_Session {id: $sessionId})
       OPTIONAL MATCH (s)-[:HAS_ENTITY]->(e:CRT_Entity)
       RETURN s, count(e) as entityCount`,
      { sessionId }
    );

    if (result.records.length === 0) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }

    const record = result.records[0];
    const s = record.get("s").properties;
    const entityCount = record.get("entityCount").toNumber();

    return NextResponse.json({
      id: s.id,
      title: s.title,
      createdAt: s.createdAt?.toString() || "",
      status: s.status,
      entityCount,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Internal server error" },
      { status: 500 }
    );
  } finally {
    await session.close();
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  const { sessionId } = await params;
  try {
    await deleteSession(sessionId);
    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Internal server error" }, { status: 500 });
  }
}
