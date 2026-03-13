"use client";

import { useEffect } from "react";
import { Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import VisualizationPanel from "@/components/visualization/VisualizationPanel";
import ChatOverlay from "@/components/chat/ChatOverlay";
import { useInterviewStore } from "@/stores/interview-store";
import { useGraphStore } from "@/stores/graph-store";
import { useSettingsStore } from "@/stores/settings-store";

type GraphViewMode = "map" | "space";

export default function Home() {
  return (
    <Suspense fallback={
      <div className="h-screen w-screen bg-black flex flex-col items-center justify-center gap-4">
        <div className="text-zinc-500 text-sm font-mono tracking-widest animate-pulse-subtle">
          CARTOGRAPHER
        </div>
        <div className="flex gap-1">
          <div className="w-1.5 h-1.5 rounded-full bg-zinc-600 animate-pulse" style={{ animationDelay: "0ms" }} />
          <div className="w-1.5 h-1.5 rounded-full bg-zinc-600 animate-pulse" style={{ animationDelay: "200ms" }} />
          <div className="w-1.5 h-1.5 rounded-full bg-zinc-600 animate-pulse" style={{ animationDelay: "400ms" }} />
        </div>
      </div>
    }>
      <HomePageContent />
    </Suspense>
  );
}

function HomePageContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const mapEnabled = useSettingsStore((s) => s.experimentalFlags.mapMode);
  const requestedView = searchParams.get("view");
  const mode: GraphViewMode = requestedView === "space" ? "space" : "map";
  const sid = searchParams.get("sid");
  const currentSessionId = useInterviewStore((state) => state.sessionId);
  const setSessionId = useInterviewStore((state) => state.setSessionId);
  const fetchGraph = useGraphStore((state) => state.fetchGraph);

  // Redirect to space view if map mode is disabled and no explicit view param
  useEffect(() => {
    if (!mapEnabled && requestedView !== "space") {
      const params = new URLSearchParams(searchParams.toString());
      params.set("view", "space");
      router.replace(`/?${params.toString()}`);
    }
  }, [mapEnabled, requestedView, searchParams, router]);

  useEffect(() => {
    if (sid && sid !== currentSessionId) {
      setSessionId(sid);
    }
  }, [sid, currentSessionId, setSessionId]);

  useEffect(() => {
    if (!sid) return;
    void fetchGraph(sid);
  }, [sid, fetchGraph]);

  return (
    <div className="h-screen w-screen relative overflow-hidden">
      <VisualizationPanel mode={mode} />
      <ChatOverlay />
    </div>
  );
}
