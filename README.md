# Cartographer

**Map how you think. Visualize it as a living neural network.**

Cartographer is an AI-powered knowledge extraction tool that conducts deep, conversational interviews and converts them into a queryable knowledge graph stored in Neo4j. The graph renders in real time as a 3D neural synapse visualization — neurons coalesce into existence, axon connections grow organically, and synaptic particles stream along relationships.

No fixed schema. No predefined ontology. The graph structure emerges from what you say.

The result is a **thought cloud** — a persistent, structured knowledge artifact that any AI agent can use to understand how you think, work, and create.

## Quick Start

### Prerequisites

- [Node.js](https://nodejs.org/) 18+
- An API key for [Google Gemini](https://aistudio.google.com/), or [Ollama](https://ollama.com/) running locally
- Neo4j is **auto-provisioned** on startup — no manual database setup required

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

On first run, the Neo4j binary and JRE are downloaded and cached via [`neo4j-local`](https://github.com/johnymontana/neo4j-local) (~500 MB). Subsequent starts take ~5-10 seconds.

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

### Live Knowledge Extraction
- **Real-time entity & relationship extraction** — Zod-validated extraction with smart entity resolution (fuzzy matching, acronym detection, alias tracking, confidence-scored type hypotheses)
- **Emergent dynamic ontology** — entity and relationship types are first-class graph nodes that evolve as the conversation progresses; no predefined schema required
- **Two-phase LLM output** — conversational response streams to you in real time while structured JSON extraction buffers behind a delimiter
- **Post-session consolidation** — after you finish, the LLM reviews the full graph to merge duplicates, normalize types, and infer missing connections

### Input Modes
- **Voice: "Let me talk"** — monologue mode with adaptive chunked extraction
- **Voice: "Ask me questions"** — Q&A mode where the AI drives the interview
- **Text input** — type directly in the chat overlay
- **Recording replay** — load audio files (transcribed via Whisper) or text files and replay through the extraction pipeline

### Visualization
- **3D neural synapse view** (default) — InstancedMesh neurons with custom GLSL shaders, CatmullRom tube axon connections with growth animation, 15K GPU-pooled particle streams, L-system dendrites, Bloom + Vignette post-processing
- **Topographic map view** — terrain-based visualization with heightmaps, rivers, territory labels, and sentiment color mapping
- **Whiteboard view** (experimental) — Excalidraw-based 2D graph layout

### Intelligence
- **Sentiment tracking** — 8 dimensions (frustrated, excited, curious, anxious, conflicted, resigned, proud, neutral) with intensity scores, tracked per entity
- **Gap analysis** — identifies unexplored knowledge regions adjacent to what's been mapped, surfacing what the AI hasn't asked yet

### Export
| Format | Extension | Description |
|--------|-----------|-------------|
| Cypher | `.cypher` | Neo4j CREATE statements, re-importable into any instance |
| JSON-LD | `.jsonld` | Linked data with schema.org vocabulary |
| GraphML | `.graphml` | XML graph format for Gephi, yEd, etc. |
| Structured Prompt | `.md` | Markdown optimized for LLM context windows |
| Thought Cloud | `.md` | AI-generated session summary for downstream agents |
| Screenshot | `.png` | PNG capture of the 3D visualization |

### Other
- **Session management** — create, resume, search, and delete sessions with entity/message counts
- **Node detail panel** — click any entity to inspect its properties, types, sentiment, and relationships
- **Debug mode** — structured session-scoped logging with a collapsible debug panel and Neo4j-persisted logs

## Tech Stack

- **Framework**: Next.js 16 (App Router), TypeScript, React 19
- **3D Visualization**: Three.js via @react-three/fiber + @react-three/drei + custom GLSL shaders
- **Graph Database**: Neo4j (Bolt driver, auto-provisioned via neo4j-local)
- **LLM Providers**: Google Gemini, Ollama (pluggable adapter interface)
- **State Management**: Zustand
- **Styling**: Tailwind CSS v4
- **Validation**: Zod

## Documentation

- [Vision & Design](docs/vision.md) — the full design document
- [Architecture](docs/architecture.md) — system architecture and data flow
- [Continuity](docs/continuity.md) — implementation details and current state
- [Debugging](docs/debugging.md) — debug mode and troubleshooting

## Contributing

Contributions welcome. Please [open an issue](https://github.com/ho3h/cartographer/issues) first to discuss what you'd like to change.

## License

[MIT](LICENSE)
