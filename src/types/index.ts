export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: number;
  isReflection?: boolean;
}

export interface BranchOption {
  id: string;
  label: string;
  description: string;
}

export interface Session {
  id: string;
  title: string;
  createdAt: string;
  status: "active" | "completed";
  entityCount?: number;
  messageCount?: number;
}

export type SentimentValue =
  | "frustrated"
  | "excited"
  | "neutral"
  | "proud"
  | "anxious"
  | "conflicted"
  | "resigned"
  | "curious";

export interface GraphNode {
  id: string;
  name: string;
  type: string;
  description?: string;
  sentiment?: SentimentValue;
  sentimentSignal?: string;
  sentimentIntensity?: number;
  lastExchangeIndex?: number;
  x?: number;
  y?: number;
  z?: number;
}

export interface GraphEdge {
  source: string;
  target: string;
  type: string;
  description?: string;
  sentiment?: string;
  sentimentSignal?: string;
}

export interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface TerrainBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  width: number;
  depth: number;
}
