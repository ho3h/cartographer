"use client";

import { useState, useRef, useCallback } from "react";
import { useGraphStore } from "@/stores/graph-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useDebugStore, type ClientDebugLog } from "@/stores/debug-store";
import type { GraphDelta } from "@/lib/interview/types";

const MAX_QUEUE_DEPTH = 10;
const DEFAULT_MIN_CHUNK_LENGTH = 30; // Don't send chunks shorter than this on explicit flush
const DEFAULT_MAX_BUFFER_HOLD_MS = 5000; // Force-flush buffer after this much silence

// Adaptive auto-flush: the pipeline decides when to submit based on
// buffer size and extraction back-pressure, not external gap signals.
const DEFAULT_FLUSH_BASE_CHARS = 200; // ~3-4 sentences — flush when queue is empty
const DEFAULT_FLUSH_BACKOFF_PER_QUEUED = 150; // batch more per queued item (back-pressure)
const DEFAULT_FLUSH_MAX_CHARS = 800; // hard cap — always flush at this size

interface FlushProfile {
  minChunkLength: number;
  maxBufferHoldMs: number;
  flushBaseChars: number;
  flushBackoffPerQueued: number;
  flushMaxChars: number;
  realtimePerSentence: boolean;
}

const DEFAULT_FLUSH_PROFILE: FlushProfile = {
  minChunkLength: DEFAULT_MIN_CHUNK_LENGTH,
  maxBufferHoldMs: DEFAULT_MAX_BUFFER_HOLD_MS,
  flushBaseChars: DEFAULT_FLUSH_BASE_CHARS,
  flushBackoffPerQueued: DEFAULT_FLUSH_BACKOFF_PER_QUEUED,
  flushMaxChars: DEFAULT_FLUSH_MAX_CHARS,
  realtimePerSentence: false,
};

const FAST_FLASH_PROFILE: FlushProfile = {
  // Flash-Lite is fast enough to benefit from denser writes.
  minChunkLength: 16,
  maxBufferHoldMs: 1800,
  flushBaseChars: 110,
  flushBackoffPerQueued: 80,
  flushMaxChars: 420,
  realtimePerSentence: true,
};

function getFlushProfile(
  provider: string | undefined,
  model: string | undefined
): FlushProfile {
  const normalizedModel = (model || "").toLowerCase();
  const isGeminiFlash =
    provider === "gemini" &&
    (normalizedModel.includes("flash-lite") || normalizedModel.includes("flash"));

  return isGeminiFlash ? FAST_FLASH_PROFILE : DEFAULT_FLUSH_PROFILE;
}

interface ChunkQueueItem {
  text: string;
  index: number;
  recentChunks: string[];
}

export interface MonologuePipelineState {
  isActive: boolean;
  chunkCount: number;
  totalEntities: number;
  totalRelationships: number;
  isExtracting: boolean;
  isConsolidating: boolean;
  error: string | null;
}

