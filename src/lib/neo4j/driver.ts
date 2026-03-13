import neo4j, { Driver } from "neo4j-driver";

let driver: Driver | null = null;
let injectedCredentials: { uri: string; username: string; password: string } | null = null;

/**
 * Inject credentials from the provisioner (called once at startup).
 * If not called, falls back to env vars / defaults (original behavior).
 */
export function setCredentials(creds: { uri: string; username: string; password: string }) {
  injectedCredentials = creds;
  // Reset driver so next getDriver() uses new credentials
  if (driver) {
    driver.close().catch(() => {});
    driver = null;
  }
}

export function getDriver(): Driver {
  if (!driver) {
    const uri = injectedCredentials?.uri || process.env.NEO4J_URI || "bolt://localhost:7687";
    const user = injectedCredentials?.username || process.env.NEO4J_USER || "neo4j";
    const password = injectedCredentials?.password || process.env.NEO4J_PASSWORD || "password";

    driver = neo4j.driver(uri, neo4j.auth.basic(user, password));
  }
  return driver;
}

export function getDatabase(): string | undefined {
  return process.env.NEO4J_DATABASE || undefined;
}

export async function verifyConnection(): Promise<boolean> {
  try {
    const d = getDriver();
    await d.verifyConnectivity();
    return true;
  } catch (err) {
    console.error("Neo4j connection failed:", err);
    return false;
  }
}
