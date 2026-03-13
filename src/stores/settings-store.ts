import { create } from "zustand";
import { persist } from "zustand/middleware";

export type LLMProviderType = "gemini" | "ollama";

export interface LLMConfig {
  provider: LLMProviderType;
  apiKey?: string;
  baseUrl?: string;
  model: string;
  temperature: number;
}

export type InterviewMode = "monologue" | "qa";

export interface ExperimentalFlags {
  mapMode: boolean;
  whiteboardMode: boolean;
}

export interface VoiceConfig {
  defaultMode: InterviewMode;
  silenceTimeoutMs: number;
}

interface SettingsState {
  config: LLMConfig;
  voiceConfig: VoiceConfig;
  debugMode: boolean;
  experimentalFlags: ExperimentalFlags;
  setConfig: (config: Partial<LLMConfig>) => void;
  setVoiceConfig: (config: Partial<VoiceConfig>) => void;
  setDebugMode: (enabled: boolean) => void;
  setExperimentalFlags: (flags: Partial<ExperimentalFlags>) => void;
  resetConfig: () => void;
}

const DEFAULT_CONFIG: LLMConfig = {
  provider: "gemini",
  apiKey: "",
  model: "gemini-3.1-flash-lite-preview",
  temperature: 0.7,
};

const DEFAULT_VOICE_CONFIG: VoiceConfig = {
  defaultMode: "qa",
  silenceTimeoutMs: 1500,
};

const DEFAULT_EXPERIMENTAL_FLAGS: ExperimentalFlags = {
  mapMode: false,
  whiteboardMode: false,
};

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      config: DEFAULT_CONFIG,
      voiceConfig: DEFAULT_VOICE_CONFIG,
      debugMode: false,
      experimentalFlags: DEFAULT_EXPERIMENTAL_FLAGS,
      setConfig: (partial) =>
        set((s) => ({ config: { ...s.config, ...partial } })),
      setVoiceConfig: (partial) =>
        set((s) => ({ voiceConfig: { ...s.voiceConfig, ...partial } })),
      setDebugMode: (enabled) => set({ debugMode: enabled }),
      setExperimentalFlags: (partial) =>
        set((s) => ({ experimentalFlags: { ...s.experimentalFlags, ...partial } })),
      resetConfig: () =>
        set({ config: DEFAULT_CONFIG, voiceConfig: DEFAULT_VOICE_CONFIG, debugMode: false, experimentalFlags: DEFAULT_EXPERIMENTAL_FLAGS }),
    }),
    {
      name: "cartographer-settings",
      version: 10,
      migrate: (persisted: unknown, version: number) => {
        const state = persisted as SettingsState;
        if (version < 2) {
          const staleModels = ["claude-sonnet-4-5-20250514", "claude-sonnet-4-6-20250514"];
          if (state?.config?.model && staleModels.includes(state.config.model)) {
            state.config.model = "claude-sonnet-4-6";
          }
        }
        if (version < 3) {
          if (!state.voiceConfig) {
            (state as unknown as Record<string, unknown>).voiceConfig = DEFAULT_VOICE_CONFIG;
          }
        }
        // v3→v4 was Realtime API model rename (no longer relevant)
        // v4→v5: Strip old Realtime API fields, add new voice config shape
        if (version < 5) {
          state.voiceConfig = {
            defaultMode: "qa",
            silenceTimeoutMs: 1500,
          };
        }
        // v5→v6: Add debugMode
        if (version < 6) {
          if ((state as unknown as Record<string, unknown>).debugMode === undefined) {
            state.debugMode = false;
          }
        }
        // v6→v7: Migrate OpenAI provider to Gemini defaults
        if (version < 7) {
          if ((state?.config?.provider as string | undefined) === "openai") {
            state.config.provider = "gemini";
            state.config.model = "gemini-3.1-flash-lite-preview";
          }
        }
        // v7→v8: Add experimental flags
        if (version < 8) {
          if (!(state as unknown as Record<string, unknown>).experimentalFlags) {
            (state as unknown as Record<string, unknown>).experimentalFlags = DEFAULT_EXPERIMENTAL_FLAGS;
          }
        }
        // v8→v9: Remove voiceConfig.enabled (voice is always available)
        if (version < 9) {
          const vc = state.voiceConfig as unknown as Record<string, unknown> | undefined;
          if (vc) {
            delete vc.enabled;
          }
        }
        // v9→v10: Remove Anthropic provider — migrate to Gemini
        if (version < 10) {
          if ((state?.config?.provider as string) === "anthropic") {
            state.config.provider = "gemini";
            state.config.model = "gemini-3.1-flash-lite-preview";
          }
        }
        return state;
      },
    }
  )
);
