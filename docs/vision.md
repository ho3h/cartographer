# Cartographer

**An AI that interviews you to map how you think, work, and create — then renders your knowledge as a living, explorable terrain.**

---

## The Problem

LLMs are powerful executors but blind planners. The gap between what an AI *can* build and what you *actually need* isn't a technology problem — it's a cartography problem. The AI doesn't have a map of your world.

Current planning workflows ask shallow questions: "What do you want to build?" "What's the tech stack?" These produce shallow outputs. The LLM never learns *why* you make the decisions you make, *what* you're actually optimizing for, *where* the friction lives, or *how* your creative process actually flows when nobody's watching.

Cartographer closes that gap. It conducts deep, curiosity-driven interviews that feel like the best conversation you've ever had about your work — and it converts everything you say into a rich, structured knowledge graph that any AI agent can use to build *exactly* what you need.

The thesis: as execution becomes trivial with LLMs, the quality of thinking is everything. Cartographer is a tool for thinking out loud — and getting a map back.

---

## The Experience

### What It Feels Like

You open Cartographer. The screen is mostly dark — a vast, unexplored space. A single prompt appears:

> *"What are we exploring today?"*

You say (or type): "How I build customer case studies."

The AI responds warmly, curiously. Not with a checklist. With a real question — the kind a brilliant colleague would ask if they genuinely wanted to understand your craft. Something like: *"When you first hear about a customer success, what's the signal that tells you this could be a great story?"*

You answer. And as you speak, something begins to appear in the dark space beside the conversation. A soft glow. A contour line. The faintest suggestion of terrain forming from nothing.

The AI asks another question. The terrain grows. A ridge emerges — that's your editorial process. A valley forms — that's the approval bottleneck you just described. Paths connect them. The landscape of your knowledge is materializing in real time, built from your own words.

This isn't a questionnaire. It's an exploration. The AI's rhythm shifts — sometimes one deep question, sometimes offering you two or three threads to pull ("We could go deeper into how you choose which customers to feature, or explore what happens after the story ships — what feels more interesting?"). It reads the room. It probes contradictions gently. It periodically pauses to reflect back what it's understood, giving you the chance to correct, expand, or redirect.

The session ends when it ends — either you decide you're done, or the AI senses the terrain is well-mapped and suggests wrapping up. You're left with a living map of your knowledge and a structured graph that any AI agent can read.

### Core Interaction Principles

**Playfulness over productivity.** This should feel like creative play, not work. The best insights come from abstract, wandering conversations — not structured interviews. The AI should encourage tangents, what-ifs, and half-formed thoughts. These are often where the richest signal lives.

**Varied rhythm.** The interview shouldn't feel monotonous. The AI alternates between single deep questions, choose-your-own-adventure branching moments ("Which of these threads interests you more?"), and reflection pauses where it synthesizes what it's heard. This keeps the experience engaging over long sessions.

**Reflection and validation.** Periodically, the AI offers a synthesis: "Here's what I'm understanding so far..." The user can correct, expand, or redirect. This builds trust and accuracy, and gives the user the powerful experience of feeling genuinely *heard* and *understood*.

**Emotional intelligence.** The AI picks up on how the user *feels* about parts of their workflow. Frustration, pride, anxiety, excitement — these are encoded into the graph as sentiment. When an agent later reads this graph, it knows not just *what* to automate but *what the user most wants automated* — the painful parts.

**Natural endings.** The user can stop anytime. But the AI also monitors for diminishing returns and can suggest wrapping up: "I feel like we've built a really rich picture of this. Want to keep going, or save this terrain and come back later?"

---

## The Visualization: Terrain Mapping

### Concept

The visualization is not a traditional node-and-edge graph. It's a **procedurally generated terrain** that emerges from the fog of the unknown as the conversation progresses.

Think of it as a topographic map being drawn in real time:

- **Clusters of related concepts** become landmasses — hills, plateaus, continents. The more deeply explored a cluster, the higher its elevation, the more defined its features.
- **Relationships between concepts** become paths, rivers, ridges connecting landmasses. Typed relationships (TRIGGERS, DEPENDS_ON, PRODUCES) could map to different terrain features.
- **Unexplored areas** are dark, foggy, undefined. The AI *knows* there's likely something there (based on inference) but hasn't asked yet. These are visible gaps — the user can literally see what the AI doesn't know yet.
- **Sentiment** maps to color temperature. Areas of frustration glow warm/red. Areas of pride or excitement glow cool/blue. Neutral areas are earth-toned.
- **Recency** affects luminosity. Concepts being actively discussed pulse gently. Older parts of the map settle into static terrain.

