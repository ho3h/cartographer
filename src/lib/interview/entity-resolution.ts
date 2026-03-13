import type { ExtractionResult, ExtractedEntity } from "./types";

/**
 * Levenshtein distance between two strings.
 */
function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));

  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] =
        a[i - 1] === b[j - 1]
          ? dp[i - 1][j - 1]
          : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[m][n];
}

/**
 * Normalized similarity score between 0 and 1 (1 = identical).
 */
function fuzzyMatch(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - levenshtein(a, b) / maxLen;
}

/**
 * Extract likely acronym from a multi-word name.
 * e.g., "Massachusetts Institute of Technology" → "MIT"
 */
function toAcronym(name: string): string {
  const words = name.split(/\s+/).filter((w) => w.length > 2 || w[0] === w[0].toUpperCase());
  if (words.length < 2) return "";
  return words
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

/**
 * Check if two entity names likely refer to the same thing.
 */
export function areEntityNamesEquivalent(a: string, b: string): boolean {
  const aLower = a.toLowerCase().trim();
  const bLower = b.toLowerCase().trim();

  // Exact match (case-insensitive)
  if (aLower === bLower) return true;

  // Fuzzy match (high threshold)
  if (fuzzyMatch(aLower, bLower) >= 0.85) return true;

  // Acronym detection: check if one is an acronym of the other
  const aAcronym = toAcronym(a);
  const bAcronym = toAcronym(b);
  if (aAcronym && aAcronym.toLowerCase() === bLower) return true;
  if (bAcronym && bAcronym.toLowerCase() === aLower) return true;

  // Substring: one is contained in the other (for short names embedded in longer ones)
  // Only if the shorter string is at least 4 chars (avoid false positives)
  if (aLower.length >= 4 && bLower.includes(aLower)) return true;
  if (bLower.length >= 4 && aLower.includes(bLower)) return true;

  return false;
}

export interface ResolvedEntity {
  canonicalName: string;
  aliases: string[];
  type: string;
  description?: string;
  mentionCount: number;
}

/**
 * Find a matching entity in the resolved set.
 */
function findMatchingEntity(
  name: string,
  resolved: ResolvedEntity[]
): ResolvedEntity | null {
  for (const entity of resolved) {
    if (areEntityNamesEquivalent(name, entity.canonicalName)) return entity;
    for (const alias of entity.aliases) {
      if (areEntityNamesEquivalent(name, alias)) return entity;
    }
  }
  return null;
}

/**
 * Merge new extraction entities with an existing resolved entity set.
 * Returns the deduplicated extraction and an alias map for relationship fixup.
 */
export function deduplicateExtraction(
  extraction: ExtractionResult,
  existingEntityNames: string[]
): { result: ExtractionResult; aliasMap: Map<string, string> } {
  const aliasMap = new Map<string, string>(); // newName → canonicalName
  const resolved: ResolvedEntity[] = existingEntityNames.map((name) => ({
    canonicalName: name,
    aliases: [],
    type: "",
    mentionCount: 1,
  }));

  const deduplicatedEntities: ExtractedEntity[] = [];

  for (const entity of extraction.entities) {
    const match = findMatchingEntity(entity.name, resolved);

    if (match) {
      // Map this name to the canonical name
      if (entity.name !== match.canonicalName) {
        aliasMap.set(entity.name, match.canonicalName);
        // Add as alias if not already known
        if (!match.aliases.includes(entity.name)) {
          match.aliases.push(entity.name);
        }
      }
      match.mentionCount++;

      // Still emit the entity with canonical name (for description updates etc.)
      deduplicatedEntities.push({
        ...entity,
        name: match.canonicalName,
        aliases: [
          ...(entity.aliases || []),
          ...match.aliases.filter((a) => a !== match.canonicalName),
        ],
      });
    } else {
      // New entity — add to resolved set
      resolved.push({
        canonicalName: entity.name,
        aliases: entity.aliases || [],
        type: entity.type,
        description: entity.description,
        mentionCount: 1,
      });
      deduplicatedEntities.push(entity);
    }
  }

  // Fix up relationship references using alias map
  const fixName = (name: string) => aliasMap.get(name) || name;
  const deduplicatedRelationships = extraction.relationships.map((r) => ({
    ...r,
    from: fixName(r.from),
    to: fixName(r.to),
  }));

  const deduplicatedInferred = extraction.inferredRelationships?.map((r) => ({
    ...r,
    from: fixName(r.from),
    to: fixName(r.to),
  }));

  return {
    result: {
      ...extraction,
      entities: deduplicatedEntities,
      relationships: deduplicatedRelationships,
      inferredRelationships: deduplicatedInferred,
    },
    aliasMap,
  };
}
