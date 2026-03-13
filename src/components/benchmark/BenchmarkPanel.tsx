"use client";

import { useState, useRef, useCallback } from "react";
import { useSettingsStore } from "@/stores/settings-store";
import type { BenchmarkReport } from "@/lib/benchmark/compare-extraction";

type BenchmarkPhase = "upload" | "running" | "results";

export function BenchmarkPanel() {
  const config = useSettingsStore((s) => s.config);
  const [phase, setPhase] = useState<BenchmarkPhase>("upload");
  const [transcript, setTranscript] = useState("");
  const [progressiveSessionId, setProgressiveSessionId] = useState("");
  const [batchSessionId, setBatchSessionId] = useState("");
  const [report, setReport] = useState<BenchmarkReport | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadFile = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.type.startsWith("audio/")) {
      // Transcribe audio first
      setStatus("Transcribing audio...");
      const formData = new FormData();
      formData.append("audio", file);
      const res = await fetch("/api/voice/transcribe", {
        method: "POST",
        body: formData,
      });
      if (!res.ok) {
        setError("Transcription failed");
        return;
      }
      const { text } = await res.json();
      setTranscript(text);
      setStatus("");
    } else {
      const text = await file.text();
      setTranscript(text);
    }
  }, []);

  const runBenchmark = useCallback(async () => {
    if (!transcript.trim()) return;
    setPhase("running");
    setError(null);

    try {
      // Step 1: Run batch extraction
      setStatus("Running batch extraction...");
      const progId = `benchmark-prog-${Date.now()}`;
      setProgressiveSessionId(progId);

      const batchRes = await fetch("/api/benchmark", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "batch",
          transcript,
          sessionId: progId,
          llmConfig: config,
        }),
      });

      if (!batchRes.ok) {
        throw new Error("Batch extraction failed");
      }

      const batchData = await batchRes.json();
      const batchId = batchData.batchSessionId;
      setBatchSessionId(batchId);

      // Step 2: Run progressive extraction (simulate chunked)
      setStatus("Running progressive extraction...");
      const sentences = transcript
        .split(/(?<=[.!?])\s+/)
        .filter((s) => s.trim().length > 0);

      let rollingContext = "";
      const chunkSize = 3; // Group 3 sentences per chunk

      for (let i = 0; i < sentences.length; i += chunkSize) {
        const chunk = sentences.slice(i, i + chunkSize).join(" ");
        const chunkIndex = Math.floor(i / chunkSize);

        setStatus(`Extracting chunk ${chunkIndex + 1}/${Math.ceil(sentences.length / chunkSize)}...`);

        const extractRes = await fetch("/api/voice/extract", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId: progId,
            chunk,
            rollingContext,
            chunkIndex,
            llmConfig: config,
          }),
        });

        if (extractRes.ok) {
          const { delta } = await extractRes.json();
          if (delta.newNodes?.length > 0) {
            const newEntries = delta.newNodes
              .map((n: { name: string; type: string }) => `${n.name} (${n.type})`)
              .join(", ");
            rollingContext = rollingContext
              ? `${rollingContext}, ${newEntries}`
              : newEntries;
          }
        }
      }

      // Step 3: Compare
      setStatus("Comparing results...");
      const compareRes = await fetch("/api/benchmark", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "compare",
          progressiveSessionId: progId,
          batchSessionId: batchId,
          llmConfig: config,
        }),
      });

      if (!compareRes.ok) {
        throw new Error("Comparison failed");
      }

      const { report: benchReport } = await compareRes.json();
      setReport(benchReport);
      setPhase("results");
      setStatus("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Benchmark failed");
      setPhase("upload");
      setStatus("");
    }
  }, [transcript, config]);

  const formatPercent = (n: number) => `${(n * 100).toFixed(1)}%`;

  return (
    <div className="max-w-4xl mx-auto p-8 text-zinc-200">
      <h1 className="text-xl font-semibold mb-1">Extraction Benchmark</h1>
      <p className="text-sm text-zinc-500 mb-8">
        Compare progressive (chunked) vs. batch (single-shot) ontology extraction
      </p>

      {/* Upload phase */}
      {phase === "upload" && (
        <div className="space-y-4">
          <div>
            <label className="block text-sm text-zinc-400 mb-2">
              Transcript text
            </label>
            <textarea
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="Paste a transcript or monologue here..."
              rows={12}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-zinc-200 placeholder-zinc-600 outline-none focus:border-blue-500"
            />
          </div>

          <div className="flex items-center gap-3">
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.md,audio/*"
              onChange={loadFile}
              className="hidden"
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              className="rounded-lg border border-zinc-700 bg-zinc-800 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-700 transition-colors"
            >
              Load file
            </button>
            <button
              onClick={runBenchmark}
              disabled={!transcript.trim()}
              className="rounded-lg bg-blue-600 px-6 py-2 text-sm text-white hover:bg-blue-500 transition-colors disabled:opacity-40"
            >
              Run Benchmark
            </button>
          </div>

          {error && <p className="text-sm text-red-400">{error}</p>}
        </div>
      )}

      {/* Running phase */}
      {phase === "running" && (
        <div className="flex flex-col items-center gap-4 py-16">
          <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-zinc-400">{status}</p>
        </div>
      )}

      {/* Results phase */}
      {phase === "results" && report && (
        <div className="space-y-8">
          {/* Scores */}
          <div className="grid grid-cols-3 gap-4">
            <div className="rounded-lg border border-zinc-700 bg-zinc-900 p-4">
              <div className="text-2xl font-bold text-blue-400">
                {formatPercent(report.scores.overallScore)}
              </div>
              <div className="text-xs text-zinc-500 mt-1">Overall Score</div>
            </div>
            <div className="rounded-lg border border-zinc-700 bg-zinc-900 p-4">
              <div className="text-lg font-medium text-zinc-200">
                {report.progressive.nodeCount} / {report.batch.nodeCount}
              </div>
              <div className="text-xs text-zinc-500 mt-1">Entities (prog / batch)</div>
            </div>
            <div className="rounded-lg border border-zinc-700 bg-zinc-900 p-4">
              <div className="text-lg font-medium text-zinc-200">
                {report.progressive.edgeCount} / {report.batch.edgeCount}
              </div>
              <div className="text-xs text-zinc-500 mt-1">Relationships (prog / batch)</div>
            </div>
          </div>

          {/* Detailed scores */}
          <div className="rounded-lg border border-zinc-700 bg-zinc-900 p-4">
            <h3 className="text-sm font-medium text-zinc-300 mb-3">Detailed Scores</h3>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="flex justify-between">
                <span className="text-zinc-500">Entity Recall</span>
                <span>{formatPercent(report.scores.entityRecall)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Entity Precision</span>
                <span>{formatPercent(report.scores.entityPrecision)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Relationship Recall</span>
                <span>{formatPercent(report.scores.relationshipRecall)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Relationship Precision</span>
                <span>{formatPercent(report.scores.relationshipPrecision)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Type Consistency</span>
                <span>{formatPercent(report.scores.typeConsistency)}</span>
              </div>
            </div>
          </div>

          {/* Deltas */}
          <div className="grid grid-cols-2 gap-4">
            {report.entitiesOnlyInProgressive.length > 0 && (
              <div className="rounded-lg border border-yellow-500/20 bg-yellow-500/5 p-4">
                <h3 className="text-sm font-medium text-yellow-400 mb-2">
                  Only in Progressive ({report.entitiesOnlyInProgressive.length})
                </h3>
                <ul className="text-xs text-zinc-400 space-y-1">
                  {report.entitiesOnlyInProgressive.map((name) => (
                    <li key={name}>{name}</li>
                  ))}
                </ul>
              </div>
            )}
            {report.entitiesOnlyInBatch.length > 0 && (
              <div className="rounded-lg border border-red-500/20 bg-red-500/5 p-4">
                <h3 className="text-sm font-medium text-red-400 mb-2">
                  Only in Batch ({report.entitiesOnlyInBatch.length})
                </h3>
                <ul className="text-xs text-zinc-400 space-y-1">
                  {report.entitiesOnlyInBatch.map((name) => (
                    <li key={name}>{name}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Type mismatches */}
          {report.matchedEntities.some((m) => !m.typeMatch) && (
            <div className="rounded-lg border border-zinc-700 bg-zinc-900 p-4">
              <h3 className="text-sm font-medium text-zinc-300 mb-2">Type Mismatches</h3>
              <div className="text-xs space-y-1">
                {report.matchedEntities
                  .filter((m) => !m.typeMatch)
                  .map((m) => (
                    <div key={m.name} className="text-zinc-400">
                      <span className="text-zinc-200">{m.name}</span>:{" "}
                      <span className="text-yellow-400">{m.progressiveType}</span> vs{" "}
                      <span className="text-blue-400">{m.batchType}</span>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="flex gap-3">
            <button
              onClick={() => {
                setPhase("upload");
                setReport(null);
              }}
              className="rounded-lg border border-zinc-700 bg-zinc-800 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-700 transition-colors"
            >
              Run Again
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
