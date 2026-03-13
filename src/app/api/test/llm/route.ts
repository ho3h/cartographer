import { NextRequest, NextResponse } from "next/server";
import { createProvider } from "@/lib/llm/provider-factory";
import type { LLMConfig } from "@/lib/llm/types";

export async function POST(req: NextRequest) {
  try {
    const { llmConfig }: { llmConfig: LLMConfig } = await req.json();
    if (!llmConfig) {
      return NextResponse.json(
        { connected: false, message: "Missing llmConfig" },
        { status: 400 }
      );
    }

    const provider = createProvider(llmConfig);
    const response = await provider.complete([
      { role: "user", content: "Say 'ok' and nothing else." },
    ]);

    return NextResponse.json({
      connected: true,
      message: `Connected to ${llmConfig.provider} (${llmConfig.model})`,
      response: response.slice(0, 50),
    });
  } catch (err) {
    return NextResponse.json(
      { connected: false, message: err instanceof Error ? err.message : "Internal server error" },
      { status: 500 }
    );
  }
}
