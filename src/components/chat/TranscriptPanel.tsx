"use client";

import { useEffect, useRef, useState } from "react";
import type { TranscriptEntry } from "@/lib/interview/types";

interface TranscriptPanelProps {
  entries: TranscriptEntry[];
  interimText?: string;
}

export function TranscriptPanel({ entries, interimText }: TranscriptPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const [autoScroll, setAutoScroll] = useState(true);

  // Auto-scroll to bottom when new entries arrive
  useEffect(() => {
    if (autoScroll && bottomRef.current) {
      bottomRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [entries.length, interimText, autoScroll]);

  // Detect manual scroll to pause auto-scroll
  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    setAutoScroll(atBottom);
  }

  if (entries.length === 0 && !interimText) return null;

  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      className="fixed left-0 top-0 bottom-0 w-56 z-10 overflow-y-auto pointer-events-auto select-text"
      style={{
        scrollbarWidth: "thin",
        scrollbarColor: "rgba(255,255,255,0.15) transparent",
      }}
    >
      <div className="flex flex-col justify-end min-h-full px-4 py-16 space-y-2">
        {entries.map((entry, index) => (
          <p
            key={`${entry.id}-${entry.timestamp}-${index}`}
            className="text-[11px] leading-relaxed text-white/60 font-mono"
          >
            {entry.text}
          </p>
        ))}

        {interimText && (
          <p className="text-[11px] leading-relaxed text-white/30 font-mono animate-pulse-subtle">
            {interimText}
          </p>
        )}

        <div ref={bottomRef} />
      </div>
    </div>
  );
}
