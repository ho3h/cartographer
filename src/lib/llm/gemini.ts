import type { LLMProvider, LLMMessage, LLMConfig, LLMStreamEvent } from "./types";
type GeminiPart = { text: string };
type GeminiContent = { role: "user" | "model"; parts: GeminiPart[] };
type GeminiCandidate = { content?: { parts?: GeminiPart[] } };
type GeminiResponse = { candidates?: GeminiCandidate[]; text?: string };
type GeminiChunk = { candidates?: GeminiCandidate[] };

const GEMINI_API_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

export class GeminiProvider implements LLMProvider {
  private apiKey: string;
  private baseUrl: string;
  private model: string;
  private temperature: number;

  constructor(config: LLMConfig) {
    this.apiKey = config.apiKey || "";
    this.baseUrl = config.baseUrl || GEMINI_API_BASE_URL;
    this.model = config.model;
    this.temperature = config.temperature;
  }

  async complete(messages: LLMMessage[]): Promise<string> {
    const response = await this.callGemini(messages, false);
    return this.extractText(response);
  }

  async *stream(messages: LLMMessage[]): AsyncIterable<LLMStreamEvent> {
    const response = await this.callGemini(messages, true);
    if (Array.isArray(response)) {
      for (const chunk of response) {
        const text = this.extractText(chunk);
        if (text) {
          yield { type: "token", text };
        }
      }
    } else {
      const text = this.extractText(response);
      if (text) yield { type: "token", text };
    }
    yield { type: "done" };
  }

  private toGeminiPayload(messages: LLMMessage[]) {
    const systemMessage = messages.find((m) => m.role === "system")?.content;
    const conversation = messages.filter((m) => m.role !== "system");

    const contents: GeminiContent[] = conversation.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));

    return {
      contents,
      system_instruction: systemMessage
        ? { parts: [{ text: systemMessage }] }
        : undefined,
      generationConfig: {
        temperature: this.temperature,
      },
    };
  }

  private async callGemini(messages: LLMMessage[], stream: false): Promise<GeminiResponse>;
  private async callGemini(messages: LLMMessage[], stream: true): Promise<GeminiChunk[]>;
  private async callGemini(messages: LLMMessage[], stream: boolean): Promise<GeminiResponse | GeminiChunk[]> {
    if (!this.apiKey) {
      throw new Error("Missing Gemini API key");
    }

    const endpoint = stream ? "streamGenerateContent" : "generateContent";
    const url = new URL(`${this.baseUrl}/models/${this.model}:${endpoint}`);
    url.searchParams.set("key", this.apiKey);
    if (stream) {
      url.searchParams.set("alt", "sse");
    }

    const res = await fetch(url.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(this.toGeminiPayload(messages)),
    });

    const text = await res.text();
    if (!res.ok) {
      let detail = text;
      try {
        const parsed = JSON.parse(text) as { error?: { message?: string } };
        detail = parsed.error?.message || text;
      } catch {
        // keep raw body text
      }
      throw new Error(`Gemini API ${res.status}: ${detail || "no response body"}`);
    }

    if (!stream) {
      return JSON.parse(text) as GeminiResponse;
    }

    return this.parseSseStream(text);
  }

  private parseSseStream(raw: string): GeminiChunk[] {
    const lines = raw.split("\n");
    const chunks: GeminiChunk[] = [];
    for (const line of lines) {
      if (!line.startsWith("data: ")) continue;
      const data = line.slice(6).trim();
      if (!data || data === "[DONE]") continue;
      try {
        chunks.push(JSON.parse(data) as GeminiChunk);
      } catch {
        // skip malformed chunk
      }
    }
    return chunks;
  }

  private extractText(response: GeminiResponse | GeminiChunk): string {
    if ("text" in response && response.text) return response.text;
    const parts = response.candidates?.[0]?.content?.parts;
    if (!parts || parts.length === 0) return "";
    return parts.map((p) => p.text || "").join("");
  }
}
