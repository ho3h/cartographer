/**
 * Structured debug logger for Cartographer sessions.
 *
 * Logs are collected in-memory per session and flushed to Neo4j
 * as CRT_DebugLog nodes when debug mode is enabled.
 */

export type LogLevel = "info" | "warn" | "error" | "debug";

export interface DebugLogEntry {
  id: string;
  sessionId: string;
  timestamp: number;
  level: LogLevel;
  category: string; // e.g. "orchestrator", "extraction", "neo4j", "sse"
  message: string;
  data?: Record<string, unknown>;
  durationMs?: number;
}

// In-memory buffer per session (server-side)
const sessionLogs = new Map<string, DebugLogEntry[]>();

let counter = 0;

function generateLogId(): string {
  return `log_${Date.now()}_${++counter}`;
}

/**
 * Create a scoped logger for a specific session and category.
 */
export function createSessionLogger(sessionId: string, category: string) {
  return {
    info: (message: string, data?: Record<string, unknown>) =>
      addLog(sessionId, "info", category, message, data),
    warn: (message: string, data?: Record<string, unknown>) =>
      addLog(sessionId, "warn", category, message, data),
    error: (message: string, data?: Record<string, unknown>) =>
      addLog(sessionId, "error", category, message, data),
    debug: (message: string, data?: Record<string, unknown>) =>
      addLog(sessionId, "debug", category, message, data),
    /** Time an async operation and log its duration */
    async time<T>(
      message: string,
      fn: () => Promise<T>,
      data?: Record<string, unknown>
    ): Promise<T> {
      const start = performance.now();
      try {
        const result = await fn();
        const durationMs = Math.round(performance.now() - start);
        addLog(sessionId, "info", category, message, {
          ...data,
          durationMs,
          status: "ok",
        });
        return result;
      } catch (err) {
        const durationMs = Math.round(performance.now() - start);
        addLog(sessionId, "error", category, `${message} — FAILED`, {
          ...data,
          durationMs,
          error: err instanceof Error ? err.message : String(err),
        });
        throw err;
      }
    },
  };
}

function addLog(
  sessionId: string,
  level: LogLevel,
  category: string,
  message: string,
  data?: Record<string, unknown>
) {
  const entry: DebugLogEntry = {
    id: generateLogId(),
    sessionId,
    timestamp: Date.now(),
    level,
    category,
    message,
    data,
  };

  if (!sessionLogs.has(sessionId)) {
    sessionLogs.set(sessionId, []);
  }
  sessionLogs.get(sessionId)!.push(entry);

  // Also emit to console with prefix for server-side visibility
  const prefix = `[CRT:${category}]`;
  if (level === "error") {
    console.error(prefix, message, data ?? "");
  } else if (level === "warn") {
    console.warn(prefix, message, data ?? "");
  } else {
    console.log(prefix, message, data ?? "");
  }
}

/**
 * Get all buffered logs for a session.
 */
export function getSessionLogs(sessionId: string): DebugLogEntry[] {
  return sessionLogs.get(sessionId) || [];
}

/**
 * Drain (get + clear) logs for a session.
 */
export function drainSessionLogs(sessionId: string): DebugLogEntry[] {
  const logs = sessionLogs.get(sessionId) || [];
  sessionLogs.delete(sessionId);
  return logs;
}

/**
 * Clear all buffered logs for a session.
 */
export function clearSessionLogs(sessionId: string): void {
  sessionLogs.delete(sessionId);
}
