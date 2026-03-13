import type { LLMConfig } from "./types";

/**
 * Resolve an LLM config's API key from environment variables when not
 * explicitly provided. Call this once at the API boundary before passing
 * the config to a provider constructor.
 */
export function resolveConfig(config: LLMConfig): LLMConfig {
  let apiKey = config.apiKey;

  if (config.provider === "gemini") {
    apiKey = process.env.GEMINI_API_KEY || config.apiKey || "";
  } else {
    apiKey = config.apiKey || "";
  }

  return { ...config, apiKey };
}