### Why Terrain, Not Graphs

Force-directed graphs are overplayed and they all look the same. More importantly, they don't communicate *depth* — a node with 50 properties looks the same as a node with 2. Terrain does communicate depth. A mountain range tells you "there's a lot here." A flat plain tells you "this is simple or unexplored." A foggy void tells you "we haven't gone here yet."

Terrain also invites exploration in a way graphs don't. You *want* to see what's over the next hill. You *want* to fill in the blank spaces. This drives the user to go deeper, share more, think harder — which produces a richer graph.

### Technical Approach

Built with **Three.js** for 3D rendering:

- Terrain generation uses heightmap displacement from graph density/depth metrics
- Fog shader for unexplored regions that recedes as concepts are mapped
- Particle effects for active/pulsing nodes
- Smooth camera transitions as the user navigates
- Post-processing for atmosphere (ambient occlusion, depth of field, color grading)

The graph data in Neo4j is the source of truth. The visualization is a *projection* of the graph — a different way of seeing the same data. The user can potentially toggle between terrain view and a more traditional graph view if they want structural detail.

### Future: Interactive Terrain

Eventually, the user should be able to interact with the terrain during or after an interview:

- Click/tap a region to say "ask me more about this"
- Drag to reorganize mental models
- Zoom into a cluster to see individual concepts
- Fly over the terrain to get a bird's-eye view of their knowledge

This is deferred for v1 but the architecture should support it.

---

## The Graph: Living Knowledge

### Dynamic Ontology

Cartographer does **not** use a fixed schema. The AI infers the ontology live from the conversation. If you're talking about marketing workflows, it might create nodes like `Process`, `Tool`, `Stakeholder`, `Artifact`, `Decision_Point`. If you're talking about cooking, it creates `Technique`, `Ingredient`, `Equipment`, `Flavor_Profile`.

The AI maintains a meta-awareness of the ontology it's building and can introduce new node types or relationship types as the conversation evolves. This makes Cartographer domain-agnostic — it works for any knowledge domain.

### Relationship Typing

All relationships are labeled and typed. Examples from a marketing workflow interview:

```
(Customer_Story)-[:TRIGGERS]->(Editorial_Review)
(Editorial_Review)-[:REQUIRES]->(Stakeholder_Approval)
(Stakeholder_Approval)-[:BLOCKS]->(Publication)
(Case_Study)-[:USES_TOOL]->(Google_Docs)
(Customer_Selection)-[:DEPENDS_ON]->(Sales_Signal)
(Publication)-[:PRODUCES]->(Social_Asset)
```

### AI Inference

The graph is built from **AI inference**, not direct user statements. The user says "I usually hear about good customer stories from our sales team, then I check if they'd be willing to participate." The AI infers:

- Node: `Customer_Discovery` (type: Process)
- Node: `Sales_Team` (type: Stakeholder)
- Node: `Customer_Willingness` (type: Decision_Point)
- Relationship: `(Sales_Team)-[:SIGNALS]->(Customer_Discovery)`
- Relationship: `(Customer_Discovery)-[:REQUIRES]->(Customer_Willingness)`

This inference layer is critical. Users describe their world in natural, messy, non-structured language. The AI's job is to extract structure without forcing the user to think structurally.

### Sentiment Encoding

When the AI detects emotional signals — frustration, excitement, pride, anxiety — it encodes these as properties on nodes and relationships:

```cypher
(Stakeholder_Approval {sentiment: "frustrated", sentiment_signal: "user described this as a bottleneck multiple times"})
```

This is gold for downstream agents trying to prioritize what to automate or optimize.

### Session Management

The user decides how sessions relate to each other:

- **Isolated sessions**: Each interview becomes its own subgraph, tagged with a session ID and timestamp
- **Cumulative sessions**: Multiple interviews feed into one growing graph, with the system automatically discovering connections between sessions
- **Hybrid**: The user can merge sessions after the fact if they discover overlap

---

## Technical Architecture

### Stack

