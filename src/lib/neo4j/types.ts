export interface Neo4jNode {
  id: string;
  name: string;
  type: string;
  sessionId: string;
  sentiment?: string;
  sentimentSignal?: string;
}

export interface Neo4jRelationship {
  fromName: string;
  toName: string;
  type: string;
  sessionId: string;
}
