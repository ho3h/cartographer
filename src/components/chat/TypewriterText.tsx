"use client";

import { useState, useEffect, useRef } from "react";

interface TypewriterTextProps {
  text: string;
  speed?: number;
  isStreaming?: boolean;
  onComplete?: () => void;
  className?: string;
}

export default function TypewriterText({
  text,
  speed = 30,
  isStreaming = false,
  onComplete,
  className = "",
}: TypewriterTextProps) {
  const [revealedLength, setRevealedLength] = useState(0);
  const prevTextRef = useRef("");
  const completedRef = useRef(false);

  // Reset when text is a completely new message (not just appended tokens)
  useEffect(() => {
    const prev = prevTextRef.current;
    if (text && !text.startsWith(prev.slice(0, Math.min(prev.length, 20)))) {
      // New message — reset typewriter
      setRevealedLength(0);
      completedRef.current = false;
    }
    prevTextRef.current = text;
  }, [text]);

  // Advance the reveal cursor
  useEffect(() => {
    if (revealedLength >= text.length) {
      if (!isStreaming && !completedRef.current && text.length > 0) {
        completedRef.current = true;
        onComplete?.();
      }
      return;
    }

    const timer = setInterval(() => {
      setRevealedLength((prev) => {
        const next = Math.min(prev + 1, text.length);
        return next;
      });
    }, speed);

    return () => clearInterval(timer);
  }, [revealedLength, text.length, speed, isStreaming, onComplete]);

  const showCursor = revealedLength < text.length || isStreaming;

  return (
    <span className={className}>
      <span className="whitespace-pre-wrap">{text.slice(0, revealedLength)}</span>
      {showCursor && (
        <span className="typewriter-cursor inline-block w-[2px] h-[1em] bg-white/70 ml-[1px] align-text-bottom" />
      )}
    </span>
  );
}
