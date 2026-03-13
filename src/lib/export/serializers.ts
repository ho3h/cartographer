import type { GraphNode, GraphEdge, Session } from "@/types";

// --- Cypher Export ---
// Generates CREATE/MERGE statements re-importable into any Neo4j instance

export function toCypher(
  nodes: GraphNode[],
  edges: GraphEdge[],
  session: Session
): string {
  const lines: string[] = [
    `// Cartographer Export — "${session.title}"`,
    `// Session: ${session.id}`,
    `// Exported: ${new Date().toISOString()}`,
    "",
    `CREATE (s:CRT_Session {id: "${esc(session.id)}", title: "${esc(session.title)}", createdAt: datetime(), status: "${esc(session.status)}"})`,
    "",
  ];

  for (const node of nodes) {
    const props = [
      `name: "${esc(node.name)}"`,
      `type: "${esc(node.type)}"`,
    ];
    if (node.sentiment) props.push(`sentiment: "${esc(node.sentiment)}"`);
    if (node.sentimentSignal) props.push(`sentimentSignal: "${esc(node.sentimentSignal)}"`);
    if (node.sentimentIntensity != null) props.push(`sentimentIntensity: ${node.sentimentIntensity}`);

    lines.push(`CREATE (${varName(node.name)}:CRT_Entity {${props.join(", ")}})`);
    lines.push(`CREATE (s)-[:HAS_ENTITY]->(${varName(node.name)})`);
  }

  if (edges.length > 0) {
    lines.push("");
    for (const edge of edges) {
      const props = [`type: "${esc(edge.type)}"`];
      if (edge.sentiment) props.push(`sentiment: "${esc(edge.sentiment)}"`);
      if (edge.sentimentSignal) props.push(`sentimentSignal: "${esc(edge.sentimentSignal)}"`);

      lines.push(
        `CREATE (${varName(edge.source)})-[:CRT_REL {${props.join(", ")}}]->(${varName(edge.target)})`
      );
    }
  }

  lines.push("", ";");
  return lines.join("\n");
}

// --- JSON-LD Export ---

export function toJsonLd(
  nodes: GraphNode[],
  edges: GraphEdge[],
  session: Session
): string {
  const doc = {
    "@context": {
      "@vocab": "https://schema.org/",
      crt: "https://cartographer.dev/ontology/",
      name: "https://schema.org/name",
      sentiment: "crt:sentiment",
      sentimentIntensity: "crt:sentimentIntensity",
    },
    "@id": `crt:session/${session.id}`,
    "@type": "crt:KnowledgeMap",
    name: session.title,
    dateCreated: session.createdAt,
    status: session.status,
    hasPart: nodes.map((node) => {
      const entity: Record<string, unknown> = {
        "@id": `crt:entity/${encodeURIComponent(node.name)}`,
        "@type": [`crt:${node.type}`, "Thing"],
        name: node.name,
      };
      if (node.sentiment) entity.sentiment = node.sentiment;
      if (node.sentimentIntensity != null) entity.sentimentIntensity = node.sentimentIntensity;
      if (node.sentimentSignal) entity["crt:sentimentSignal"] = node.sentimentSignal;
      return entity;
    }),
    "crt:relationships": edges.map((edge) => {
      const rel: Record<string, unknown> = {
        "@type": `crt:${edge.type}`,
        "crt:from": { "@id": `crt:entity/${encodeURIComponent(edge.source)}` },
        "crt:to": { "@id": `crt:entity/${encodeURIComponent(edge.target)}` },
      };
      if (edge.sentiment) rel.sentiment = edge.sentiment;
      return rel;
    }),
  };

  return JSON.stringify(doc, null, 2);
}

// --- GraphML Export ---

