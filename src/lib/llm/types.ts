export type LLMProviderType = "gemini" | "ollama";

export interface LLMConfig {
  provider: LLMProviderType;
  apiKey?: string;
  baseUrl?: string;
  model: string;
  temperature: number;
}

export interface LLMMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface LLMStreamEvent {
  type: "token" | "done";
  text?: string;
}

export interface LLMProvider {
  complete(messages: LLMMessage[]): Promise<string>;
  stream(messages: LLMMessage[]): AsyncIterable<LLMStreamEvent>;
}
