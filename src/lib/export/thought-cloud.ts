import type { GraphNode, GraphEdge } from "@/types";
import type { LLMConfig } from "@/lib/llm/types";
import { createProvider } from "@/lib/llm/provider-factory";

const THOUGHT_CLOUD_PROMPT = `You are a knowledge cartographer. Your job is to produce a compressed, agent-readable summary of a knowledge mapping session.

You will receive:
1. A graph of entities and relationships extracted from a conversation
2. The conversation transcript

Produce a structured briefing document that any AI agent could read to quickly understand:

## Core Map
What are the key concepts and how do they connect? Describe the structure in 3-5 sentences. Focus on the architecture of the ideas, not individual facts.

## Emotional Landscape
Where is frustration, excitement, anxiety, pride? What do the sentiments reveal about priorities and pain points? 2-3 sentences.

## Gaps & Unknowns
What was NOT explored? What questions remain unanswered? What adjacent territory is unmapped? Bullet list, 3-5 items.

## Decision Points
What trade-offs, tensions, or choices emerged? What remains unresolved? 2-3 items.

## Actionable Insights
If an agent needed to act on this knowledge, what are the top 3-5 things it should know or do?

Keep the entire document under 500 words. Be dense, precise, and useful. No fluff.`;

export async function generateThoughtCloud(
  nodes: GraphNode[],
  edges: GraphEdge[],
  messages: { role: string; content: string }[],
  llmConfig: LLMConfig
): Promise<string> {
  // Build graph context
  const nodeDescriptions = nodes
    .map((n) => {
      let desc = `- ${n.name} (${n.type})`;
      if (n.sentiment && n.sentiment !== "neutral") {
        desc += ` [${n.sentiment}`;
        if (n.sentimentIntensity != null) desc += ` ${Math.round(n.sentimentIntensity * 100)}%`;
        desc += "]";
      }
      return desc;
    })
    .join("\n");

  const edgeDescriptions = edges
    .map((e) => {
      let desc = `- ${e.source} -[${e.type}]-> ${e.target}`;
      if (e.sentiment) desc += ` [${e.sentiment}]`;
      return desc;
    })
    .join("\n");

  const graphContext = `## Graph (${nodes.length} entities, ${edges.length} relationships)

Entities:
${nodeDescriptions || "(none)"}

Relationships:
${edgeDescriptions || "(none)"}`;

  // Build conversation context (truncate if very long)
  const conversationLines = messages
    .map((m) => `${m.role === "user" ? "Human" : "Cartographer"}: ${m.content}`)
    .join("\n\n");

  const maxConversationChars = 8000;
  const conversationContext =
    conversationLines.length > maxConversationChars
      ? conversationLines.slice(0, maxConversationChars) + "\n\n[...truncated]"
      : conversationLines;

  const userMessage = `${graphContext}

## Conversation Transcript
${conversationContext}

Generate the thought cloud briefing document.`;

  const provider = createProvider(llmConfig);
  return provider.complete([
    { role: "system", content: THOUGHT_CLOUD_PROMPT },
    { role: "user", content: userMessage },
  ]);
}