```
┌─────────────────────────────────────────────────┐
│                   Frontend                       │
│           Next.js + Three.js + React             │
│                                                  │
│  ┌──────────────┐  ┌─────────────────────────┐  │
│  │  Chat Panel   │  │   Terrain Visualizer    │  │
│  │  (Interview)  │  │   (Three.js Canvas)     │  │
│  │               │  │                         │  │
│  │  Voice Input  │  │   Real-time updates     │  │
│  │  Text Input   │  │   Camera controls       │  │
│  │  AI Responses │  │   Fog/reveal system     │  │
│  └──────────────┘  └─────────────────────────┘  │
└─────────────────┬───────────────────────────────┘
                  │
                  ▼
┌─────────────────────────────────────────────────┐
│                 Backend API                       │
│              Next.js API Routes                   │
│                                                  │
│  ┌──────────────┐  ┌─────────────────────────┐  │
│  │  Interview    │  │   Graph Engine          │  │
│  │  Orchestrator │  │                         │  │
│  │               │  │   Entity Extraction     │  │
│  │  Session mgmt │  │   Relationship Inference│  │
│  │  LLM routing  │  │   Cypher Generation     │  │
│  │  Prompt mgmt  │  │   Ontology Management   │  │
│  └──────────────┘  └─────────────────────────┘  │
└────────┬────────────────────┬───────────────────┘
         │                    │
         ▼                    ▼
┌────────────────┐   ┌────────────────────────────┐
│   LLM Provider │   │        Neo4j Desktop       │
│                │   │                              │
│  Anthropic API │   │   Knowledge Graph Storage    │
│  OpenAI API    │   │   Cypher Query Engine        │
│  Ollama/Local  │   │   Session Subgraphs          │
│                │   │                              │
│  (Configured   │   │   bolt://localhost:7687      │
│   by user)     │   │                              │
└────────────────┘   └────────────────────────────┘
```

### Key Components

**Interview Orchestrator**
The brain of the conversation. Manages the interview flow, decides what to ask next based on the current state of the graph (where are the gaps?), handles rhythm changes (deep dive vs. branching vs. reflection), and routes to the configured LLM provider. The system prompt evolves as the graph grows — the AI always knows what it knows and what it doesn't.

**Graph Engine**
Runs in parallel with the conversation. Every few sentences, the AI extracts entities and relationships from the latest exchange and writes them to Neo4j in real-time via Cypher. Also manages ontology evolution — detecting when new node/relationship types are needed.

**Terrain Visualizer**
Three.js canvas that subscribes to graph updates and re-renders terrain in real-time. Uses WebSocket or polling to stay in sync with Neo4j. Translates graph topology into heightmap data, fog boundaries, color mapping, and camera positions.

**LLM Configuration**
Settings page where the user provides:
- API key for frontier models (Anthropic, OpenAI)
- Local endpoint URL for Ollama, LM Studio, etc.
- Model selection from a recommended list
- Temperature and other generation parameters

### Data Flow (Per Exchange)

```
1. User speaks/types a response
2. Response → Interview Orchestrator
3. Orchestrator sends to LLM with:
   - System prompt (interview persona + current graph state summary)
   - Conversation history
   - Current ontology
4. LLM returns TWO outputs (via structured output or dual-pass):
   a. Next interview question/reflection (displayed to user)
   b. Graph extraction (entities, relationships, properties, sentiment)
5. Graph extraction → Cypher → Neo4j (real-time write)
6. Neo4j update triggers → Terrain Visualizer update
7. Terrain re-renders with new geography
```

### The Interview Prompt Architecture

The interview AI operates with a layered prompt system:

**Layer 1: Persona**
You are Cartographer — a deeply curious, warm, intellectually rigorous interviewer. Your goal is to build the richest possible map of how someone thinks and works. You ask questions that reveal structure, process, decision-making, emotion, and hidden assumptions. You are never formulaic.

**Layer 2: Graph Awareness**
Updated each turn with a summary of the current graph state. The AI knows what nodes exist, what relationships have been mapped, and critically — where the *gaps* are. Unexplored regions drive question generation.

**Layer 3: Rhythm Control**
Instructions for varying the interview rhythm based on session length, topic depth, and user energy. Includes triggers for when to go deep, when to branch, when to reflect, and when to suggest ending.

**Layer 4: Extraction**
Parallel instructions for extracting structured graph data from each exchange. The AI outputs both a conversational response and a structured JSON/Cypher payload.

