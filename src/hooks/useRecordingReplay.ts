"use client";

import { useState, useRef, useCallback } from "react";

interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}

export interface RecordingReplayState {
  isLoaded: boolean;
  isPlaying: boolean;
  progress: number; // 0-1
  totalSegments: number;
  currentSegment: number;
  error: string | null;
}

/**
 * Hook for replaying an audio recording or transcript file through the monologue pipeline.
 * Accepts audio files (transcribed via Whisper) or text files (split into sentences).
 * Feeds chunks into a provided callback with configurable pacing.
 *
 * The pipeline itself handles chunking decisions via adaptive auto-flush —
 * this hook just delivers sentences at a natural pace and signals gaps
 * (for audio files with real pauses). Text files have no natural gaps,
 * so the pipeline's auto-flush handles them entirely.
 */
/** Gap threshold in seconds — if next segment starts >GAP_THRESHOLD after current ends, signal a flush */
const GAP_THRESHOLD = 1.0;

export function useRecordingReplay(
  onChunk: (text: string, isGap: boolean) => void,
  onComplete?: () => void
) {
  const [isLoaded, setIsLoaded] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [totalSegments, setTotalSegments] = useState(0);
  const [currentSegment, setCurrentSegment] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [usedCachedTranscript, setUsedCachedTranscript] = useState(false);

  const segmentsRef = useRef<TranscriptSegment[]>([]);
  const playbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pausedRef = useRef(false);
  const speedRef = useRef(1);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  // Use refs for callbacks to avoid stale closures in setTimeout chains.
  const onChunkRef = useRef(onChunk);
  onChunkRef.current = onChunk;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  /**
   * Split plain text into sentence-like segments with synthetic timestamps.
   * No artificial gaps needed — the pipeline's adaptive auto-flush handles
   * chunking decisions based on buffer size and extraction back-pressure.
   */
  function textToSegments(text: string): TranscriptSegment[] {
    const sentences = text
      .split(/(?<=[.!?])\s+|(?<=\n)\s*/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    let time = 0;
    return sentences.map((sentence) => {
      const duration = Math.max(1, sentence.split(/\s+/).length * 0.3);
      const segment: TranscriptSegment = {
        start: time,
        end: time + duration,
        text: sentence,
      };
      time += duration;
      return segment;
    });
  }

  function cleanupAudio() {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
  }

  const loadFile = useCallback(async (file: File, openaiApiKey?: string): Promise<boolean> => {
    setError(null);
    setIsLoaded(false);
    setProgress(0);
    setCurrentSegment(0);
    setUsedCachedTranscript(false);
    cleanupAudio();

    try {
      const isAudio = file.type.startsWith("audio/") || !!file.name.match(/\.(mp3|wav|m4a|ogg|webm)$/i);

      if (isAudio) {
        const url = URL.createObjectURL(file);
        audioUrlRef.current = url;
        const audio = new Audio(url);
        audioRef.current = audio;

        await new Promise<void>((resolve, reject) => {
          audio.addEventListener("canplaythrough", () => resolve(), { once: true });
          audio.addEventListener("error", () => reject(new Error("Failed to load audio file")), { once: true });
        });

        setIsTranscribing(true);
        const formData = new FormData();
        formData.append("audio", file);
        if (openaiApiKey) {
          formData.append("apiKey", openaiApiKey);
        }

        const res = await fetch("/api/voice/transcribe", {
          method: "POST",
          body: formData,
        });

        if (!res.ok) {
          const errData = await res.json().catch(() => ({ error: "Transcription failed" }));
          throw new Error(errData.error);
        }

        const { segments, cacheHit } = (await res.json()) as {
          text: string;
          segments: TranscriptSegment[];
          cacheHit?: boolean;
        };

        segmentsRef.current = segments;
        setTotalSegments(segments.length);
        setUsedCachedTranscript(!!cacheHit);
      } else {
        const text = await file.text();
        const segments = textToSegments(text);
        segmentsRef.current = segments;
        setTotalSegments(segments.length);
        setUsedCachedTranscript(false);
      }

      setIsTranscribing(false);
      setIsLoaded(true);
      return true;
    } catch (err) {
      setIsTranscribing(false);
      setError(err instanceof Error ? err.message : "Failed to load file");
      cleanupAudio();
      return false;
    }
  }, []);

  /**
   * Play segments sequentially with timing based on segment timestamps.
   * Uses refs for onChunk/onComplete to always call the latest versions.
   */
  const playSegments = useCallback(
    (startIndex: number) => {
      const segments = segmentsRef.current;
      if (startIndex >= segments.length) {
        setIsPlaying(false);
        setProgress(1);
        if (audioRef.current) {
          audioRef.current.pause();
        }
        onCompleteRef.current?.();
        return;
      }

      if (pausedRef.current) return;

      const segment = segments[startIndex];
      setCurrentSegment(startIndex);
      setProgress(startIndex / segments.length);

      // Detect natural pauses (real gaps from audio transcription).
      // For text files these are always 0 — the pipeline's auto-flush handles chunking.
      const nextIndex = startIndex + 1;
      const hasGap =
        nextIndex >= segments.length ||
        (nextIndex < segments.length &&
          (segments[nextIndex].start - segment.end) >= GAP_THRESHOLD);

      onChunkRef.current(segment.text, hasGap);

      if (nextIndex < segments.length) {
        const delay =
          ((segments[nextIndex].start - segment.start) * 1000) / speedRef.current;
        playbackTimerRef.current = setTimeout(
          () => playSegments(nextIndex),
          Math.max(200, delay)
        );
      } else {
        playbackTimerRef.current = setTimeout(() => {
          setIsPlaying(false);
          setProgress(1);
          if (audioRef.current) {
            audioRef.current.pause();
          }
          onCompleteRef.current?.();
        }, 500);
      }
    },
    []
  );

  const play = useCallback(
    (speed: number = 1) => {
      if (segmentsRef.current.length === 0) return;
      speedRef.current = speed;
      pausedRef.current = false;
      setIsPlaying(true);

      if (audioRef.current) {
        audioRef.current.playbackRate = speed;
        audioRef.current.play().catch((err) => {
          console.warn("Audio playback failed:", err);
        });
      }

      playSegments(currentSegment);
    },
    [currentSegment, playSegments]
  );

  const pause = useCallback(() => {
    pausedRef.current = true;
    if (playbackTimerRef.current) {
      clearTimeout(playbackTimerRef.current);
      playbackTimerRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
    }
    setIsPlaying(false);
  }, []);

  const reset = useCallback(() => {
    pause();
    setCurrentSegment(0);
    setProgress(0);
    if (audioRef.current) {
      audioRef.current.currentTime = 0;
    }
  }, [pause]);

  return {
    isLoaded,
    isPlaying,
    isTranscribing,
    progress,
    totalSegments,
    currentSegment,
    error,
    usedCachedTranscript,
    loadFile,
    play,
    pause,
    reset,
  };
}
