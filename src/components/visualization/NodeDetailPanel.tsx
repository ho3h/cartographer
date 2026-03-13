"use client";

import { useMemo, useState, useCallback } from "react";
import { useGraphStore } from "@/stores/graph-store";
import type { GraphNode, GraphEdge } from "@/types";

const SENTIMENT_COLORS: Record<string, string> = {
  frustrated: "#cc4444",
  anxious: "#cc7733",
  neutral: "#888888",
  excited: "#4488cc",
  proud: "#8855aa",
  conflicted: "#ccaa33",
  resigned: "#666666",
  curious: "#44aa88",
};

function formatRelType(type: string): string {
  return type
    .split("_")
    .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
    .join(" ");
}

const PencilIcon = ({ size = 12 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
    <path d="m15 5 4 4" />
  </svg>
);

function InlineEdit({
  value,
  onSave,
  className = "",
}: {
  value: string;
  onSave: (v: string) => void;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);

  const commit = useCallback(() => {
    const trimmed = draft.trim();
    if (trimmed && trimmed !== value) onSave(trimmed);
    setEditing(false);
  }, [draft, value, onSave]);

  if (editing) {
    return (
      <input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") { setDraft(value); setEditing(false); }
        }}
        className={`bg-white/5 border border-white/20 rounded px-1.5 py-0.5 outline-none focus:border-white/40 ${className}`}
      />
    );
  }

  return (
    <span
      className={`group/edit cursor-pointer inline-flex items-center gap-1 ${className}`}
      onClick={() => { setDraft(value); setEditing(true); }}
      title="Click to edit"
    >
      <span className="truncate">{value}</span>
      <span className="opacity-0 group-hover/edit:opacity-50 transition-opacity flex-shrink-0">
        <PencilIcon />
      </span>
    </span>
  );
}

export default function NodeDetailPanel({
  node,
  edges,
  nodes,
  onClose,
}: {
  node: GraphNode;
  edges: GraphEdge[];
  nodes: GraphNode[];
  onClose: () => void;
}) {
  const updateNodeName = useGraphStore((s) => s.updateNodeName);
  const updateEdgeType = useGraphStore((s) => s.updateEdgeType);

  const relatedEdges = useMemo(() => {
    return edges.filter((e) => e.source === node.id || e.target === node.id);
  }, [edges, node.id]);

  const nodeMap = useMemo(() => {
    const map = new Map<string, GraphNode>();
    for (const n of nodes) map.set(n.id, n);
    return map;
  }, [nodes]);

  const handleRenameNode = useCallback(
    (newName: string) => updateNodeName(node.id, newName),
    [node.id, updateNodeName]
  );

  return (
    <div className="absolute top-12 right-3 w-80 max-h-[60vh] overflow-y-auto rounded-xl bg-black/85 border border-white/10 backdrop-blur-sm shadow-2xl z-50">
      {/* Header */}
      <div className="flex items-start justify-between p-4 border-b border-white/5">
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-semibold text-zinc-100">
            <InlineEdit value={node.name} onSave={handleRenameNode} />
          </h3>
          <span className="text-[11px] text-zinc-500 uppercase tracking-wider">
            {node.type}
          </span>
        </div>
        <button
          onClick={onClose}
          className="ml-2 text-zinc-500 hover:text-zinc-300 transition-colors text-lg leading-none"
        >
          &times;
        </button>
      </div>

      {/* Body */}
      <div className="p-4 space-y-3">
        {/* Description */}
        {node.description && (
          <p className="text-xs text-zinc-400 leading-relaxed">
            {node.description}
          </p>
        )}

        {/* Sentiment */}
        {node.sentiment && node.sentiment !== "neutral" && (
          <div className="flex items-center gap-2">
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: SENTIMENT_COLORS[node.sentiment] || "#888" }}
            />
            <span className="text-[11px] text-zinc-500 capitalize">
              {node.sentiment}
              {node.sentimentIntensity != null && (
                <span className="text-zinc-600 ml-1">
                  ({Math.round(node.sentimentIntensity * 100)}%)
                </span>
              )}
            </span>
            {node.sentimentSignal && (
              <span className="text-[11px] text-zinc-600 italic truncate">
                — {node.sentimentSignal}
              </span>
            )}
          </div>
        )}

        {/* Relationships */}
        {relatedEdges.length > 0 && (
          <div>
            <h4 className="text-[11px] text-zinc-500 uppercase tracking-wider mb-1.5">
              Relationships
            </h4>
            <div className="space-y-1.5">
              {relatedEdges.map((edge, i) => {
                const isSource = edge.source === node.id;
                const otherName = isSource ? edge.target : edge.source;
                const otherNode = nodeMap.get(otherName);
                return (
                  <div
                    key={i}
                    className="rounded-lg bg-white/3 border border-white/5 px-2.5 py-1.5"
                  >
                    <div className="text-[11px] text-zinc-300">
                      {isSource ? (
                        <>
                          <InlineEdit
                            value={formatRelType(edge.type)}
                            onSave={(v) => updateEdgeType(edge.source, edge.target, edge.type, v)}
                            className="text-zinc-500"
                          />
                          {" → "}
                          <span className="font-medium">{otherName}</span>
                        </>
                      ) : (
                        <>
                          <span className="font-medium">{otherName}</span>
                          {" → "}
                          <InlineEdit
                            value={formatRelType(edge.type)}
                            onSave={(v) => updateEdgeType(edge.source, edge.target, edge.type, v)}
                            className="text-zinc-500"
                          />
                        </>
                      )}
                      {otherNode?.type && (
                        <span className="text-zinc-600 ml-1">({otherNode.type})</span>
                      )}
                    </div>
                    {edge.description && (
                      <p className="text-[10px] text-zinc-500 mt-0.5 leading-relaxed">
                        {edge.description}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
