export type SentimentValue =
  | "frustrated"
  | "excited"
  | "neutral"
  | "proud"
  | "anxious"
  | "conflicted"
  | "resigned"
  | "curious";

export interface SentimentData {
  value: SentimentValue;
  intensity?: number; // 0.0 - 1.0
  signal: string;
}

export interface TypeHypothesis {
  type: string;
  confidence: number;
  evidence: string;
}

export interface ExtractedEntity {
  name: string;
  type: string;
  description?: string;
  userQuote?: string;
  status?: "decided" | "open" | "constraint" | "goal" | "assumption";
  priority?: "high" | "medium" | "low";
  sentiment?: SentimentValue;
  sentimentSignal?: string;
  sentimentIntensity?: number;
  confidence?: number; // 0.0 - 1.0
  aliases?: string[];
  parentType?: string;
  typeHypotheses?: TypeHypothesis[];
}

export interface ExtractedRelationship {
  from: string;
  to: string;
  type: string;
  description?: string;
  sentiment?: SentimentValue;
  sentimentSignal?: string;
  confidence?: number; // 0.0 - 1.0
}

export interface OntologyChange {
  action: "merge" | "rename" | "create";
  type: string;
  mergeInto?: string;
  reason: string;
}

export interface BranchOption {
  id: string;
  label: string;
  description: string;
}

export interface ExtractionResult {
  entities: ExtractedEntity[];
  relationships: ExtractedRelationship[];
  ontologyChanges?: OntologyChange[];
  branchOptions?: BranchOption[];
  inferredRelationships?: ExtractedRelationship[];
}

export interface OrchestratorOutput {
  conversationalResponse: string;
  extraction: ExtractionResult;
}

export interface GraphDelta {
  newNodes: { id: string; name: string; type: string; description?: string; sentiment?: string; sentimentSignal?: string; sentimentIntensity?: number; lastExchangeIndex?: number; confidence?: number; aliases?: string[] }[];
  newEdges: { source: string; target: string; type: string; description?: string; sentiment?: string; sentimentSignal?: string; confidence?: number }[];
  updatedNodes: { id: string; description?: string; sentiment?: string; sentimentSignal?: string; sentimentIntensity?: number; lastExchangeIndex?: number }[];
}

export type InterviewStreamEvent =
  | { type: "text"; text: string }
  | { type: "thinking" }
  | { type: "extraction_complete" }
  | { type: "graph_delta"; delta: GraphDelta }
  | { type: "branch_options"; options: BranchOption[] }
  | { type: "reflection" }
  | { type: "chunk_extracted"; chunkIndex: number }
  | { type: "consolidation_complete" }
  | { type: "error"; message: string };

export interface TranscriptEntry {
  id: string;
  text: string;
  timestamp: number;
  isFinal: boolean;
}
