"use client";

import { useState, useEffect, useCallback } from "react";
import { useInterviewStore } from "@/stores/interview-store";
import { useSettingsStore } from "@/stores/settings-store";

interface ThoughtCloudModalProps {
  onClose: () => void;
}

export default function ThoughtCloudModal({ onClose }: ThoughtCloudModalProps) {
  const sessionId = useInterviewStore((s) => s.sessionId);
  const llmConfig = useSettingsStore((s) => s.config);
  const [content, setContent] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const generate = useCallback(async () => {
    if (!sessionId) return;
    setLoading(true);
    setError(null);

    try {
      const res = await fetch(`/api/sessions/${sessionId}/thought-cloud`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ llmConfig }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to generate thought cloud");
      }

      const data = await res.json();
      setContent(data.thoughtCloud);
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setLoading(false);
    }
  }, [sessionId, llmConfig]);

  useEffect(() => {
    generate();
  }, [generate]);

  function handleCopy() {
    if (!content) return;
    navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function handleDownload() {
    if (!content) return;
    const blob = new Blob([content], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `thought-cloud-${sessionId}.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="relative w-full max-w-2xl max-h-[80vh] mx-4 rounded-lg bg-zinc-900 border border-zinc-700 shadow-2xl flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
          <h2 className="text-sm font-medium text-zinc-200">Thought Cloud</h2>
          <div className="flex items-center gap-2">
            {content && (
              <>
                <button
                  onClick={handleCopy}
                  className="rounded px-3 py-1 text-xs text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
                >
                  {copied ? "Copied" : "Copy"}
                </button>
                <button
                  onClick={handleDownload}
                  className="rounded px-3 py-1 text-xs text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
                >
                  Download
                </button>
                <button
                  onClick={generate}
                  disabled={loading}
                  className="rounded px-3 py-1 text-xs text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition-colors disabled:opacity-50"
                >
                  Regenerate
                </button>
              </>
            )}
            <button
              onClick={onClose}
              className="rounded px-2 py-1 text-xs text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
            >
              Close
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {loading && (
            <div className="flex items-center justify-center py-12">
              <div className="text-sm text-zinc-500 animate-pulse">
                Generating thought cloud...
              </div>
            </div>
          )}

          {error && (
            <div className="rounded bg-red-900/30 border border-red-800 px-4 py-3 text-sm text-red-300">
              {error}
            </div>
          )}

          {content && !loading && (
            <div className="prose prose-invert prose-sm max-w-none text-zinc-300 whitespace-pre-wrap">
              {content}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
