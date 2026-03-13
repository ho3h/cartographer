import { NextRequest, NextResponse } from "next/server";
import { updateSessionTitle } from "@/lib/neo4j/queries";
import { createProvider } from "@/lib/llm/provider-factory";
import type { LLMConfig, LLMMessage } from "@/lib/llm/types";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  const { sessionId } = await params;
  try {
    const { llmConfig, text } = (await req.json()) as { llmConfig: LLMConfig, text: string };

    if (!text || !text.trim()) {
      return NextResponse.json({ title: "New Session" });
    }

    const provider = createProvider(llmConfig);
    const llmMessages: LLMMessage[] = [
      {
        role: "system",
        content: "You are generating a short, extremely concise title for a session based on the user's initial input. Generate a 2-4 word title that captures the core topic. Do NOT use quotes. Do NOT use punctuation. Return ONLY the title text.",
      },
      {
        role: "user",
        content: text.slice(0, 1000), // Limit to avoid massive context
      },
    ];

    let newTitle = await provider.complete(llmMessages);
    newTitle = newTitle.replace(/^["'](.*)["']$/, '$1').trim(); // Strip quotes just in case
    if (newTitle.length > 50) newTitle = newTitle.slice(0, 50) + "..."; // Failsafe

    await updateSessionTitle(sessionId, newTitle);

    return NextResponse.json({ title: newTitle });
  } catch (err) {
    console.error("Failed to generate title:", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Internal server error" }, { status: 500 });
  }
}
