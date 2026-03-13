"use client";

import { lazy, Suspense, useState, useRef, useEffect, useCallback, useMemo } from "react";
import { useGraphStore } from "@/stores/graph-store";
import { useInterviewStore } from "@/stores/interview-store";
import CanvasErrorBoundary from "./CanvasErrorBoundary";
import type { ExportFormat } from "@/lib/export/serializers";
import type { GraphNode } from "@/types";
import ThoughtCloudModal from "@/components/export/ThoughtCloudModal";
import NodeDetailPanel from "./NodeDetailPanel";

const MapGraph = lazy(() => import("./SceneGraph"));
const SpaceGraph = lazy(() => import("./SpaceGraph"));

const EXPORT_OPTIONS: { format: ExportFormat; label: string }[] = [
  { format: "cypher", label: "Cypher (Neo4j)" },
  { format: "jsonld", label: "JSON-LD" },
  { format: "graphml", label: "GraphML" },
  { format: "prompt", label: "Structured Prompt" },
];

const OrbitIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="3" />
    <path d="M12 1c5 0 9.27 3.11 9.8 7" />
    <path d="M12 23c-5 0-9.27-3.11-9.8-7" />
    <path d="M1.05 10.65A11.14 11.14 0 0 1 3 6" />
    <path d="M22.95 13.35A11.14 11.14 0 0 1 21 18" />
  </svg>
);

const SlidersIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="4" y1="21" x2="4" y2="14" />
    <line x1="4" y1="10" x2="4" y2="3" />
    <line x1="12" y1="21" x2="12" y2="12" />
    <line x1="12" y1="8" x2="12" y2="3" />
    <line x1="20" y1="21" x2="20" y2="16" />
    <line x1="20" y1="12" x2="20" y2="3" />
    <line x1="2" y1="14" x2="6" y2="14" />
    <line x1="10" y1="8" x2="14" y2="8" />
    <line x1="18" y1="16" x2="22" y2="16" />
  </svg>
);

const DownloadIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" y1="15" x2="12" y2="3" />
  </svg>
);

