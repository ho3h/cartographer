/**
 * Next.js instrumentation — runs once when the server starts.
 * Auto-provisions Neo4j via neo4j-local if no external instance is detected.
 */
export async function register() {
  // Only run on the server (not edge runtime)
  if (process.env.NEXT_RUNTIME === "nodejs" || !process.env.NEXT_RUNTIME) {
    const { ensureNeo4j, stopNeo4j } = await import("@/lib/neo4j/provisioner");
    const { setCredentials, verifyConnection } = await import("@/lib/neo4j/driver");

    try {
      const creds = await ensureNeo4j();
      setCredentials(creds);

      const connected = await verifyConnection();
      if (connected) {
        console.log("[cartographer] Neo4j connection verified.");
      } else {
        console.warn("[cartographer] Neo4j started but connection verification failed. Retrying in 3s...");
        await new Promise((r) => setTimeout(r, 3000));
        const retryOk = await verifyConnection();
        if (retryOk) {
          console.log("[cartographer] Neo4j connection verified on retry.");
        } else {
          console.error("[cartographer] Could not connect to Neo4j. Check your configuration.");
        }
      }
    } catch (err) {
      console.error("[cartographer] Failed to provision Neo4j:", err);
      console.error("[cartographer] Set NEO4J_URI, NEO4J_USER, NEO4J_PASSWORD env vars to use an external instance.");
    }

    // Graceful shutdown
    const shutdown = async () => {
      await stopNeo4j();
      process.exit(0);
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  }
}
