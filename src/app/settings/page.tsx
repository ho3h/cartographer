"use client";

import { useEffect, useState } from "react";
import { useSettingsStore, type LLMProviderType } from "@/stores/settings-store";
import { DEFAULT_OLLAMA_URL } from "@/lib/llm/ollama";
import Link from "next/link";
import { toast } from "@/components/ui/Toast";

const PROVIDER_MODELS: Record<LLMProviderType, string[]> = {
  gemini: ["gemini-3.1-flash-lite-preview"],
  ollama: ["llama3", "mistral", "mixtral", "codellama", "deepseek-coder"],
};

export default function SettingsPage() {
  const { config, voiceConfig, debugMode, experimentalFlags, setConfig, setVoiceConfig, setDebugMode, setExperimentalFlags } = useSettingsStore();
  const [testingLlm, setTestingLlm] = useState(false);
  const [testingNeo4j, setTestingNeo4j] = useState(false);

  // Auto-correct stale model IDs not in the current options list
  useEffect(() => {
    const models = PROVIDER_MODELS[config.provider];
    if (models && !models.includes(config.model)) {
      setConfig({ model: models[0] });
    }
  }, [config.provider, config.model, setConfig]);

  async function testLlm() {
    setTestingLlm(true);
    try {
      const res = await fetch("/api/test/llm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ llmConfig: config }),
      });
      const data = await res.json();
      if (data.connected) {
        toast(data.message, "success");
      } else {
        toast(`LLM connection failed: ${data.message}`, "error");
      }
    } catch (err) {
      toast(`LLM test error: ${err}`, "error");
    } finally {
      setTestingLlm(false);
    }
  }

  async function testNeo4j() {
    setTestingNeo4j(true);
    try {
      const res = await fetch("/api/test/neo4j", { method: "POST" });
      const data = await res.json();
      if (data.connected) {
        toast(data.message, "success");
      } else {
        toast(`Neo4j connection failed: ${data.message}`, "error");
      }
    } catch (err) {
      toast(`Neo4j test error: ${err}`, "error");
    } finally {
      setTestingNeo4j(false);
    }
  }

  return (
    <div className="min-h-screen bg-[var(--background)] p-8">
      <div className="mx-auto max-w-lg">
        <div className="mb-8 flex items-center justify-between">
          <h1 className="text-xl font-semibold text-zinc-100">Settings</h1>
          <Link
            href="/"
            className="text-sm text-zinc-500 hover:text-zinc-300 transition-colors"
          >
            Back
          </Link>
        </div>

        <div className="space-y-6">
          {/* Provider Selection */}
          <div>
            <label className="block text-sm font-medium text-zinc-400 mb-2">
              LLM Provider
            </label>
            <select
              value={config.provider}
              onChange={(e) => {
                const provider = e.target.value as LLMProviderType;
                setConfig({
                  provider,
                  model: PROVIDER_MODELS[provider][0],
                  apiKey: provider === "ollama" ? undefined : config.apiKey,
                  baseUrl: provider === "ollama" ? DEFAULT_OLLAMA_URL : undefined,
                });
              }}
              className="w-full rounded-lg border border-[var(--input-border)] bg-[var(--input-bg)] px-4 py-3 text-sm text-zinc-200 outline-none focus:border-[var(--accent)]"
            >
              <option value="gemini">Google Gemini</option>
              <option value="ollama">Ollama (Local)</option>
            </select>
          </div>

          {/* API Key (not for Ollama) */}
          {config.provider !== "ollama" && (
            <div>
              <label className="block text-sm font-medium text-zinc-400 mb-2">
                API Key
              </label>
              <input
                type="password"
                value={config.apiKey || ""}
                onChange={(e) => setConfig({ apiKey: e.target.value })}
                placeholder="Enter your Gemini API key"
                className="w-full rounded-lg border border-[var(--input-border)] bg-[var(--input-bg)] px-4 py-3 text-sm text-zinc-200 placeholder-zinc-600 outline-none focus:border-[var(--accent)]"
              />
            </div>
          )}

          {/* Base URL (Ollama only) */}
          {config.provider === "ollama" && (
            <div>
              <label className="block text-sm font-medium text-zinc-400 mb-2">
                Ollama URL
              </label>
              <input
                type="text"
                value={config.baseUrl || DEFAULT_OLLAMA_URL}
                onChange={(e) => setConfig({ baseUrl: e.target.value })}
                className="w-full rounded-lg border border-[var(--input-border)] bg-[var(--input-bg)] px-4 py-3 text-sm text-zinc-200 outline-none focus:border-[var(--accent)]"
              />
            </div>
          )}

          {/* Model Selection */}
          <div>
            <label className="block text-sm font-medium text-zinc-400 mb-2">
              Model
            </label>
            <select
              value={config.model}
              onChange={(e) => setConfig({ model: e.target.value })}
              className="w-full rounded-lg border border-[var(--input-border)] bg-[var(--input-bg)] px-4 py-3 text-sm text-zinc-200 outline-none focus:border-[var(--accent)]"
            >
              {PROVIDER_MODELS[config.provider].map((model) => (
                <option key={model} value={model}>
                  {model}
                </option>
              ))}
            </select>
          </div>

          {/* Temperature */}
          <div>
            <label className="block text-sm font-medium text-zinc-400 mb-2">
              Temperature: {config.temperature.toFixed(1)}
            </label>
            <input
              type="range"
              min="0"
              max="1"
              step="0.1"
              value={config.temperature}
              onChange={(e) =>
                setConfig({ temperature: parseFloat(e.target.value) })
              }
              className="w-full"
            />
            <div className="flex justify-between text-xs text-zinc-600 mt-1">
              <span>Precise</span>
              <span>Creative</span>
            </div>
          </div>

          {/* Voice Mode */}
          <div className="border-t border-zinc-800 pt-6">
            <label className="block text-sm font-medium text-zinc-400 mb-3">
              Voice Mode
            </label>
            <p className="text-xs text-zinc-600 mb-3">
              Uses your browser&apos;s built-in speech recognition (Chrome &amp; Edge).
            </p>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-500 mb-1.5">
                  Default Mode
                </label>
                <div className="flex gap-3">
                  <label className="flex-1 cursor-pointer">
                    <input
                      type="radio"
                      name="voiceMode"
                      value="qa"
                      checked={voiceConfig.defaultMode === "qa"}
                      onChange={() => setVoiceConfig({ defaultMode: "qa" })}
                      className="sr-only peer"
                    />
                    <div className="rounded-lg border border-zinc-700 bg-zinc-800 px-4 py-3 text-center text-sm text-zinc-400 peer-checked:border-[var(--accent)] peer-checked:text-zinc-200 transition-colors">
                      Ask me questions
                    </div>
                  </label>
                  <label className="flex-1 cursor-pointer">
                    <input
                      type="radio"
                      name="voiceMode"
                      value="monologue"
                      checked={voiceConfig.defaultMode === "monologue"}
                      onChange={() => setVoiceConfig({ defaultMode: "monologue" })}
                      className="sr-only peer"
                    />
                    <div className="rounded-lg border border-zinc-700 bg-zinc-800 px-4 py-3 text-center text-sm text-zinc-400 peer-checked:border-[var(--accent)] peer-checked:text-zinc-200 transition-colors">
                      Let me talk
                    </div>
                  </label>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-500 mb-1.5">
                  Silence Timeout: {(voiceConfig.silenceTimeoutMs / 1000).toFixed(1)}s
                </label>
                <input
                  type="range"
                  min="500"
                  max="3000"
                  step="100"
                  value={voiceConfig.silenceTimeoutMs}
                  onChange={(e) =>
                    setVoiceConfig({ silenceTimeoutMs: parseInt(e.target.value) })
                  }
                  className="w-full"
                />
                <div className="flex justify-between text-xs text-zinc-600 mt-1">
                  <span>Quick (0.5s)</span>
                  <span>Patient (3s)</span>
                </div>
              </div>
            </div>
          </div>

          {/* Debug Mode */}
          <div className="border-t border-zinc-800 pt-6">
            <label className="block text-sm font-medium text-zinc-400 mb-3">
              Debug Mode
            </label>
            <p className="text-xs text-zinc-600 mb-3">
              Logs every pipeline step (LLM calls, extraction parsing, Neo4j writes) and
              persists them as CRT_DebugLog nodes in Neo4j for post-session inspection.
            </p>
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={debugMode}
                onChange={(e) => setDebugMode(e.target.checked)}
                className="rounded border-zinc-600 bg-zinc-800 text-[var(--accent)]"
              />
              <span className="text-sm text-zinc-300">Enable debug logging</span>
            </label>
          </div>

          {/* Experimental Features */}
          <div className="border-t border-zinc-800 pt-6">
            <label className="block text-sm font-medium text-zinc-400 mb-3">
              Experimental Features
            </label>
            <p className="text-xs text-zinc-600 mb-3">
              These visualization modes are experimental and may change.
            </p>
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm text-zinc-300">Map Mode</span>
                <select
                  value={experimentalFlags.mapMode ? "enabled" : "disabled"}
                  onChange={(e) =>
                    setExperimentalFlags({ mapMode: e.target.value === "enabled" })
                  }
                  className="rounded-lg border border-[var(--input-border)] bg-[var(--input-bg)] px-3 py-1.5 text-sm text-zinc-200 outline-none focus:border-[var(--accent)]"
                >
                  <option value="enabled">Enabled</option>
                  <option value="disabled">Disabled</option>
                </select>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-zinc-300">Whiteboard Mode</span>
                <select
                  value={experimentalFlags.whiteboardMode ? "enabled" : "disabled"}
                  onChange={(e) =>
                    setExperimentalFlags({ whiteboardMode: e.target.value === "enabled" })
                  }
                  className="rounded-lg border border-[var(--input-border)] bg-[var(--input-bg)] px-3 py-1.5 text-sm text-zinc-200 outline-none focus:border-[var(--accent)]"
                >
                  <option value="enabled">Enabled</option>
                  <option value="disabled">Disabled</option>
                </select>
              </div>
            </div>
          </div>

          {/* Test Connections */}
          <div className="border-t border-zinc-800 pt-6">
            <label className="block text-sm font-medium text-zinc-400 mb-3">
              Test Connections
            </label>
            <div className="flex gap-3">
              <button
                onClick={testLlm}
                disabled={testingLlm}
                className="flex-1 rounded-lg border border-zinc-700 bg-zinc-800 px-4 py-2.5 text-sm text-zinc-300 hover:bg-zinc-700 hover:text-zinc-100 transition-colors disabled:opacity-50"
              >
                {testingLlm ? "Testing..." : "Test LLM"}
              </button>
              <button
                onClick={testNeo4j}
                disabled={testingNeo4j}
                className="flex-1 rounded-lg border border-zinc-700 bg-zinc-800 px-4 py-2.5 text-sm text-zinc-300 hover:bg-zinc-700 hover:text-zinc-100 transition-colors disabled:opacity-50"
              >
                {testingNeo4j ? "Testing..." : "Test Neo4j"}
              </button>
            </div>
          </div>
        </div>

        <p className="mt-8 text-xs text-zinc-600">
          Settings are saved locally in your browser. API keys never leave your machine.
        </p>
      </div>
    </div>
  );
}
