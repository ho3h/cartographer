import { z } from "zod";
import type { OrchestratorOutput, ExtractionResult } from "./types";

const SentimentEnum = z.enum([
  "frustrated",
  "excited",
  "neutral",
  "proud",
  "anxious",
  "conflicted",
  "resigned",
  "curious",
]);

const EntityStatusEnum = z.enum(["decided", "open", "constraint", "goal", "assumption"]);
const PriorityEnum = z.enum(["high", "medium", "low"]);

const RelationshipSchema = z.object({
  from: z.string(),
  to: z.string(),
  type: z.string(),
  description: z.string().optional(),
  sentiment: SentimentEnum.optional(),
  sentimentSignal: z.string().nullable().optional(),
  confidence: z.number().min(0).max(1).optional(),
});

const ExtractionDataSchema = z.object({
  entities: z.array(
    z.object({
      name: z.string(),
      type: z.string(),
      description: z.string().optional(),
      userQuote: z.string().optional(),
      status: EntityStatusEnum.optional(),
      priority: PriorityEnum.optional(),
      sentiment: SentimentEnum.optional(),
      sentimentSignal: z.string().nullable().optional(),
      sentimentIntensity: z.number().min(0).max(1).optional(),
      confidence: z.number().min(0).max(1).optional(),
      aliases: z.array(z.string()).optional(),
      parentType: z.string().optional(),
      typeHypotheses: z
        .array(
          z.object({
            type: z.string(),
            confidence: z.number().min(0).max(1),
            evidence: z.string(),
          })
        )
        .optional(),
    })
  ),
  relationships: z.array(RelationshipSchema),
  ontologyChanges: z
    .array(
      z.object({
        action: z.enum(["merge", "rename", "create"]),
        type: z.string(),
        mergeInto: z.string().optional(),
        reason: z.string(),
      })
    )
    .optional(),
  branchOptions: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        description: z.string(),
      })
    )
    .optional(),
  inferredRelationships: z.array(RelationshipSchema).optional(),
});

// Legacy format: single JSON blob with both response and extraction
const LegacyExtractionSchema = z.object({
  response: z.string(),
  extraction: ExtractionDataSchema,
});

const EXTRACTION_DELIMITER = /---\s*EXTRACTION\s*---/;

function normalizeRelationship(r: z.infer<typeof RelationshipSchema>) {
  return {
    ...r,
    description: r.description ?? undefined,
    sentiment: r.sentiment || undefined,
    sentimentSignal: r.sentimentSignal ?? undefined,
    confidence: r.confidence ?? undefined,
  };
}

function normalizeExtractionResult(
  parsed: z.infer<typeof ExtractionDataSchema>
): ExtractionResult {
  return {
    entities: parsed.entities.map((e) => ({
      ...e,
      description: e.description ?? undefined,
      userQuote: e.userQuote ?? undefined,
      status: e.status ?? undefined,
      priority: e.priority ?? undefined,
      sentiment: e.sentiment || undefined,
      sentimentSignal: e.sentimentSignal ?? undefined,
      sentimentIntensity: e.sentimentIntensity,
      confidence: e.confidence ?? undefined,
      aliases: e.aliases ?? undefined,
      parentType: e.parentType ?? undefined,
      typeHypotheses: e.typeHypotheses ?? undefined,
    })),
    relationships: parsed.relationships.map(normalizeRelationship),
    ontologyChanges: parsed.ontologyChanges,
    branchOptions: parsed.branchOptions,
    inferredRelationships: parsed.inferredRelationships?.map(normalizeRelationship),
  };
}

/**
 * Split raw LLM output into conversational text and extraction JSON
 * using the ---EXTRACTION--- delimiter. Falls back to legacy JSON parsing.
 */
export function splitStreamOutput(rawOutput: string): {
  conversationalResponse: string;
  extractionJson: string | null;
} {
  const delimiterMatch = rawOutput.match(EXTRACTION_DELIMITER);
  if (delimiterMatch && delimiterMatch.index !== undefined) {
    const conversationalResponse = rawOutput
      .slice(0, delimiterMatch.index)
      .trim();
    const extractionJson = rawOutput
      .slice(delimiterMatch.index + delimiterMatch[0].length)
      .trim();
    return { conversationalResponse, extractionJson };
  }
  return { conversationalResponse: rawOutput, extractionJson: null };
}

/**
 * Parse extraction JSON from the post-delimiter portion of the LLM output.
 */
export function parseExtractionJson(json: string): ExtractionResult {
  const jsonMatch = json.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    return { entities: [], relationships: [] };
  }

  try {
    const parsed = ExtractionDataSchema.parse(JSON.parse(jsonMatch[0]));
    return normalizeExtractionResult(parsed);
  } catch {
    console.warn("Failed to parse extraction JSON");
    return { entities: [], relationships: [] };
  }
}

/**
 * Parse the full LLM output into an OrchestratorOutput.
 * Supports two formats:
 * 1. Two-phase: conversational text + ---EXTRACTION--- delimiter + JSON
 * 2. Legacy: single JSON blob with "response" and "extraction" fields
 */
export function parseExtraction(rawLLMOutput: string): OrchestratorOutput {
  // Try two-phase delimiter format first
  const { conversationalResponse, extractionJson } =
    splitStreamOutput(rawLLMOutput);
  if (extractionJson) {
    const extraction = parseExtractionJson(extractionJson);
    return { conversationalResponse, extraction };
  }

  // Fallback: try legacy single JSON blob format
  try {
    const parsed = LegacyExtractionSchema.parse(JSON.parse(rawLLMOutput));
    return {
      conversationalResponse: parsed.response,
      extraction: normalizeExtractionResult(parsed.extraction),
    };
  } catch {
    // Fall through
  }

  // Try extracting JSON from markdown code blocks or mixed text
  const jsonMatch = rawLLMOutput.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const parsed = LegacyExtractionSchema.parse(JSON.parse(jsonMatch[0]));
      return {
        conversationalResponse: parsed.response,
        extraction: normalizeExtractionResult(parsed.extraction),
      };
    } catch {
      // Fall through to fallback
    }
  }

  // Last resort: treat the whole thing as conversational, no extraction
  console.warn("Failed to parse LLM extraction, using raw text as response");
  return {
    conversationalResponse: rawLLMOutput,
    extraction: { entities: [], relationships: [] },
  };
}
