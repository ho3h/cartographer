"use client";

import { useEffect, useState } from "react";
import type { Session } from "@/types";

interface SessionListProps {
  onSelect: (sessionId: string) => void;
  onDelete: (sessionId: string) => void;
  currentSessionId: string | null;
}

function relativeTime(dateStr: string): string {
  const date = new Date(dateStr);
  const now = Date.now();
  const diffMs = now - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
}

export default function SessionList({
  onSelect,
  onDelete,
  currentSessionId,
}: SessionListProps) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState("");

  useEffect(() => {
    fetchSessions();
  }, []);

  const fetchSessions = async () => {
    try {
      const res = await fetch("/api/sessions");
      if (res.ok) {
        const data = await res.json();
        setSessions(data.sessions ?? []);
      }
    } catch {
      // Silently fail
    } finally {
      setIsLoading(false);
    }
  };

  const handleDelete = async (
    e: React.MouseEvent,
    sessionId: string
  ) => {
    e.stopPropagation();
    if (!confirm("Delete this session? This cannot be undone.")) return;

    try {
      const res = await fetch(`/api/sessions/${sessionId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setSessions((s) => s.filter((sess) => sess.id !== sessionId));
        onDelete(sessionId);
      }
    } catch {
      // Silently fail
    }
  };

  const filtered = search
    ? sessions.filter((s) =>
        s.title.toLowerCase().includes(search.toLowerCase())
      )
    : sessions;

  if (isLoading) {
    return (
      <div className="p-4 text-sm text-zinc-500">Loading sessions...</div>
    );
  }

  if (sessions.length === 0) {
    return (
      <div className="p-4 text-sm text-zinc-500">
        No previous sessions. Start a conversation to create one.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1 p-2">
      {/* Search */}
      <div className="px-1 pb-2">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search sessions..."
          className="w-full rounded bg-zinc-800 border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500"
        />
      </div>

      {filtered.map((session) => (
        <div
          key={session.id}
          role="button"
          tabIndex={0}
          onClick={() => onSelect(session.id)}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") onSelect(session.id); }}
          className={`text-left rounded-lg px-3 py-2.5 hover:bg-zinc-800 transition-colors group cursor-pointer ${
            session.id === currentSessionId
              ? "bg-zinc-800 border border-zinc-700"
              : ""
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="text-sm text-zinc-300 truncate">
                  {session.title || "Untitled"}
                </p>
                {session.status === "completed" && (
                  <span className="shrink-0 rounded px-1.5 py-0.5 text-[10px] bg-emerald-900/40 text-emerald-400 border border-emerald-800/50">
                    Done
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="text-xs text-zinc-600">
                  {session.createdAt ? relativeTime(session.createdAt) : ""}
                </span>
                {(session.entityCount != null && session.entityCount > 0) && (
                  <span className="text-[10px] text-zinc-600">
                    {session.entityCount} entities
                  </span>
                )}
                {(session.messageCount != null && session.messageCount > 0) && (
                  <span className="text-[10px] text-zinc-600">
                    {session.messageCount} msgs
                  </span>
                )}
              </div>
            </div>
            <button
              onClick={(e) => handleDelete(e, session.id)}
              className="text-xs text-zinc-700 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 mt-0.5"
              title="Delete session"
            >
              &times;
            </button>
          </div>
        </div>
      ))}

      {filtered.length === 0 && search && (
        <div className="px-3 py-2 text-xs text-zinc-600">
          No sessions match &ldquo;{search}&rdquo;
        </div>
      )}
    </div>
  );
}
