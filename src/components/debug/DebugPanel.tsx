"use client";

import { useState, useEffect, useRef } from "react";
import { useDebugStore, type ClientDebugLog } from "@/stores/debug-store";
import { useInterviewStore } from "@/stores/interview-store";

const LEVEL_COLORS: Record<string, string> = {
  info: "text-blue-400",
  warn: "text-yellow-400",
  error: "text-red-400",
  debug: "text-zinc-500",
};

const CATEGORY_COLORS: Record<string, string> = {
  orchestrator: "text-purple-400",
  "neo4j-write": "text-green-400",
  extraction: "text-cyan-400",
  sse: "text-orange-400",
};

function LogEntry({ log }: { log: ClientDebugLog }) {
  const [expanded, setExpanded] = useState(false);
  const time = new Date(log.timestamp).toLocaleTimeString("en-US", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

  return (
    <div
      className="px-2 py-0.5 hover:bg-white/5 cursor-pointer font-mono text-[10px] leading-4"
      onClick={() => setExpanded(!expanded)}
    >
      <span className="text-zinc-600">{time}</span>{" "}
      <span className={LEVEL_COLORS[log.level] || "text-zinc-400"}>
        {log.level.toUpperCase().padEnd(5)}
      </span>{" "}
      <span className={CATEGORY_COLORS[log.category] || "text-zinc-500"}>
        [{log.category}]
      </span>{" "}
      <span className="text-zinc-300">{log.message}</span>
      {log.data && !expanded && (
        <span className="text-zinc-600 ml-1">...</span>
      )}
      {expanded && log.data && (
        <pre className="mt-1 ml-4 text-[9px] text-zinc-500 whitespace-pre-wrap break-all">
          {JSON.stringify(log.data, null, 2)}
        </pre>
      )}
    </div>
  );
}

export default function DebugPanel() {
  const { logs, clear } = useDebugStore();
  const sessionId = useInterviewStore((s) => s.sessionId);
  const [collapsed, setCollapsed] = useState(false);
  const [filter, setFilter] = useState<string>("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const [historicalLogs, setHistoricalLogs] = useState<ClientDebugLog[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Auto-scroll to bottom on new logs
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logs.length]);

  // Load historical logs from Neo4j when session changes
  useEffect(() => {
    if (!sessionId) {
      setHistoricalLogs([]);
      return;
    }
    setLoadingHistory(true);
    fetch(`/api/sessions/${sessionId}/debug-logs`)
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (Array.isArray(data)) {
          setHistoricalLogs(
            data.map((d: Record<string, unknown>) => ({
              id: d.id as string,
              sessionId: sessionId,
              timestamp: d.timestamp as number,
              level: d.level as ClientDebugLog["level"],
              category: d.category as string,
              message: d.message as string,
              data: d.data ? JSON.parse(d.data as string) : undefined,
            }))
          );
        }
      })
      .catch(() => setHistoricalLogs([]))
      .finally(() => setLoadingHistory(false));
  }, [sessionId]);

  // Deduplicate: real-time logs may duplicate historical logs loaded from Neo4j
  const seenIds = new Set(logs.map((l) => l.id));
  const dedupedHistory = historicalLogs.filter((l) => !seenIds.has(l.id));
  const allLogs = [...dedupedHistory, ...logs];
  const filteredLogs = filter
    ? allLogs.filter(
        (l) =>
          l.category.includes(filter) ||
          l.message.toLowerCase().includes(filter.toLowerCase()) ||
          l.level.includes(filter)
      )
    : allLogs;

  const errorCount = allLogs.filter((l) => l.level === "error").length;
  const warnCount = allLogs.filter((l) => l.level === "warn").length;

  if (collapsed) {
    return (
      <div className="fixed bottom-2 right-2 z-50">
        <button
          onClick={() => setCollapsed(false)}
          className="rounded-lg bg-black/70 backdrop-blur-md border border-white/10 px-3 py-1.5 text-[10px] font-mono text-zinc-400 hover:text-zinc-200 transition-colors flex items-center gap-2"
        >
          <span>DEBUG</span>
          {errorCount > 0 && (
            <span className="text-red-400">{errorCount}E</span>
          )}
          {warnCount > 0 && (
            <span className="text-yellow-400">{warnCount}W</span>
          )}
          <span className="text-zinc-600">{allLogs.length} logs</span>
        </button>
      </div>
    );
  }

  return (
    <div className="fixed bottom-2 right-2 z-50 w-[560px] max-h-[400px] flex flex-col rounded-xl bg-black/85 backdrop-blur-md border border-white/10 overflow-hidden shadow-2xl">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-white/5 bg-white/5">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-mono font-bold text-zinc-300">
            DEBUG
          </span>
          {sessionId && (
            <span
              className="text-[9px] font-mono text-zinc-600 cursor-pointer hover:text-zinc-400 transition-colors"
              onClick={() => {
                navigator.clipboard.writeText(sessionId);
              }}
              title="Click to copy session ID"
            >
              {sessionId.slice(0, 8)}...
            </span>
          )}
          {errorCount > 0 && (
            <span className="text-[9px] text-red-400 font-mono">
              {errorCount} errors
            </span>
          )}
          {warnCount > 0 && (
            <span className="text-[9px] text-yellow-400 font-mono">
              {warnCount} warns
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter..."
            className="w-24 bg-transparent border border-white/10 rounded px-1.5 py-0.5 text-[9px] text-zinc-400 placeholder-zinc-700 outline-none focus:border-white/20"
          />
          <button
            onClick={clear}
            className="text-[9px] text-zinc-600 hover:text-zinc-400 px-1"
            title="Clear current session logs"
          >
            Clear
          </button>
          <button
            onClick={() => setCollapsed(true)}
            className="text-[9px] text-zinc-600 hover:text-zinc-400 px-1"
          >
            _
          </button>
        </div>
      </div>

      {/* Log entries */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto min-h-0 max-h-[350px]">
        {loadingHistory && (
          <div className="px-2 py-1 text-[9px] text-zinc-600 font-mono">
            Loading historical logs...
          </div>
        )}
        {filteredLogs.length === 0 && !loadingHistory && (
          <div className="px-2 py-4 text-[10px] text-zinc-600 font-mono text-center">
            No debug logs yet. Send a message to start logging.
          </div>
        )}
        {filteredLogs.map((log) => (
          <LogEntry key={log.id} log={log} />
        ))}
      </div>
    </div>
  );
}
