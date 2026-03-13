"use client";

import { useCallback } from "react";
import { useInterviewStore } from "@/stores/interview-store";
import { useGraphStore } from "@/stores/graph-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useDebugStore } from "@/stores/debug-store";
import type { BranchOption } from "@/types";

export function useInterviewChat() {
  const {
    sessionId,
    messages,
    isStreaming,
    pendingBranches,
    setSessionId,
    addMessage,
    appendToLastMessage,
    trimLastMessage,
    markLastMessageAsReflection,
    setStreaming,
    setPendingBranches,
    loadSession,
    reset,
  } = useInterviewStore();
  const { fetchGraph, mergeGraphDelta, setThinking } = useGraphStore();
  const { config, debugMode } = useSettingsStore();
  const { addLogs, addLog } = useDebugStore();

  const handleSend = useCallback(
    async (text: string) => {
      setPendingBranches(null);
    const currentSessionId = sessionId || crypto.randomUUID();
    if (!sessionId) {
      setSessionId(currentSessionId);
      await fetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: currentSessionId,
          title: "New Conversation",
        }),
      });

      // Fire off an async title generation
      fetch(`/api/sessions/${currentSessionId}/generate-title`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ llmConfig: config, text }),
      }).catch(console.error);
    }

      const userMessage = {
        id: crypto.randomUUID(),
        role: "user" as const,
        content: text,
        timestamp: Date.now(),
      };
      addMessage(userMessage);

      const assistantMessage = {
        id: crypto.randomUUID(),
        role: "assistant" as const,
        content: "",
        timestamp: Date.now(),
      };
      addMessage(assistantMessage);
      setStreaming(true);

      try {
        const history = messages.map((m) => ({
          role: m.role,
          content: m.content,
        }));

        const res = await fetch("/api/interview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId: currentSessionId,
            message: text,
            history,
            llmConfig: config,
            debugMode,
          }),
        });

        if (!res.ok) {
          const errorText = await res.text();
          appendToLastMessage(`Error: ${errorText}`);
          setStreaming(false);
          return;
        }

        const reader = res.body?.getReader();
        if (!reader) return;

        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          for (const line of lines) {
            if (!line.startsWith("data: ")) continue;
            const data = line.slice(6);
            if (data === "[DONE]") continue;

            try {
              const chunk = JSON.parse(data);
              if (chunk.type === "text") {
                appendToLastMessage(chunk.text);
              } else if (chunk.type === "thinking") {
                setThinking(true);
              } else if (chunk.type === "graph_delta") {
                mergeGraphDelta(chunk.delta);
                if (debugMode) {
                  addLog({
                    sessionId: currentSessionId,
                    level: "info",
                    category: "sse",
                    message: `Graph delta: +${chunk.delta.newNodes?.length ?? 0} nodes, +${chunk.delta.newEdges?.length ?? 0} edges`,
                    data: chunk.delta,
                  });
                }
              } else if (chunk.type === "extraction_complete") {
                setThinking(false);
                fetchGraph(currentSessionId);
                if (debugMode) {
                  addLog({
                    sessionId: currentSessionId,
                    level: "info",
                    category: "sse",
                    message: "Extraction complete — graph refreshed from Neo4j",
                  });
                }
              } else if (chunk.type === "reflection") {
                markLastMessageAsReflection();
              } else if (chunk.type === "branch_options") {
                setPendingBranches(chunk.options);
              } else if (chunk.type === "debug_logs") {
                addLogs(chunk.logs);
              } else if (chunk.type === "error") {
                appendToLastMessage(`\n\nError: ${chunk.message}`);
                if (debugMode) {
                  addLog({
                    sessionId: currentSessionId,
                    level: "error",
                    category: "sse",
                    message: `Server error: ${chunk.message}`,
                  });
                }
              }
            } catch {
              // Skip malformed chunks
            }
          }
        }
      } catch (err) {
        appendToLastMessage(`\n\nConnection error: ${err}`);
      } finally {
        trimLastMessage();
        setStreaming(false);
      }
    },
    [
      sessionId,
      messages,
      config,
      debugMode,
      setSessionId,
      addMessage,
      appendToLastMessage,
      trimLastMessage,
      markLastMessageAsReflection,
      setStreaming,
      setPendingBranches,
      fetchGraph,
      mergeGraphDelta,
      setThinking,
      addLogs,
      addLog,
    ]
  );

  const handleBranchSelect = useCallback(
    (option: BranchOption) => {
      setPendingBranches(null);
      handleSend(option.label);
    },
    [setPendingBranches, handleSend]
  );

  const handleSkip = useCallback(() => {
    handleSend("[skip]");
  }, [handleSend]);

  const handleSelectSession = useCallback(
    async (id: string) => {
      try {
        // Load messages and transcript in parallel
        const [msgsRes, transcriptRes] = await Promise.all([
          fetch(`/api/sessions/${id}/messages`),
          fetch(`/api/sessions/${id}/transcript`),
        ]);
        const msgs = msgsRes.ok ? await msgsRes.json() : [];
        const transcript = transcriptRes.ok ? await transcriptRes.json() : [];
        loadSession(id, msgs, Array.isArray(transcript) ? transcript : []);
        fetchGraph(id);
      } catch {
        // Silently fail
      }
    },
    [loadSession, fetchGraph]
  );

  const handleDeleteSession = useCallback(
    (id: string) => {
      if (sessionId === id) {
        reset();
        useGraphStore.getState().reset();
      }
    },
    [sessionId, reset]
  );

  const handleNewSession = useCallback(() => {
    reset();
    useGraphStore.getState().reset();
  }, [reset]);

  return {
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
  };
}
