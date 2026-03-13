"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useInterviewChat } from "@/hooks/useInterviewChat";
import { useWebSpeech } from "@/hooks/useWebSpeech";
import { useMonologuePipeline } from "@/hooks/useMonologuePipeline";
import { useRecordingReplay } from "@/hooks/useRecordingReplay";
import { useSettingsStore } from "@/stores/settings-store";
import { useInterviewStore } from "@/stores/interview-store";
import { useGraphStore } from "@/stores/graph-store";
import { TranscriptPanel } from "./TranscriptPanel";
import MessageList from "./MessageList";
import BranchSelector from "./BranchSelector";
import SessionDrawer from "../sessions/SessionDrawer";
import DebugPanel from "../debug/DebugPanel";

const MicIcon = ({ size = 20 }: { size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
    <line x1="12" x2="12" y1="19" y2="22" />
  </svg>
);

const MenuIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="4" y1="6" x2="20" y2="6" />
    <line x1="4" y1="12" x2="20" y2="12" />
    <line x1="4" y1="18" x2="20" y2="18" />
  </svg>
);

const GearIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const ExpandIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M15 3h6v6" />
    <path d="M9 21H3v-6" />
    <path d="M21 3l-7 7" />
    <path d="M3 21l7-7" />
  </svg>
);

const ShrinkIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 14h6v6" />
    <path d="M20 10h-6V4" />
    <path d="M14 10l7-7" />
    <path d="M3 21l7-7" />
  </svg>
);

