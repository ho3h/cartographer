import { Neo4jLocal } from "@johnymontana/neo4j-local";
import type { Neo4jCredentials } from "@johnymontana/neo4j-local";
import net from "node:net";

let instance: Neo4jLocal | null = null;
let credentials: Neo4jCredentials | null = null;

/**
 * Check if a port is already in use (e.g. an external Neo4j instance).
 */
function isPortInUse(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(true));
    server.once("listening", () => {
      server.close();
      resolve(false);
    });
    server.listen(port, "127.0.0.1");
  });
}

/**
 * Ensure a Neo4j instance is available and return connection credentials.
 *
 * Strategy:
 * 1. If NEO4J_URI env var is set → use external instance (existing behavior)
 * 2. If bolt port 7687 is already occupied → assume external Neo4j, use defaults
 * 3. Otherwise → auto-provision via neo4j-local
 */
export async function ensureNeo4j(): Promise<Neo4jCredentials> {
  // Already provisioned this process
  if (credentials) return credentials;

  // Manual / external mode
  if (process.env.NEO4J_URI) {
    credentials = {
      uri: process.env.NEO4J_URI,
      username: process.env.NEO4J_USER || "neo4j",
      password: process.env.NEO4J_PASSWORD || "password",
      httpUrl: `http://localhost:${process.env.NEO4J_HTTP_PORT || "7474"}`,
    };
    console.log(`[cartographer] Using external Neo4j at ${credentials.uri}`);
    return credentials;
  }

  // Check if something is already listening on bolt port
  const boltPort = 7687;
  const portOccupied = await isPortInUse(boltPort);

  if (portOccupied) {
    credentials = {
      uri: `bolt://localhost:${boltPort}`,
      username: process.env.NEO4J_USER || "neo4j",
      password: process.env.NEO4J_PASSWORD || "password",
      httpUrl: `http://localhost:${process.env.NEO4J_HTTP_PORT || "7474"}`,
    };
    console.log(
      `[cartographer] Port ${boltPort} in use — connecting to existing Neo4j at ${credentials.uri}`
    );
    return credentials;
  }

  // Auto-provision via neo4j-local
  console.log("[cartographer] No Neo4j detected — auto-provisioning via neo4j-local...");

  instance = new Neo4jLocal({
    instanceName: "cartographer",
    plugins: ["apoc"],
    verbose: false,
  });

  credentials = await instance.start((progress) => {
    if (progress.percentage % 10 === 0) {
      console.log(
        `[cartographer] Downloading Neo4j... ${progress.percentage}%`
      );
    }
  });

  console.log(`[cartographer] Neo4j running at ${credentials.uri}`);
  return credentials;
}

/**
 * Gracefully stop the auto-provisioned Neo4j instance (no-op if using external).
 */
export async function stopNeo4j(): Promise<void> {
  if (instance) {
    console.log("[cartographer] Stopping Neo4j...");
    await instance.stop();
    instance = null;
    credentials = null;
    console.log("[cartographer] Neo4j stopped.");
  }
}

/**
 * Returns true if we auto-provisioned (vs. using an external instance).
 */
export function isAutoProvisioned(): boolean {
  return instance !== null;
}
