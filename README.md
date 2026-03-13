# Cartographer

**Map how you think. Visualize it as a living neural network.**

Cartographer is an AI-powered knowledge extraction tool that conducts deep, conversational interviews and converts them into a queryable knowledge graph stored in Neo4j. The graph renders in real time as a 3D neural synapse visualization — neurons coalesce into existence, axon connections grow organically, and synaptic particles stream along relationships.

The result is a **thought cloud** — a persistent, structured knowledge artifact that any AI agent can use to understand how you think, work, and create.

## Quick Start

### Prerequisites

- [Node.js](https://nodejs.org/) 18+
- An API key for [Google Gemini](https://aistudio.google.com/), or [Ollama](https://ollama.com/) running locally

### Setup

```bash
git clone https://github.com/ho3h/cartographer.git
cd cartographer
npm install

# Configure environment
cp .env.example .env.local
# Edit .env.local with your LLM API key

npm run dev
```

Neo4j is **auto-provisioned** on startup via [`neo4j-local`](https://github.com/johnymontana/neo4j-local) — no manual database setup required. On first run, the Neo4j binary and JRE are downloaded and cached (~500 MB). Subsequent starts take ~5-10 seconds.

Open [http://localhost:3000](http://localhost:3000), then go to [/settings](http://localhost:3000/settings) to select your LLM provider and model. Settings are stored in your browser's localStorage — API keys never leave your machine.

#### Using an external Neo4j instance

If you prefer to manage Neo4j yourself (e.g. Neo4j Desktop, Docker, or AuraDB), set these env vars in `.env.local` and the auto-provisioner will be skipped:

```bash
NEO4J_URI=bolt://localhost:7687
NEO4J_USER=neo4j
NEO4J_PASSWORD=your-password
```

If port 7687 is already occupied when the app starts, Cartographer will connect to whatever is running there.

## Features

- **3D neural synapse visualization** — InstancedMesh neurons, tube axon connections with growth animation, 15K GPU particle streams, L-system dendrites, Bloom + Vignette post-processing
- **Voice interview modes** — "Let me talk" (monologue with adaptive chunked extraction) and "Ask me questions" (Q&A) via Web Speech API
- **Real-time knowledge extraction** — Zod-validated entity/relationship extraction with smart entity resolution (fuzzy matching, acronyms, aliases, confidence scoring)
- **Post-session consolidation** — LLM reviews the full graph to merge duplicates, normalize relationship types, and infer missing connections
- **Emergent schema** — ontology types are first-class graph nodes that evolve as the conversation progresses; entities carry probabilistic type hypotheses
- **Sentiment tracking** — 8 dimensions (frustrated, excited, curious, etc.) with intensity, tracked per-entity
- **Multi-format export** — Cypher, JSON-LD, GraphML, structured prompt, thought cloud, PNG screenshot
- **Session management** — create, resume, search, and delete sessions with entity/message counts
- **Multiple LLM providers** — Gemini, Ollama with a unified adapter interface
- **Gap analysis** — identifies unexplored knowledge regions adjacent to what's been mapped
- **Recording replay** — load audio (Whisper) or text files and replay through the extraction pipeline
- **Debug mode** — structured logging with a collapsible debug panel and Neo4j-persisted logs

## Tech Stack

- **Framework**: Next.js 16 (App Router), TypeScript, React 19
- **3D Visualization**: Three.js via @react-three/fiber + @react-three/drei
- **Graph Database**: Neo4j (Bolt driver)
- **State Management**: Zustand
- **Styling**: Tailwind CSS v4 + custom GLSL shaders
- **Validation**: Zod

## Export Formats

| Format | Extension | Description |
|--------|-----------|-------------|
| Cypher | `.cypher` | Neo4j CREATE statements, re-importable into any instance |
| JSON-LD | `.jsonld` | Linked data with schema.org vocabulary |
| GraphML | `.graphml` | XML graph format for Gephi, yEd, etc. |
| Structured Prompt | `.md` | Markdown optimized for LLM context windows |
| Thought Cloud | `.md` | AI-generated session summary for downstream agents |
| Screenshot | `.png` | PNG capture of the 3D visualization |

## Documentation

- [Vision & Design](docs/vision.md) — the full design document
- [Architecture](docs/architecture.md) — system architecture and data flow
- [Continuity](docs/continuity.md) — implementation details and current state
- [Debugging](docs/debugging.md) — debug mode and troubleshooting

## Contributing

Contributions welcome. Please [open an issue](https://github.com/ho3h/cartographer/issues) first to discuss what you'd like to change.

## License

[MIT](LICENSE)