export default function ChatOverlay() {
  const {
    sessionId,
    messages,
    isStreaming,
    pendingBranches,
    handleSend,
    handleBranchSelect,
    handleSkip,
    handleSelectSession,
    handleDeleteSession,
    handleNewSession,
  } = useInterviewChat();

  const voiceConfig = useSettingsStore((s) => s.voiceConfig);
  const debugMode = useSettingsStore((s) => s.debugMode);
  const experimentalFlags = useSettingsStore((s) => s.experimentalFlags);
  const {
    transcript,
    interviewMode,
    addTranscriptEntry,
    setInterviewMode,
    setSessionId,
  } = useInterviewStore();
  const entityCount = useGraphStore((s) => s.nodes.length);
  const relationshipCount = useGraphStore((s) => s.edges.length);

  // Web Speech API
  const speech = useWebSpeech({
    continuous: true,
    silenceTimeoutMs: voiceConfig.silenceTimeoutMs,
    onFinalResult: (text) => {
      addTranscriptEntry({
        id: crypto.randomUUID(),
        text,
        timestamp: Date.now(),
        isFinal: true,
      });

      if (interviewMode === "monologue") {
        pipeline.addSentence(text);
      }
    },
    onSilence: () => {
      if (interviewMode === "monologue") {
        pipeline.flushBuffer();
      } else if (interviewMode === "qa") {
        // Ignore silence while assistant is still responding.
        if (isStreaming) return;
        // Q&A: send the accumulated speech as a message
        const finalText = speech.finalTranscript.trim();
        const fallbackInterim = speech.interimTranscript.trim();
        const messageText = finalText || fallbackInterim;
        if (messageText) {
          speech.stop();
          handleSend(messageText);
          speech.resetTranscript();
        }
      }
    },
  });

  // Monologue pipeline
  const pipeline = useMonologuePipeline(sessionId);

  /**
   * Save transcript entries to Neo4j for the current session.
   */
  const saveTranscript = useCallback(async () => {
    const entries = useInterviewStore.getState().transcript;
    const sid = useInterviewStore.getState().sessionId;
    if (!sid || entries.length === 0) return;
    try {
      await fetch(`/api/sessions/${sid}/transcript`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entries }),
      });
      
      // Generate a title based on the transcript
      const textToSummarize = entries.slice(0, 10).map(e => e.text).join(" ");
      if (textToSummarize) {
        fetch(`/api/sessions/${sid}/generate-title`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ 
            llmConfig: useSettingsStore.getState().config,
            text: textToSummarize
          }),
        }).catch(console.error);
      }
    } catch (err) {
      console.error("Failed to save transcript:", err);
    }
  }, []);

  // Recording replay — accumulate sentences, flush on silence gaps between segments
  const replay = useRecordingReplay(
    (chunkText, isGap) => {
      addTranscriptEntry({
        id: crypto.randomUUID(),
        text: chunkText,
        timestamp: Date.now(),
        isFinal: true,
      });
      pipeline.addSentence(chunkText);
      // Only flush on natural pauses (gaps between segments) — lets the pipeline
      // accumulate multiple sentences into bigger, more meaningful chunks
      if (isGap) {
        pipeline.flushBuffer();
      }
    },
    async () => {
      // Replay complete — flush any remaining buffer then stop
      pipeline.flushBuffer(true);
      await pipeline.stop();
      await saveTranscript();
      setInterviewMode(null);
    }
  );

  // Keep a stable ref to speech so effects don't re-run on every render
  // (useWebSpeech returns a new object literal each render).
  const speechRef = useRef(speech);
  speechRef.current = speech;

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const wasStreamingRef = useRef(false);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const buildMainHref = useCallback(
    (view: "map" | "space") => {
      const params = new URLSearchParams(searchParams.toString());
      if (view === "space") {
        params.set("view", "space");
      } else {
        params.delete("view");
      }
      const sid = sessionId || params.get("sid");
      if (sid) {
        params.set("sid", sid);
      }
      const query = params.toString();
      return query ? `/?${query}` : "/";
    },
    [searchParams, sessionId]
  );

  const whiteboardHref = (() => {
    const params = new URLSearchParams(searchParams.toString());
    const sid = sessionId || params.get("sid");
    if (sid) params.set("sid", sid);
    params.delete("view");
    const query = params.toString();
    return query ? `/whiteboard?${query}` : "/whiteboard";
  })();

  const currentMainView = searchParams.get("view") === "space" ? "space" : "map";
  const isWhiteboardRoute = pathname === "/whiteboard";

  const navClass = (active: boolean) =>
    `rounded-lg bg-black/30 backdrop-blur-md border px-3 py-2 transition-colors text-sm ${
      active
        ? "border-white/30 text-zinc-100"
        : "border-white/10 text-zinc-400 hover:text-zinc-200"
    }`;

  const syncSidInUrl = useCallback(
    (nextSid: string | null) => {
      const params = new URLSearchParams(searchParams.toString());
      if (nextSid) {
        params.set("sid", nextSid);
      } else {
        params.delete("sid");
      }
      const query = params.toString();
      const nextPath = query ? `${pathname}?${query}` : pathname;
      router.replace(nextPath);
    },
    [pathname, router, searchParams]
  );

  const handleSelectSessionAndSync = useCallback(
    async (id: string) => {
      syncSidInUrl(id);
      await handleSelectSession(id);
    },
    [handleSelectSession, syncSidInUrl]
  );

  const handleNewSessionAndSync = useCallback(() => {
    handleNewSession();
    syncSidInUrl(null);
  }, [handleNewSession, syncSidInUrl]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      await document.documentElement.requestFullscreen();
    } catch (err) {
      console.warn("Fullscreen toggle failed:", err);
    }
  }, []);

  // Defer browser-only checks until after hydration to avoid mismatch
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    onFullscreenChange();
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  // Q&A mode: auto-start mic after LLM finishes responding.
  // Uses speechRef instead of speech in deps to avoid the timer being
  // cleared on every render (speech is a new object each render).
  useEffect(() => {
    if (isStreaming) {
      wasStreamingRef.current = true;
    } else if (wasStreamingRef.current && interviewMode === "qa") {
      wasStreamingRef.current = false;
      // Small delay so the user hears the transition
      const timer = setTimeout(() => {
        const s = speechRef.current;
        if (s.isSupported && !s.isListening) {
          s.resetTranscript();
          s.start();
        }
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [isStreaming, interviewMode]);

  // Q&A mode: don't keep mic hot while assistant is streaming a response.
  useEffect(() => {
    if (interviewMode === "qa" && isStreaming && speechRef.current.isListening) {
      speechRef.current.stop();
      speechRef.current.resetTranscript();
    }
  }, [interviewMode, isStreaming]);

  const handleStartMonologue = useCallback(async () => {
    const currentSessionId = sessionId || crypto.randomUUID();
    if (!sessionId) {
      setSessionId(currentSessionId);
      await fetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: currentSessionId,
          title: "Voice monologue",
        }),
      });
    }

    setInterviewMode("monologue");
    pipeline.start();
    if (speech.isSupported) {
      speech.start();
    }
  }, [sessionId, setSessionId, setInterviewMode, pipeline, speech]);

  const handleStartQA = useCallback(async () => {
    const currentSessionId = sessionId || crypto.randomUUID();
    if (!sessionId) {
      setSessionId(currentSessionId);
      await fetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: currentSessionId,
          title: "Voice Q&A",
        }),
      });
    }

    setInterviewMode("qa");
    // Start listening immediately so Q&A mode feels instant even if kickoff LLM
    // request is slow or fails.
    if (speech.isSupported && !speech.isListening) {
      speech.resetTranscript();
      speech.start();
    }

    // Prompt the assistant to begin the interview with the first question.
    void handleSend("Start the interview by asking me one focused question.")
      .catch((err) => {
        console.error("Failed to start Q&A kickoff message:", err);
      });
  }, [sessionId, setSessionId, setInterviewMode, handleSend, speech]);

  const handleStopMonologue = useCallback(async () => {
    // Exit voice mode immediately in the UI, then finish cleanup async.
    setInterviewMode(null);
    speech.stop();
    speech.resetTranscript();
    replay.pause();
    void (async () => {
      await pipeline.stop({ discardPending: true });
      await saveTranscript();
    })();
  }, [speech, replay, pipeline, setInterviewMode, saveTranscript]);

  const handleStopQA = useCallback(() => {
    setInterviewMode(null);
    speech.stop();
    speech.resetTranscript();
    replay.pause();
  }, [speech, setInterviewMode]);

  const handleLoadRecording = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;

      const currentSessionId = sessionId || crypto.randomUUID();
      if (!sessionId) {
        setSessionId(currentSessionId);
        await fetch("/api/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId: currentSessionId,
            title: `Recording: ${file.name.slice(0, 80)}`,
          }),
        });
      }

      setInterviewMode("monologue");
      pipeline.start();
      const loaded = await replay.loadFile(file);
      if (loaded) {
        replay.play(1);
      }
      if (fileInputRef.current) fileInputRef.current.value = "";
    },
    [sessionId, setSessionId, setInterviewMode, pipeline, replay]
  );

  // Top controls
  const iconBtnClass =
    "rounded-lg bg-black/30 backdrop-blur-md border border-white/10 p-2 text-zinc-400 hover:text-zinc-200 transition-colors";
  const topControls = (
    <div className="fixed top-4 left-4 z-20 flex items-center gap-1.5">
      <button
        onClick={() => setDrawerOpen(true)}
        className={iconBtnClass}
        title="Sessions"
      >
        <MenuIcon />
      </button>
      {experimentalFlags.mapMode && (
        <Link
          href={buildMainHref("map")}
          className={navClass(!isWhiteboardRoute && currentMainView === "map")}
          title="Map"
        >
          Map
        </Link>
      )}
      {(experimentalFlags.mapMode || experimentalFlags.whiteboardMode) && (
        <Link
          href={buildMainHref("space")}
          className={navClass(!isWhiteboardRoute && currentMainView === "space")}
          title="Space"
        >
          Space
        </Link>
      )}
      {experimentalFlags.whiteboardMode && (
        <Link
          href={whiteboardHref}
          className={navClass(isWhiteboardRoute)}
          title="Whiteboard"
        >
          Whiteboard
        </Link>
      )}
      <a
        href="/settings"
        className={iconBtnClass}
        title="Settings"
      >
        <GearIcon />
      </a>
      <button
        onClick={toggleFullscreen}
        className={`rounded-lg bg-black/30 backdrop-blur-md border p-2 transition-colors ${
          isFullscreen
            ? "border-white/30 text-zinc-200"
            : "border-white/10 text-zinc-400 hover:text-zinc-200"
        }`}
        title={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
      >
        {isFullscreen ? <ShrinkIcon /> : <ExpandIcon />}
      </button>
      {debugMode && sessionId && (
        <span
          className="rounded-lg bg-black/30 backdrop-blur-md border border-yellow-500/20 px-2 py-1.5 text-[10px] font-mono text-yellow-500/80 cursor-pointer hover:text-yellow-400 transition-colors"
          onClick={() => navigator.clipboard.writeText(sessionId)}
          title={`Session: ${sessionId}\nClick to copy`}
        >
          {sessionId.slice(0, 8)}
        </span>
      )}
    </div>
  );

  const debugPanel = debugMode ? <DebugPanel /> : null;

  const sessionDrawer = (
    <SessionDrawer
      isOpen={drawerOpen}
      onClose={() => setDrawerOpen(false)}
      onSelectSession={handleSelectSessionAndSync}
      onDeleteSession={handleDeleteSession}
      onNewSession={handleNewSessionAndSync}
      currentSessionId={sessionId}
    />
  );

  // Show transcript panel in voice modes OR when a past session has transcript entries
  const showTranscript =
    interviewMode === "monologue" ||
    interviewMode === "qa" ||
    (!interviewMode && transcript.length > 0);

  const transcriptPanel = showTranscript ? (
    <TranscriptPanel
      entries={transcript}
      interimText={speech.interimTranscript || undefined}
    />
  ) : null;

  // Hidden file input for recording replay
  const fileInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept="audio/*,.txt,.md"
      onChange={handleLoadRecording}
      className="hidden"
    />
  );

  // ======================================
  // MONOLOGUE MODE — minimal overlay
  // ======================================
  if (interviewMode === "monologue") {
    return (
      <>
        {sessionDrawer}
        {topControls}
        {fileInput}
        {transcriptPanel}

        <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-20">
          <div className="rounded-2xl bg-black/40 backdrop-blur-xl border border-white/10 px-6 py-4 flex items-center gap-5">
            {/* Mic indicator */}
            <div className="relative flex items-center justify-center">
              <div
                className={`w-10 h-10 rounded-full flex items-center justify-center transition-all duration-300 ${
                  speech.isListening
                    ? "bg-red-500/20 text-red-400"
                    : replay.isTranscribing
                    ? "bg-amber-500/15 text-amber-400 animate-pulse"
                    : replay.isPlaying
                    ? "bg-blue-500/15 text-blue-400"
                    : "bg-white/5 text-zinc-500"
                }`}
              >
                <MicIcon size={18} />
              </div>
              {speech.isListening && (
                <div className="absolute inset-0 rounded-full border-2 border-red-400/40 animate-pulse-ring" />
              )}
            </div>

            {/* Stats */}
            <div className="text-xs text-zinc-400 space-y-0.5">
              <div>
                {entityCount} entities, {relationshipCount} relationships
              </div>
              <div className="text-zinc-600">
                {replay.isTranscribing
                  ? "Transcribing audio..."
                  : replay.usedCachedTranscript
                  ? "Using cached transcript"
                  : pipeline.isExtracting
                  ? "Extracting..."
                  : pipeline.isConsolidating
                  ? "Consolidating..."
                  : replay.isPlaying
                  ? `Replaying... ${Math.round(replay.progress * 100)}%`
                  : speech.isListening
                  ? "Listening..."
                  : "Ready"}
              </div>
            </div>

            {/* Controls */}
            {replay.isPlaying && (
              <button
                onClick={() => replay.pause()}
                className="rounded-lg bg-white/5 px-3 py-1.5 text-xs text-zinc-400 hover:text-zinc-200 transition-colors"
              >
                Pause
              </button>
            )}
            <button
              onClick={handleStopMonologue}
              className="rounded-lg bg-red-500/10 border border-red-500/20 px-4 py-1.5 text-xs text-red-400 hover:bg-red-500/20 transition-colors"
            >
              Stop
            </button>
          </div>

          {/* Error */}
          {(speech.error || pipeline.error) && (
            <p className="text-xs text-red-400 mt-2 text-center">
              {speech.error || pipeline.error}
            </p>
          )}
        </div>
        {debugPanel}
      </>
    );
  }

  // ======================================
  // Q&A MODE — show active chat and controls
  // ======================================
  if (interviewMode === "qa") {
    return (
      <>
        {sessionDrawer}
        {topControls}
        {fileInput}
        {transcriptPanel}

        <div className="fixed right-4 bottom-4 z-20 w-[min(520px,calc(100vw-2rem))] h-[min(64vh,520px)] rounded-2xl bg-black/45 backdrop-blur-xl border border-white/10 overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs text-zinc-300 font-medium">Q&A mode</p>
              <p className="text-[10px] text-zinc-500">
                {isStreaming
                  ? "Thinking..."
                  : speech.isListening
                  ? "Listening..."
                  : "Waiting for your answer"}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {!speech.isListening && !isStreaming && (
                <button
                  onClick={() => {
                    speech.resetTranscript();
                    speech.start();
                  }}
                  className="rounded-lg bg-white/5 border border-white/10 px-2.5 py-1 text-[10px] text-zinc-400 hover:text-zinc-200 transition-colors"
                >
                  Start Listening
                </button>
              )}
              <button
                onClick={handleStopQA}
                className="rounded-lg bg-red-500/10 border border-red-500/20 px-2.5 py-1 text-[10px] text-red-400 hover:bg-red-500/20 transition-colors"
              >
                Stop
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 flex flex-col">
            <MessageList messages={messages} isStreaming={isStreaming} />
          </div>

          {speech.error && (
            <div className="px-4 py-2 border-t border-white/10">
              <p className="text-[11px] text-red-400">{speech.error}</p>
            </div>
          )}

          {pendingBranches && pendingBranches.length > 0 && (
            <div className="border-t border-white/10 p-3">
              <BranchSelector
                options={pendingBranches}
                onSelect={handleBranchSelect}
                disabled={isStreaming}
              />
              {!isStreaming && (
                <button
                  onClick={handleSkip}
                  className="mt-2 text-[10px] text-zinc-500 hover:text-zinc-300 transition-colors"
                >
                  Skip this question
                </button>
              )}
            </div>
          )}
        </div>
        {debugPanel}
      </>
    );
  }

  // ======================================
  // IDLE / PAST SESSION — voice-only start buttons
  // ======================================
  return (
    <>
      {sessionDrawer}
      {topControls}
      {fileInput}
      {transcriptPanel}

      <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-3">
        {/* Voice mode buttons (deferred until after hydration — Web Speech API is browser-only) */}
        {mounted && speech.isSupported && (
          <div className="flex items-center gap-2">
            <button
              onClick={handleStartMonologue}
              className="rounded-xl bg-black/40 backdrop-blur-xl border border-white/10 px-5 py-3 text-zinc-300 hover:text-white hover:bg-black/50 transition-all text-xs flex items-center gap-2"
            >
              <MicIcon size={14} />
              Let me talk
            </button>
            <button
              onClick={handleStartQA}
              className="rounded-xl bg-black/40 backdrop-blur-xl border border-white/10 px-5 py-3 text-zinc-300 hover:text-white hover:bg-black/50 transition-all text-xs flex items-center gap-2"
            >
              <MicIcon size={14} />
              Ask me questions
            </button>
          </div>
        )}

        {/* Load recording option */}
        <button
          onClick={() => fileInputRef.current?.click()}
          className="text-[10px] text-zinc-600 hover:text-zinc-400 transition-colors"
        >
          or load a recording
        </button>

        {/* Browser not supported notice (deferred like voice buttons to avoid hydration mismatch) */}
        {mounted && !speech.isSupported && (
          <p className="text-[10px] text-zinc-600">
            Voice requires Chrome or Edge
          </p>
        )}
      </div>
      {debugPanel}
    </>
  );
}
