import OpenAI from "openai";
import type { LLMProvider, LLMMessage, LLMConfig, LLMStreamEvent } from "./types";

export class OpenAIProvider implements LLMProvider {
  private client: OpenAI;
  private model: string;
  private temperature: number;

  constructor(config: LLMConfig) {
    this.client = new OpenAI({ apiKey: config.apiKey });
    this.model = config.model;
    this.temperature = config.temperature;
  }

  async complete(messages: LLMMessage[]): Promise<string> {
    const response = await this.client.chat.completions.create({
      model: this.model,
      temperature: this.temperature,
      messages: messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
    });

    return response.choices[0]?.message?.content ?? "";
  }

  async *stream(messages: LLMMessage[]): AsyncIterable<LLMStreamEvent> {
    const stream = await this.client.chat.completions.create({
      model: this.model,
      temperature: this.temperature,
      stream: true,
      messages: messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
    });

    for await (const chunk of stream) {
      const content = chunk.choices[0]?.delta?.content;
      if (content) {
        yield { type: "token", text: content };
      }
    }

    yield { type: "done" };
  }
}
