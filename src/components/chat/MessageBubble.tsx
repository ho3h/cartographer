"use client";

import type { Message } from "@/types";

interface MessageBubbleProps {
  message: Message;
  isStreaming?: boolean;
}

export default function MessageBubble({ message, isStreaming }: MessageBubbleProps) {
  const isUser = message.role === "user";
  const isReflection = message.isReflection;

  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
          isReflection
            ? "bg-zinc-800/50 text-zinc-300 border border-zinc-600 border-dashed"
            : isUser
              ? "bg-[var(--user-bubble)] text-zinc-100"
              : "bg-[var(--ai-bubble)] text-zinc-300"
        }`}
      >
        {isReflection && (
          <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-medium mb-1 block">
            Reflection
          </span>
        )}
        <p className="whitespace-pre-wrap">
          {message.content === "[skip]" ? (
            <span className="text-zinc-500 italic">Skipped</span>
          ) : (
            message.content
          )}
        </p>
        {isStreaming && message.content.length === 0 && (
          <span className="inline-block animate-pulse text-zinc-500">Thinking...</span>
        )}
        {isStreaming && message.content.length > 0 && (
          <span className="inline-block w-2 h-4 ml-0.5 bg-zinc-400 animate-pulse" />
        )}
      </div>
    </div>
  );
}
