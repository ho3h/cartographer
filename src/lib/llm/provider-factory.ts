import type { LLMConfig, LLMProvider } from "./types";
import { resolveConfig } from "./resolve-config";
import { GeminiProvider } from "./gemini";
import { OllamaProvider } from "./ollama";

export function createProvider(rawConfig: LLMConfig): LLMProvider {
  const config = resolveConfig(rawConfig);
  switch (config.provider) {
    case "gemini":
      return new GeminiProvider(config);
    case "ollama":
      return new OllamaProvider(config);
    default:
      throw new Error(`Unknown LLM provider: ${config.provider}`);
  }
}