export function useMonologuePipeline(sessionId: string | null) {
  const [isActive, setIsActive] = useState(false);
  const [chunkCount, setChunkCount] = useState(0);
  const [totalEntities, setTotalEntities] = useState(0);
  const [totalRelationships, setTotalRelationships] = useState(0);
  const [isExtracting, setIsExtracting] = useState(false);
  const [isConsolidating, setIsConsolidating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const queueRef = useRef<ChunkQueueItem[]>([]);
  const processingRef = useRef(false);
  const chunkIndexRef = useRef(0);
  const rollingContextRef = useRef("");
  const sentenceBufferRef = useRef("");
  const recentChunksRef = useRef<string[]>([]);
  const activeRef = useRef(false);
  const stoppingRef = useRef(false);
  const bufferTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Use a ref for sessionId to avoid stale closures in callbacks scheduled
  // via setTimeout (e.g. recording replay's playSegments chain).
  const sessionIdRef = useRef(sessionId);
  sessionIdRef.current = sessionId;

  const mergeGraphDelta = useGraphStore((s) => s.mergeGraphDelta);

  const buildRollingContext = useCallback((delta: GraphDelta) => {
    const newEntries = delta.newNodes
      .map((n) => `${n.name} (${n.type})`)
      .join(", ");
    const newRels = delta.newEdges
      .map((e) => `${e.source} -[${e.type}]-> ${e.target}`)
      .join(", ");
    const additions = [newEntries, newRels].filter(Boolean).join("; ");
    if (additions) {
      rollingContextRef.current = rollingContextRef.current
        ? `${rollingContextRef.current}; ${additions}`
        : additions;
    }
  }, []);

  const processQueue = useCallback(async () => {
    if (processingRef.current || queueRef.current.length === 0) return;
    processingRef.current = true;
    setIsExtracting(true);

    while (queueRef.current.length > 0) {
      const item = queueRef.current.shift()!;
      const currentSessionId = sessionIdRef.current;

      if (!currentSessionId) {
        console.error("[Pipeline] no sessionId available, skipping chunk");
        continue;
      }

      try {
        const { config, debugMode } = useSettingsStore.getState();
        const res = await fetch("/api/voice/extract", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId: currentSessionId,
            chunk: item.text,
            recentChunks: item.recentChunks,
            rollingContext: rollingContextRef.current,
            chunkIndex: item.index,
            llmConfig: config,
            debugMode,
          }),
        });

        if (!res.ok) {
          const errData = await res.json().catch(() => ({ error: "Unknown error" }));
          console.error("[Pipeline] Chunk extraction failed:", errData.error);
          setError(`Extraction failed: ${errData.error}`);
          continue;
        }

        const { delta, debugLogs } = (await res.json()) as {
          delta: GraphDelta;
          debugLogs?: ClientDebugLog[];
        };

        if (debugLogs && debugLogs.length > 0) {
          useDebugStore.getState().addLogs(debugLogs);
        }

        if (delta.newNodes.length > 0 || delta.newEdges.length > 0) {
          mergeGraphDelta(delta);
          buildRollingContext(delta);
          setTotalEntities((prev) => prev + delta.newNodes.length);
          setTotalRelationships((prev) => prev + delta.newEdges.length);
        }

        setChunkCount((prev) => prev + 1);
        setError(null);
      } catch (err) {
        console.error("[Pipeline] Chunk extraction error:", err);
        setError(`Network error during extraction`);
      }
    }

    processingRef.current = false;
    setIsExtracting(false);
  }, [mergeGraphDelta, buildRollingContext]);

  const submitChunk = useCallback(
    (text: string) => {
      if (!text.trim() || !activeRef.current) return;

      const index = chunkIndexRef.current++;
      const trimmed = text.trim();
      if (!trimmed) return;
      const recentChunks = recentChunksRef.current.slice(-3);
      const item: ChunkQueueItem = { text: trimmed, index, recentChunks };
      recentChunksRef.current = [...recentChunksRef.current, trimmed].slice(-3);

      // If queue is too deep, merge oldest items
      if (queueRef.current.length >= MAX_QUEUE_DEPTH) {
        const oldest = queueRef.current.shift()!;
        const secondOldest = queueRef.current.shift();
        const mergedText = secondOldest
          ? `${oldest.text} ${secondOldest.text}`
          : oldest.text;
        queueRef.current.unshift({
          text: mergedText,
          index: oldest.index,
          recentChunks: oldest.recentChunks,
        });
      }

      queueRef.current.push(item);
      processQueue();
    },
    [processQueue]
  );

  /**
   * Feed a finalized sentence into the buffer.
   *
   * Auto-flushes when the buffer reaches an adaptive threshold based on
   * extraction back-pressure: small frequent chunks when the LLM is keeping
   * up (queue empty), larger batches when it falls behind (queue deep).
   * This replaces external gap-detection — the pipeline regulates itself.
   */
  const addSentence = useCallback((sentence: string) => {
    const trimmed = sentence.trim();
    if (!trimmed) return;
    const { config } = useSettingsStore.getState();
    const flushProfile = getFlushProfile(config.provider, config.model);

    if (flushProfile.realtimePerSentence) {
      // Realtime mode: push each finalized sentence as its own chunk.
      if (bufferTimerRef.current) {
        clearTimeout(bufferTimerRef.current);
        bufferTimerRef.current = null;
      }
      submitChunk(trimmed);
      return;
    }

    sentenceBufferRef.current += (sentenceBufferRef.current ? " " : "") + sentence;

    const bufferLen = sentenceBufferRef.current.length;
    const queueDepth = queueRef.current.length + (processingRef.current ? 1 : 0);
    const threshold = Math.min(
      flushProfile.flushBaseChars + queueDepth * flushProfile.flushBackoffPerQueued,
      flushProfile.flushMaxChars
    );

    if (bufferLen >= threshold) {
      // Cancel any pending hold timer — we're flushing now
      if (bufferTimerRef.current) {
        clearTimeout(bufferTimerRef.current);
        bufferTimerRef.current = null;
      }
      const text = sentenceBufferRef.current.trim();
      sentenceBufferRef.current = "";
      submitChunk(text);
    }
  }, [submitChunk]);

  /**
   * Explicit flush — called on silence gaps (live speech) or stop.
   * Respects MIN_CHUNK_LENGTH for tiny fragments unless forced.
   */
  const flushBuffer = useCallback((force?: boolean) => {
    const buffered = sentenceBufferRef.current.trim();
    if (!buffered) return;
    const { config } = useSettingsStore.getState();
    const flushProfile = getFlushProfile(config.provider, config.model);

    if (bufferTimerRef.current) {
      clearTimeout(bufferTimerRef.current);
      bufferTimerRef.current = null;
    }

    if (!force && buffered.length < flushProfile.minChunkLength) {
      // Hold short fragments — set a safety timer to force-flush on silence
      bufferTimerRef.current = setTimeout(() => {
        bufferTimerRef.current = null;
        const held = sentenceBufferRef.current.trim();
        if (held && activeRef.current) {
          sentenceBufferRef.current = "";
          submitChunk(held);
        }
      }, flushProfile.maxBufferHoldMs);
      return;
    }
    sentenceBufferRef.current = "";
    submitChunk(buffered);
  }, [submitChunk]);

  const start = useCallback(() => {
    setIsActive(true);
    activeRef.current = true;
    stoppingRef.current = false;
    setChunkCount(0);
    setTotalEntities(0);
    setTotalRelationships(0);
    setError(null);
    chunkIndexRef.current = 0;
    rollingContextRef.current = "";
    sentenceBufferRef.current = "";
    queueRef.current = [];
    recentChunksRef.current = [];
    if (bufferTimerRef.current) {
      clearTimeout(bufferTimerRef.current);
      bufferTimerRef.current = null;
    }
  }, []);

  const stop = useCallback(async (options?: { discardPending?: boolean }) => {
    if (stoppingRef.current) return;
    stoppingRef.current = true;
    activeRef.current = false;

    if (bufferTimerRef.current) {
      clearTimeout(bufferTimerRef.current);
      bufferTimerRef.current = null;
    }

    if (options?.discardPending) {
      // Hard stop: drop buffered/queued work and skip consolidation.
      sentenceBufferRef.current = "";
      queueRef.current = [];
      setIsExtracting(false);
      setIsConsolidating(false);
      setIsActive(false);
      stoppingRef.current = false;
      return;
    }

    // Flush any remaining buffer
    const remaining = sentenceBufferRef.current.trim();
    sentenceBufferRef.current = "";
    if (remaining) {
      const index = chunkIndexRef.current++;
      queueRef.current.push({
        text: remaining,
        index,
        recentChunks: recentChunksRef.current.slice(-3),
      });
    }

    // Wait for queue to drain
    if (queueRef.current.length > 0 && !processingRef.current) {
      await processQueue();
    }

    while (processingRef.current) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    // Consolidation pass
    const currentSessionId = sessionIdRef.current;
    if (currentSessionId && chunkIndexRef.current > 0) {
      setIsConsolidating(true);
      try {
        const { config, debugMode } = useSettingsStore.getState();
        const res = await fetch("/api/voice/extract", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId: currentSessionId,
            mode: "consolidation",
            llmConfig: config,
            debugMode,
          }),
        });
        if (res.ok) {
          const { delta, debugLogs } = (await res.json()) as {
            delta: GraphDelta;
            debugLogs?: ClientDebugLog[];
          };
          if (debugLogs && debugLogs.length > 0) {
            useDebugStore.getState().addLogs(debugLogs);
          }
          if (delta && (delta.newNodes.length > 0 || delta.newEdges.length > 0 || delta.updatedNodes.length > 0)) {
            mergeGraphDelta(delta);
          }
        }
      } catch (err) {
        console.error("Consolidation error:", err);
      } finally {
        setIsConsolidating(false);
      }
    }

    setIsActive(false);
    stoppingRef.current = false;
  }, [processQueue, mergeGraphDelta]);

  return {
    isActive,
    chunkCount,
    totalEntities,
    totalRelationships,
    isExtracting,
    isConsolidating,
    error,
    start,
    stop,
    addSentence,
    flushBuffer,
    submitChunk,
  };
}
