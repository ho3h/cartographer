import Anthropic from "@anthropic-ai/sdk";
import type { LLMProvider, LLMMessage, LLMConfig, LLMStreamEvent } from "./types";

export class AnthropicProvider implements LLMProvider {
  private client: Anthropic;
  private model: string;
  private temperature: number;

  constructor(config: LLMConfig) {
    this.client = new Anthropic({
      apiKey: config.apiKey || process.env.ANTHROPIC_API_KEY,
    });
    this.model = config.model;
    this.temperature = config.temperature;
  }

  async complete(messages: LLMMessage[]): Promise<string> {
    const systemMessage = messages.find((m) => m.role === "system");
    const conversationMessages = messages.filter((m) => m.role !== "system");

    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: 4096,
      temperature: this.temperature,
      system: systemMessage?.content ?? "",
      messages: conversationMessages.map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      })),
    });

    const textBlock = response.content.find((b) => b.type === "text");
    return textBlock?.text ?? "";
  }

  async *stream(messages: LLMMessage[]): AsyncIterable<LLMStreamEvent> {
    const systemMessage = messages.find((m) => m.role === "system");
    const conversationMessages = messages.filter((m) => m.role !== "system");

    const stream = this.client.messages.stream({
      model: this.model,
      max_tokens: 4096,
      temperature: this.temperature,
      system: systemMessage?.content ?? "",
      messages: conversationMessages.map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      })),
    });

    for await (const event of stream) {
      if (
        event.type === "content_block_delta" &&
        event.delta.type === "text_delta"
      ) {
        yield { type: "token", text: event.delta.text };
      }
    }

    yield { type: "done" };
  }
}