export function toGraphMl(
  nodes: GraphNode[],
  edges: GraphEdge[],
  session: Session
): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<graphml xmlns="http://graphml.graphstruct.org/graphml"',
    '         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"',
    '         xsi:schemaLocation="http://graphml.graphstruct.org/graphml http://graphml.graphstruct.org/xmlns/1.0/graphml.xsd">',
    '  <key id="name" for="node" attr.name="name" attr.type="string"/>',
    '  <key id="type" for="node" attr.name="type" attr.type="string"/>',
    '  <key id="sentiment" for="all" attr.name="sentiment" attr.type="string"/>',
    '  <key id="sentimentIntensity" for="node" attr.name="sentimentIntensity" attr.type="double"/>',
    '  <key id="relType" for="edge" attr.name="relType" attr.type="string"/>',
    `  <graph id="${xmlEsc(session.id)}" edgedefault="directed">`,
  ];

  for (const node of nodes) {
    lines.push(`    <node id="${xmlEsc(node.name)}">`);
    lines.push(`      <data key="name">${xmlEsc(node.name)}</data>`);
    lines.push(`      <data key="type">${xmlEsc(node.type)}</data>`);
    if (node.sentiment) lines.push(`      <data key="sentiment">${xmlEsc(node.sentiment)}</data>`);
    if (node.sentimentIntensity != null) lines.push(`      <data key="sentimentIntensity">${node.sentimentIntensity}</data>`);
    lines.push("    </node>");
  }

  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i];
    lines.push(`    <edge id="e${i}" source="${xmlEsc(edge.source)}" target="${xmlEsc(edge.target)}">`);
    lines.push(`      <data key="relType">${xmlEsc(edge.type)}</data>`);
    if (edge.sentiment) lines.push(`      <data key="sentiment">${xmlEsc(edge.sentiment)}</data>`);
    lines.push("    </edge>");
  }

  lines.push("  </graph>");
  lines.push("</graphml>");
  return lines.join("\n");
}

// --- Structured Prompt Export ---
// Markdown optimized for LLM context windows

export function toStructuredPrompt(
  nodes: GraphNode[],
  edges: GraphEdge[],
  session: Session
): string {
  const sections: string[] = [
    `# Knowledge Map: ${session.title}`,
    "",
    `Session: ${session.id}  `,
    `Status: ${session.status}  `,
    `Created: ${session.createdAt}  `,
    `Exported: ${new Date().toISOString()}`,
    "",
  ];

  // Group entities by type
  const byType = new Map<string, GraphNode[]>();
  for (const node of nodes) {
    const list = byType.get(node.type) || [];
    list.push(node);
    byType.set(node.type, list);
  }

  sections.push("## Entities");
  sections.push("");
  for (const [type, typeNodes] of byType) {
    sections.push(`### ${type}`);
    for (const node of typeNodes) {
      let line = `- **${node.name}**`;
      if (node.sentiment && node.sentiment !== "neutral") {
        line += ` (${node.sentiment}`;
        if (node.sentimentIntensity != null) line += ` ${Math.round(node.sentimentIntensity * 100)}%`;
        line += ")";
      }
      if (node.sentimentSignal) line += ` — ${node.sentimentSignal}`;
      sections.push(line);
    }
    sections.push("");
  }

  if (edges.length > 0) {
    sections.push("## Relationships");
    sections.push("");
    for (const edge of edges) {
      let line = `- ${edge.source} **${edge.type}** ${edge.target}`;
      if (edge.sentiment && edge.sentiment !== "neutral") {
        line += ` (${edge.sentiment})`;
      }
      sections.push(line);
    }
    sections.push("");
  }

  // Ontology summary
  const types = [...byType.keys()];
  sections.push("## Ontology");
  sections.push("");
  sections.push(`Types: ${types.join(", ")}`);
  sections.push(`Entities: ${nodes.length}`);
  sections.push(`Relationships: ${edges.length}`);

  return sections.join("\n");
}

// --- Helpers ---

function esc(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function xmlEsc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function varName(name: string): string {
  // Convert entity name to a valid Cypher variable name
  return name
    .replace(/[^a-zA-Z0-9]/g, "_")
    .replace(/^(\d)/, "_$1")
    .toLowerCase();
}

export type ExportFormat = "cypher" | "jsonld" | "graphml" | "prompt";

export const EXPORT_FORMATS: Record<ExportFormat, {
  label: string;
  contentType: string;
  extension: string;
  serialize: (nodes: GraphNode[], edges: GraphEdge[], session: Session) => string;
}> = {
  cypher: {
    label: "Cypher (Neo4j)",
    contentType: "text/plain",
    extension: "cypher",
    serialize: toCypher,
  },
  jsonld: {
    label: "JSON-LD",
    contentType: "application/ld+json",
    extension: "jsonld",
    serialize: toJsonLd,
  },
  graphml: {
    label: "GraphML",
    contentType: "application/xml",
    extension: "graphml",
    serialize: toGraphMl,
  },
  prompt: {
    label: "Structured Prompt",
    contentType: "text/markdown",
    extension: "md",
    serialize: toStructuredPrompt,
  },
};