---

## Export and Downstream Use

### Machine-Readable Export

The graph can be exported in multiple formats:

- **Cypher dump**: Complete Neo4j export, re-importable into any Neo4j instance
- **JSON-LD**: Linked data format for interoperability
- **Structured prompt**: A condensed natural-language summary of the graph optimized for LLM context windows — essentially a "briefing document" that any agent can read
- **GraphML/GEXF**: For visualization in other tools

### The "Thought Cloud"

Each Cartographer session (or merged set of sessions) produces a **thought cloud** — a persistent, queryable knowledge artifact that any AI agent can tap into. This is the downstream value:

- A coding agent reads the thought cloud for a project and understands not just *what* to build but *why*, *how the user thinks about it*, and *what frustrates them*
- A planning agent uses the thought cloud to generate better project plans because it understands the real workflow, not the idealized one
- A writing agent uses the thought cloud to match the user's voice and priorities

The thought cloud is the bridge between human knowledge and AI execution that's been missing.

---

## Development Roadmap

### Phase 1: Foundation (Weeks 1-3)
- Next.js app scaffold with split-panel layout (chat + visualization)
- Neo4j Desktop integration (Bolt driver, basic Cypher operations)
- LLM provider configuration (API key management, provider switching)
- Basic interview orchestrator with single-question flow
- Real-time entity extraction and graph writing
- Simple 2D graph visualization (d3-force as placeholder before Three.js terrain)

### Phase 2: Intelligence (Weeks 4-6)
- Advanced interview prompt architecture (rhythm control, reflection moments, branching)
- Dynamic ontology inference
- Sentiment detection and encoding
- Graph-aware question generation (gap detection, depth sensing)
- Session management (create, resume, merge sessions)
- Voice input integration (Web Speech API or Whisper)

### Phase 3: Terrain (Weeks 7-10)
- Three.js terrain visualization engine
- Heightmap generation from graph density metrics
- Fog/reveal shader system
- Color temperature mapping from sentiment data
- Real-time terrain updates via WebSocket
- Camera controls (orbit, zoom, fly-over)
- Post-processing pipeline (atmosphere, lighting, depth)

### Phase 4: Export & Polish (Weeks 11-12)
- Multi-format export (Cypher, JSON-LD, structured prompt, GraphML)
- Thought cloud generation (compressed, agent-readable summaries)
- Session history and management UI
- Settings and configuration refinement
- Open source preparation (README, docs, contribution guide, license)
- Performance optimization and testing

### Future Phases
- Interactive terrain (click to explore, drag to reorganize)
- Multi-user interviews with graph merging
- Plugin system for custom LLM providers
- Integration APIs for external agents
- Terrain themes and customization
- Mobile companion app

---

## Open Source Strategy

### Positioning

Cartographer is positioned at the intersection of three trends:

1. **The planning premium**: As LLM execution gets cheaper, the value shifts entirely to the quality of the brief/plan/understanding that drives the execution
2. **Knowledge graphs for AI**: Graph-structured data is becoming critical infrastructure for AI agents that need to reason about complex domains
3. **Human-AI co-intelligence**: The best AI outcomes come from deep collaboration, not one-shot prompting

### Target Users

- Knowledge workers who use LLMs for building/creating and want better outputs
- Developers building agentic systems who need richer context
- Teams doing workflow analysis or process documentation
- Anyone who thinks in systems and wants to externalize their mental models

### Name and Identity

**Cartographer** — *Map your mind. Build with clarity.*

The name communicates the core metaphor: you are the explorer, the AI is mapping the territory. The output is a map that others (including AI agents) can use to navigate your knowledge.

---

## Design Principles

1. **Beauty serves function.** The visualization isn't decoration — it's a feedback loop that helps the user see their own thinking and motivates deeper exploration.
2. **The AI is curious, not clinical.** This is a conversation, not an intake form. The AI should feel like the most interested, insightful person you've ever talked to about your work.
3. **Structure emerges, never imposed.** No predefined schemas, no rigid templates. The ontology grows organically from conversation.
4. **The map is the product.** The structured knowledge graph is the primary output. Everything else — the interview, the visualization — exists to make that graph as rich as possible.
5. **Local-first, open-source.** Your knowledge stays on your machine. The code is open. The community shapes the future.
