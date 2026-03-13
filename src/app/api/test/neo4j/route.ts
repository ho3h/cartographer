import { NextResponse } from "next/server";
import { getDriver, getDatabase } from "@/lib/neo4j/driver";

export async function POST() {
  try {
    const driver = getDriver();
    const db = getDatabase();
    const session = db ? driver.session({ database: db }) : driver.session();

    try {
      const result = await session.run("RETURN 1 AS ok");
      const ok = result.records[0]?.get("ok");
      return NextResponse.json({
        connected: true,
        message: `Connected${db ? ` to database "${db}"` : ""}`,
        result: ok?.toNumber?.() ?? ok,
      });
    } finally {
      await session.close();
    }
  } catch (err) {
    return NextResponse.json(
      { connected: false, message: err instanceof Error ? err.message : "Internal server error" },
      { status: 500 }
    );
  }
}
