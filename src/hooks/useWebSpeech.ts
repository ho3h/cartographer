"use client";

import { useState, useRef, useCallback, useEffect } from "react";

// Browser type augmentation for Web Speech API
interface SpeechRecognitionEvent extends Event {
  results: SpeechRecognitionResultList;
  resultIndex: number;
}

interface SpeechRecognitionErrorEvent extends Event {
  error: string;
  message: string;
}

interface SpeechRecognitionInstance extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
}

export interface UseWebSpeechOptions {
  continuous?: boolean;
  interimResults?: boolean;
  language?: string;
  silenceTimeoutMs?: number;
  onFinalResult?: (text: string) => void;
  onSilence?: () => void;
}

export interface WebSpeechState {
  isSupported: boolean;
  isListening: boolean;
  interimTranscript: string;
  finalTranscript: string;
  error: string | null;
}

const ERROR_MESSAGES: Record<string, string> = {
  "not-allowed": "Microphone access denied. Check browser permissions.",
  "no-speech": "No speech detected. Try speaking louder.",
  network: "Speech recognition requires an internet connection.",
  "audio-capture": "No microphone found. Check your audio device.",
  aborted: "Speech recognition was stopped.",
  "service-not-allowed": "Speech recognition service not available.",
};

function getSpeechRecognitionConstructor(): (new () => SpeechRecognitionInstance) | null {
  if (typeof window === "undefined") return null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const w = window as any;
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function useWebSpeech(options: UseWebSpeechOptions = {}) {
  const {
    continuous = true,
    interimResults = true,
    language = "en-US",
    silenceTimeoutMs = 1500,
    onFinalResult,
    onSilence,
  } = options;

  const [isSupported] = useState(() => getSpeechRecognitionConstructor() !== null);
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [finalTranscript, setFinalTranscript] = useState("");
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const intentionalStopRef = useRef(false);
  const finalTranscriptRef = useRef("");

  // Keep refs in sync with latest callbacks
  const onFinalResultRef = useRef(onFinalResult);
  const onSilenceRef = useRef(onSilence);
  useEffect(() => { onFinalResultRef.current = onFinalResult; }, [onFinalResult]);
  useEffect(() => { onSilenceRef.current = onSilence; }, [onSilence]);

  const clearSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  const startSilenceTimer = useCallback(() => {
    clearSilenceTimer();
    silenceTimerRef.current = setTimeout(() => {
      onSilenceRef.current?.();
    }, silenceTimeoutMs);
  }, [silenceTimeoutMs, clearSilenceTimer]);

  const stop = useCallback(() => {
    intentionalStopRef.current = true;
    clearSilenceTimer();
    if (recognitionRef.current) {
      recognitionRef.current.stop();
    }
    setIsListening(false);
  }, [clearSilenceTimer]);

  const resetTranscript = useCallback(() => {
    setFinalTranscript("");
    setInterimTranscript("");
    finalTranscriptRef.current = "";
  }, []);

  const start = useCallback(async () => {
    const SpeechRecognition = getSpeechRecognitionConstructor();
    if (!SpeechRecognition) {
      setError("Speech recognition is not supported in this browser. Use Chrome or Edge.");
      return;
    }
    if (typeof window !== "undefined" && !window.isSecureContext) {
      setError("Microphone access requires HTTPS (or localhost).");
      return;
    }
    if (typeof navigator !== "undefined" && !navigator.mediaDevices?.getUserMedia) {
      setError("Microphone API is unavailable in this browser.");
      return;
    }

    // Clean up any existing instance
    if (recognitionRef.current) {
      intentionalStopRef.current = true;
      recognitionRef.current.abort();
    }

    setError(null);
    intentionalStopRef.current = false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
    } catch {
      setError("Microphone access denied. Check browser permissions.");
      setIsListening(false);
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = continuous;
    recognition.interimResults = interimResults;
    recognition.lang = language;

    recognition.onstart = () => {
      setIsListening(true);
    };

    recognition.onresult = (event: SpeechRecognitionEvent) => {
      let interim = "";
      let newFinal = "";

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = result[0].transcript;

        if (result.isFinal) {
          newFinal += transcript;
        } else {
          interim += transcript;
        }
      }

      if (newFinal) {
        finalTranscriptRef.current += newFinal;
        setFinalTranscript(finalTranscriptRef.current);
        onFinalResultRef.current?.(newFinal.trim());
      }

      setInterimTranscript(interim);

      // Reset silence timer on any speech activity
      startSilenceTimer();
    };

    recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
      const message = ERROR_MESSAGES[event.error] || `Speech recognition error: ${event.error}`;
      // "no-speech" and "aborted" are transient — don't surface as persistent errors
      if (event.error === "no-speech" || event.error === "aborted") {
        return;
      }
      setError(message);
      setIsListening(false);
    };

    recognition.onend = () => {
      // Chrome kills recognition after ~60s of continuous listening.
      // Auto-restart if the user hasn't explicitly stopped.
      if (!intentionalStopRef.current && continuous) {
        try {
          recognition.start();
          return;
        } catch {
          // If restart fails, just stop cleanly
        }
      }
      setIsListening(false);
      clearSilenceTimer();
    };

    recognitionRef.current = recognition;

    try {
      recognition.start();
    } catch (err) {
      setError("Failed to start speech recognition. Check microphone permissions.");
      setIsListening(false);
    }
  }, [continuous, interimResults, language, startSilenceTimer, clearSilenceTimer]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      intentionalStopRef.current = true;
      clearSilenceTimer();
      if (recognitionRef.current) {
        recognitionRef.current.abort();
      }
    };
  }, [clearSilenceTimer]);

  return {
    isSupported,
    isListening,
    interimTranscript,
    finalTranscript,
    error,
    start,
    stop,
    resetTranscript,
  };
}
