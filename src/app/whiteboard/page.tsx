"use client";

import "@excalidraw/excalidraw/index.css";
import dynamic from "next/dynamic";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useGraphStore } from "@/stores/graph-store";
import { useInterviewStore } from "@/stores/interview-store";
import { useSettingsStore } from "@/stores/settings-store";
import { mapGraphToExcalidrawElements } from "@/lib/whiteboard/graph-to-excalidraw";
import ChatOverlay from "@/components/chat/ChatOverlay";

const Excalidraw = dynamic(
  async () => (await import("@excalidraw/excalidraw")).Excalidraw,
  { ssr: false }
);

export default function WhiteboardPage() {
  const router = useRouter();
  const whiteboardEnabled = useSettingsStore((s) => s.experimentalFlags.whiteboardMode);

  useEffect(() => {
    if (!whiteboardEnabled) {
      router.replace("/");
    }
  }, [whiteboardEnabled, router]);

  const storeSessionId = useInterviewStore((state) => state.sessionId);
  const setSessionId = useInterviewStore((state) => state.setSessionId);
  const [requestedSessionId, setRequestedSessionId] = useState<string | null>(
    null
  );
  const sessionId = requestedSessionId ?? storeSessionId;

  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  const isLoading = useGraphStore((state) => state.isLoading);
  const fetchGraph = useGraphStore((state) => state.fetchGraph);

  const [sceneElements, setSceneElements] = useState<readonly object[]>([]);
  const [excalidrawAPI, setExcalidrawAPI] = useState<any>(null);

  useEffect(() => {
    if (excalidrawAPI && sceneElements.length > 0) {
      excalidrawAPI.updateScene({ elements: sceneElements });
    }
  }, [sceneElements, excalidrawAPI]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sid = params.get("sid");
    setRequestedSessionId(sid);
    if (sid && sid !== storeSessionId) {
      setSessionId(sid);
    }
  }, [setSessionId, storeSessionId]);

  useEffect(() => {
    if (!sessionId) return;
    void fetchGraph(sessionId);
  }, [fetchGraph, sessionId]);

  const skeletons = useMemo(
    () => mapGraphToExcalidrawElements(nodes, edges),
    [nodes, edges]
  );

  useEffect(() => {
    let isCancelled = false;
    const convert = async () => {
      const { convertToExcalidrawElements } = await import("@excalidraw/excalidraw");
      const nextElements = convertToExcalidrawElements(skeletons as never, {
        regenerateIds: false,
      });
      if (!isCancelled) {
        setSceneElements(nextElements);
      }
    };
    void convert();
    return () => {
      isCancelled = true;
    };
  }, [skeletons]);

  return (
    <main className="h-screen w-screen relative bg-[#0b1220]">
      <div className="fixed top-4 right-4 z-20 flex items-center gap-2">
        {sessionId && (
          <span className="rounded-lg bg-black/30 backdrop-blur-md border border-white/10 px-3 py-2 text-[10px] font-mono text-zinc-400">
            {sessionId.slice(0, 8)}
          </span>
        )}
        {isLoading && (
          <span className="rounded-lg bg-black/30 backdrop-blur-md border border-white/10 px-3 py-2 text-[10px] text-zinc-500">
            syncing...
          </span>
        )}
        {!sessionId && (
          <span className="rounded-lg bg-black/30 backdrop-blur-md border border-white/10 px-3 py-2 text-[10px] text-zinc-500">
            start voice or Q&A to begin
          </span>
        )}
      </div>

      <Excalidraw
        excalidrawAPI={(api: any) => setExcalidrawAPI(api)}
        initialData={{
          elements: sceneElements as never,
          appState: {
            theme: "dark",
            viewModeEnabled: true,
            zenModeEnabled: true,
            viewBackgroundColor: "#0b1220",
          },
        }}
        viewModeEnabled
        zenModeEnabled
        UIOptions={{
          canvasActions: {
            clearCanvas: false,
            export: false,
            loadScene: false,
            saveToActiveFile: false,
            changeViewBackgroundColor: false,
            saveAsImage: false,
            toggleTheme: false,
          },
          tools: {
            image: false,
          },
        }}
      />
      <Suspense fallback={null}>
        <ChatOverlay />
      </Suspense>
    </main>
  );
}