export default function VisualizationPanel({ mode = "map" }: { mode?: "map" | "space" }) {
  const nodes = useGraphStore((s) => s.nodes);
  const edges = useGraphStore((s) => s.edges);
  const heightmap = useGraphStore((s) => s.heightmap);
  const explorationMap = useGraphStore((s) => s.explorationMap);
  const sentimentColorMap = useGraphStore((s) => s.sentimentColorMap);
  const slopeMap = useGraphStore((s) => s.slopeMap);
  const rivers = useGraphStore((s) => s.rivers);
  const currentExchangeIndex = useGraphStore((s) => s.currentExchangeIndex);
  const sessionId = useInterviewStore((s) => s.sessionId);
  const [mounted, setMounted] = useState(false);
  const performanceMode = typeof navigator !== "undefined"
    ? (navigator.hardwareConcurrency || 4) <= 8
    : true;
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [thoughtCloudOpen, setThoughtCloudOpen] = useState(false);
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [orbitPhysicsEnabled, setOrbitPhysicsEnabled] = useState(false);
  const [orbitPhysicsPanelOpen, setOrbitPhysicsPanelOpen] = useState(false);
  const [orbitResetNonce, setOrbitResetNonce] = useState(0);
  const [orbitPhysicsConfig, setOrbitPhysicsConfig] = useState({
    centralGravity: 0.05,
    pairwiseGravity: 0.01,
    damping: 0.996,
    orbitalAssist: 0.14,
  });
  const dropdownRef = useRef<HTMLDivElement>(null);

  const orbitConfig = useMemo(
    () => orbitPhysicsConfig,
    [orbitPhysicsConfig]
  );

  const handleNodeClick = useCallback((node: GraphNode) => {
    setSelectedNode((prev) => (prev?.id === node.id ? null : node));
  }, []);

  // SSR guard — Three.js requires browser APIs
  useEffect(() => setMounted(true), []);

  // Close dropdown on outside click
  useEffect(() => {
    if (!exportOpen) return;
    function handleClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [exportOpen]);

  async function handleExport(format: ExportFormat) {
    if (!sessionId) return;
    setExportOpen(false);

    setExporting(true);
    try {
      const res = await fetch(`/api/sessions/${sessionId}/export?format=${format}`);
      if (!res.ok) throw new Error(await res.text());

      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") || "";
      const filenameMatch = disposition.match(/filename="(.+)"/);
      const filename = filenameMatch?.[1] || `export.${format}`;

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Export failed:", err);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="relative h-full w-full bg-black">
      <CanvasErrorBoundary>
        {mounted && (
          <Suspense fallback={null}>
            {mode === "space" ? (
              <SpaceGraph
                nodes={nodes}
                edges={edges}
                currentExchangeIndex={currentExchangeIndex}
                performanceMode={performanceMode}
                orbitPhysicsEnabled={orbitPhysicsEnabled}
                orbitPhysicsConfig={orbitConfig}
                orbitResetKey={orbitResetNonce}
                onNodeClick={handleNodeClick}
              />
            ) : (
              <MapGraph
                nodes={nodes}
                edges={edges}
                heightmap={heightmap}
                explorationMap={explorationMap}
                sentimentColorMap={sentimentColorMap}
                slopeMap={slopeMap}
                rivers={rivers}
                currentExchangeIndex={currentExchangeIndex}
                performanceMode={performanceMode}
                onNodeClick={handleNodeClick}
              />
            )}
          </Suspense>
        )}
      </CanvasErrorBoundary>

      {/* Minimal controls — top right */}
      <div className="absolute top-3 right-3 flex gap-1.5">
        {mode === "space" && (
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setOrbitPhysicsEnabled((v) => !v)}
              className={`rounded-lg border p-2 transition-colors ${
                orbitPhysicsEnabled
                  ? "bg-white/10 border-white/30 text-zinc-200"
                  : "bg-white/5 border-white/10 text-zinc-500 hover:text-zinc-300"
              }`}
              title={orbitPhysicsEnabled ? "Orbit physics: on" : "Orbit physics: off"}
            >
              <OrbitIcon />
            </button>
            {orbitPhysicsEnabled && (
              <button
                onClick={() => setOrbitPhysicsPanelOpen((v) => !v)}
                className={`rounded-lg border p-2 transition-colors ${
                  orbitPhysicsPanelOpen
                    ? "bg-white/10 border-white/30 text-zinc-200"
                    : "bg-white/5 border-white/10 text-zinc-500 hover:text-zinc-300"
                }`}
                title="Physics controls"
              >
                <SlidersIcon />
              </button>
            )}
          </div>
        )}
        <div className="relative" ref={dropdownRef}>
          <button
            onClick={() => setExportOpen((v) => !v)}
            disabled={exporting}
            className="rounded-lg bg-white/5 border border-white/10 p-2 text-zinc-500 hover:text-zinc-300 transition-colors disabled:opacity-30"
            title="Export"
          >
            <DownloadIcon />
          </button>
          {exportOpen && (
            <div className="absolute right-0 top-full mt-1 w-44 rounded-lg bg-black/90 border border-white/10 shadow-lg overflow-hidden z-50">
              <button
                onClick={() => { setExportOpen(false); setThoughtCloudOpen(true); }}
                className="block w-full text-left px-3 py-2 text-xs text-zinc-400 hover:bg-white/5 hover:text-zinc-200 transition-colors border-b border-white/5"
              >
                Thought Cloud
              </button>
              {EXPORT_OPTIONS.map((opt) => (
                <button
                  key={opt.format}
                  onClick={() => handleExport(opt.format)}
                  className="block w-full text-left px-3 py-2 text-xs text-zinc-400 hover:bg-white/5 hover:text-zinc-200 transition-colors"
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {mode === "space" && orbitPhysicsEnabled && orbitPhysicsPanelOpen && (
        <div className="absolute top-14 right-3 w-64 rounded-xl bg-black/70 backdrop-blur-md border border-white/10 p-3 space-y-3">
          <div className="text-[10px] text-zinc-500">Orbital tuning</div>
          <label className="block">
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span>Central gravity</span>
              <span>{orbitPhysicsConfig.centralGravity.toFixed(3)}</span>
            </div>
            <input
              type="range"
              min={0.02}
              max={0.2}
              step={0.002}
              value={orbitPhysicsConfig.centralGravity}
              onChange={(e) =>
                setOrbitPhysicsConfig((c) => ({
                  ...c,
                  centralGravity: Number(e.target.value),
                }))
              }
              className="w-full"
            />
          </label>
          <label className="block">
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span>Pairwise gravity</span>
              <span>{orbitPhysicsConfig.pairwiseGravity.toFixed(3)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={0.08}
              step={0.001}
              value={orbitPhysicsConfig.pairwiseGravity}
              onChange={(e) =>
                setOrbitPhysicsConfig((c) => ({
                  ...c,
                  pairwiseGravity: Number(e.target.value),
                }))
              }
              className="w-full"
            />
          </label>
          <label className="block">
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span>Damping</span>
              <span>{orbitPhysicsConfig.damping.toFixed(4)}</span>
            </div>
            <input
              type="range"
              min={0.985}
              max={0.9995}
              step={0.0005}
              value={orbitPhysicsConfig.damping}
              onChange={(e) =>
                setOrbitPhysicsConfig((c) => ({
                  ...c,
                  damping: Number(e.target.value),
                }))
              }
              className="w-full"
            />
          </label>
          <label className="block">
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span>Orbital assist</span>
              <span>{orbitPhysicsConfig.orbitalAssist.toFixed(3)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={0.4}
              step={0.01}
              value={orbitPhysicsConfig.orbitalAssist}
              onChange={(e) =>
                setOrbitPhysicsConfig((c) => ({
                  ...c,
                  orbitalAssist: Number(e.target.value),
                }))
              }
              className="w-full"
            />
          </label>
          <button
            onClick={() => setOrbitResetNonce((n) => n + 1)}
            className="w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-[11px] text-zinc-300 hover:bg-white/10 transition-colors"
            title="Re-seed all orbiting nodes away from center"
          >
            Reset Orbit Spread
          </button>
        </div>
      )}

      {thoughtCloudOpen && (
        <ThoughtCloudModal onClose={() => setThoughtCloudOpen(false)} />
      )}

      {selectedNode && (
        <NodeDetailPanel
          node={selectedNode}
          edges={edges}
          nodes={nodes}
          onClose={() => setSelectedNode(null)}
        />
      )}
    </div>
  );
}
