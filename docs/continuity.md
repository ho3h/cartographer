# Cartographer — Continuity Document

This document captures the current state of the project, decisions made, and what comes next. It's meant for anyone (human or AI) picking up where the last session left off.

---

## Current State (Phase 4 Complete)

All four phases are complete and compiling. The app has a fully intelligent interview loop with terrain visualization, export, and thought cloud generation:
- User sends a message (text or voice) via the chat panel
- The Interview Orchestrator builds a layered system prompt with computed gap analysis, streams from the configured LLM using the two-phase output format (text then extraction JSON), and writes extraction to Neo4j
- Extraction includes entities, relationships, sentiment events, ontology changes, and branch options
- Tokens stream back to the chat via SSE in real-time (true token-level streaming)
- The 3D visualization fetches and renders the updated graph
- Every 5th exchange triggers a reflection moment with distinct UI styling
- Branch options appear as clickable cards when the AI suggests conversational threads

### What's Working
- Next.js 16 app with App Router, TypeScript, Tailwind CSS v4
- Dark-themed split-panel layout (resizable chat + 3D visualization)
- Chat panel with message bubbles, streaming indicator, auto-scroll, reflection styling
- Settings page at `/settings` with provider/model/key/temperature config (persisted to localStorage)
- Three LLM provider adapters (Anthropic, OpenAI, Ollama) with both `complete()` and `stream()` methods
- Neo4j Bolt driver connecting to `bolt://127.0.0.1:7687` with `CRT_` prefixed labels
- Interview orchestrator with 4-layer prompt system and two-phase output format (text + `---EXTRACTION---` delimiter + JSON)
- `streamInterviewExchange()` generator for true token-level streaming
- Zod-validated extraction parsing with delimiter-based and legacy fallback
- Graph-aware gap detection: degree analysis, leaf/isolated node detection, dense region identification
- Dynamic ontology inference: AI proposes merge/rename/create actions, applied to Neo4j
- Enhanced sentiment: 8 values, intensity (0-1), relationship sentiment, CRT_SentimentEvent history nodes
- Reflection moments every 5th exchange with distinct dashed-border UI
- Choose-your-own-adventure branching with clickable BranchSelector cards
- Session management drawer with session list, resume, delete, new session
- Voice input via Web Speech API with microphone button (pulsing red when active)
- Adaptive auto-flush extraction pipeline — self-regulates chunk submission based on buffer size + extraction queue back-pressure
- Three.js 3D graph visualization using @react-three/fiber + @react-three/drei
- d3-force-3d for 3D force-directed layout
- Glowing sphere nodes (color-coded by type, sentiment glow), line edges with labels
- API routes: `/api/interview`, `/api/sessions`, `/api/sessions/[id]` (GET/DELETE), `/api/sessions/[id]/messages`, `/api/graph/[id]`
- Neo4j indexes on `CRT_Session.id`, `CRT_Entity.sessionId`, `CRT_Entity(name, sessionId)`
- Session message persistence in Neo4j (`CRT_Message` nodes)
- Interview store persisted to localStorage via Zustand persist middleware
- `loadSession()` action for session resume support

### Debug System
- **Toggle**: Settings → "Debug Mode" checkbox (persisted in localStorage, settings store version 6)
- **Logger**: `lib/debug/logger.ts` — `createSessionLogger(sessionId, category)` returns scoped `info/warn/error/debug/time` methods
- **Flow**: Server-side logs are buffered in-memory per session → drained after each exchange → flushed to Neo4j as `CRT_DebugLog` nodes → sent to client via SSE `debug_logs` event
- **Instrumented paths**:
  - Orchestrator: graph context load, prompt build, LLM stream timing, delimiter detection, extraction parse results
  - Write-extraction: per-entity write success/failure, per-relationship write, ontology changes, sentiment events
  - Client SSE: graph_delta, extraction_complete, error events
- **UI**: `components/debug/DebugPanel.tsx` — collapsible bottom-right overlay, color-coded by level/category, click-to-expand data, filter box, auto-loads historical logs from Neo4j
- **Session ID badge**: top-left `DEBUG <8-char>` badge (click to copy full ID)
- **API**: `GET /api/sessions/[sessionId]/debug-logs` — fetch persisted logs from Neo4j
- **Neo4j cleanup**: debug logs are deleted with the session (`DETACH DELETE` includes `CRT_DebugLog`)

#### How to Debug a Session
1. Enable debug mode in Settings
2. Run an interview exchange
3. Check the debug panel for errors (red) or warnings (yellow)
4. Copy the session ID from the badge
5. Query Neo4j directly: `MATCH (s:CRT_Session {id: $id})-[:HAS_DEBUG_LOG]->(d) RETURN d ORDER BY d.timestamp`
6. Common failure points to check:
   - "No extraction delimiter found" → LLM didn't produce `---EXTRACTION---` delimiter
   - "Failed to parse extraction JSON" → malformed JSON after delimiter
   - "Failed to write entity" → Neo4j connection issue or constraint violation
   - "Delimiter found but extraction buffer is empty" → LLM put nothing after the delimiter

### Emergent Schema System
- **Meta-graph**: `CRT_Type` and `CRT_TypeRelPattern` nodes automatically track entity type frequencies and common relationship patterns. Written during extraction, read during prompt building.
- **Property promotion**: Cypher aggregation (`readPropertyCoverage`) identifies which properties are common for each type; gaps injected into prompts as data-driven exploration signals.
- **Probabilistic typing**: `typeHypotheses` field on `ExtractedEntity` allows competing type hypotheses with confidence weights. Stored as JSON on `CRT_Entity.typeHypotheses`. Ambiguous entities surfaced in prompts to subtly influence interviewer questions.
- **Relationship reification**: During consolidation, LLM can promote rich relationships (roles, memberships) to intermediate nodes via `reifyRelationship()`.
- **Relationship type normalization**: Consolidation collapses overly-specific relationship types into a small canonical vocabulary (~5-10 types per graph). The LLM chooses normalizations intelligently ("If I saw 100 more relationships, would this type name still be the right bucket?"), preserving semantic detail in relationship descriptions. Live extraction stays free to capture natural semantics; consolidation performs the "pattern recognition" cleanup.
- **Virtuous cycle**: meta-graph context → better LLM prompts → richer extraction → better meta-graph → repeat.

### Two-Phase Understanding Model
The pipeline mirrors how people build understanding:
1. **Initial encounter** (live extraction) — high-specificity, low-abstraction. Captures temporal signal (what appeared when) and the LLM's natural-language relationship semantics.
2. **Pattern recognition** (consolidation) — abstracts upward, collapsing bespoke relationship types into reusable structural categories while preserving nuance in descriptions.
3. **Schema formation** (meta-graph, cross-session) — abstract types become the framework for future sessions. `CRT_TypeRelPattern` provides convergence pressure so new sessions inherit vocabulary from prior ones.

### Adaptive Extraction Pipeline
- **Problem solved**: Recording replay and live monologue needed a way to chunk text for extraction without brittle timestamp hacking or external gap signals. Text files have no natural pauses, so gap-based flushing never triggered.
- **Solution**: The monologue pipeline (`useMonologuePipeline.ts`) self-regulates via adaptive auto-flush in `addSentence()`:
  - Base threshold: 200 chars (~3-4 sentences) when extraction queue is empty
  - Back-pressure scaling: +150 chars per queued extraction item (batches more when LLM is behind)
  - Hard cap: 800 chars (always flushes regardless of queue depth)
  - Explicit `flushBuffer()` still available for silence gaps in live speech
- **Recording replay** (`useRecordingReplay.ts`): delivers sentences at natural pace; for audio files, detects real pauses (>1s gap between Whisper segments) and signals them to the pipeline. Text files have no gaps — the pipeline's auto-flush handles all chunking.
- **Stale closure fixes**: Both hooks use `useRef` for callbacks and sessionId to avoid stale values in recursive `setTimeout` chains and `useCallback` closures.
- **Hydration fix**: Web Speech API checks (`speech.isSupported`) are guarded with a `mounted` state to prevent server/client HTML mismatch.

### What's NOT Working / Known Gaps
- **Not yet tested end-to-end with a real LLM call** — build compiles, but needs a real API key + running conversation to validate the full loop
- **No error UI** — Neo4j connection failures or LLM errors show as text in the chat but there's no toast/modal system
- **No graph export** — deferred to Phase 4
- **d3-force-3d has no TypeScript types** — suppressed with `@ts-expect-error`
- **Voice input browser support** — Web Speech API not available in all browsers; mic button hidden when unsupported

---

## Key Decisions Made

| Decision | Choice | Rationale |
|---|---|---|
| Database isolation | `CRT_` label prefix (same database) | Neo4j Community Edition doesn't support multiple databases |
| LLM output strategy | Two-phase: text then `---EXTRACTION---` then JSON | Enables true streaming; conversational text streams to user while extraction JSON is buffered and parsed after |
| Graph updates | Fetch-on-complete | Client fetches graph after each exchange; no WebSocket yet |
| 3D from day one | Three.js instead of d3-force 2D | User preference; sets foundation for terrain system |
| Primary LLM providers | Claude + Ollama | User preference; OpenAI adapter exists but is lower priority |
| State management | Zustand (3 stores) | interview-store, graph-store, settings-store; avoids Context re-render issues |
| Voice input | Deferred to Phase 2 | Keep Phase 1 focused on core loop |

---

## File Map

```
src/
├── app/
│   ├── layout.tsx                 # Root layout, dark theme, Geist fonts
│   ├── page.tsx                   # Main page: SplitPanel(ChatPanel, VisualizationPanel)
│   ├── globals.css                # CSS custom properties (colors, spacing)
│   ├── settings/page.tsx          # LLM provider configuration
│   └── api/
│       ├── interview/route.ts     # POST → orchestrator → SSE stream
│       ├── sessions/route.ts      # GET list, POST create
│       ├── sessions/[sessionId]/route.ts  # GET session detail, DELETE session
│       ├── sessions/[sessionId]/messages/route.ts  # GET conversation history
│       ├── sessions/[sessionId]/export/route.ts  # GET ?format= → file download
│       ├── sessions/[sessionId]/thought-cloud/route.ts  # POST → LLM summary
│       ├── graph/[sessionId]/route.ts     # GET graph nodes + edges
│       ├── sessions/[sessionId]/debug-logs/route.ts  # GET debug logs from Neo4j
│       └── test/
│           ├── llm/route.ts       # POST → test LLM connectivity
│           └── neo4j/route.ts     # POST → test Neo4j connectivity
├── hooks/
│   ├── useVoiceInput.ts           # Web Speech API hook for voice input
│   └── useInterviewChat.ts       # Main chat orchestration hook (sends debugMode to API)
├── components/
│   ├── layout/SplitPanel.tsx      # Resizable two-panel container
│   ├── chat/
│   │   ├── ChatPanel.tsx          # Main chat logic + SSE handler + session drawer
│   │   ├── MessageList.tsx        # Scrollable message list
│   │   ├── MessageBubble.tsx      # Individual message display (+ reflection styling)
│   │   ├── ChatInput.tsx          # Text input + send button + mic button
│   │   └── BranchSelector.tsx     # Clickable branch option cards
│   ├── debug/
│   │   └── DebugPanel.tsx         # Collapsible debug log viewer overlay
│   ├── sessions/
│   │   ├── SessionDrawer.tsx      # Slide-out session management drawer
│   │   └── SessionList.tsx        # Session list with resume/delete
│   ├── visualization/
│   │   ├── VisualizationPanel.tsx  # Container + export dropdown + thought cloud
│   │   ├── SceneGraph.tsx         # Three.js canvas, nodes, edges, terrain, orbit controls
│   │   ├── TerrainMesh.tsx        # Custom shader terrain with fog + sentiment
│   │   ├── ParticleField.tsx      # Animated particles for active nodes
│   │   ├── CameraController.tsx   # State machine camera (idle/flying/user_control)
│   │   └── PostEffects.tsx        # Bloom + Vignette post-processing
│   ├── export/
│   │   └── ThoughtCloudModal.tsx  # Modal: generate, view, copy, download thought cloud
│   ├── ui/
│   │   └── Toast.tsx              # Toast notifications with Zustand store
│   └── settings/                  # (components used by settings page inline)
├── lib/
│   ├── llm/
│   │   ├── types.ts               # LLMProvider interface (complete + stream), LLMConfig, LLMMessage, LLMStreamEvent
│   │   ├── provider-factory.ts    # Config → provider instance
│   │   ├── anthropic.ts           # Anthropic Claude adapter
│   │   ├── openai.ts              # OpenAI GPT adapter
│   │   └── ollama.ts              # Ollama local model adapter
│   ├── neo4j/
│   │   ├── driver.ts              # Singleton Bolt driver, getDatabase()
│   │   ├── queries.ts             # All Cypher: createSession, createEntity, readGraph, etc.
│   │   └── types.ts               # Neo4jNode, Neo4jRelationship
│   ├── interview/
│   │   ├── orchestrator.ts        # Core: runInterviewExchange() + streamInterviewExchange()
│   │   ├── prompts.ts             # 4-layer system prompt builder (gap analysis, reflection, two-phase extraction)
│   │   ├── extraction.ts          # Zod schema + delimiter-based and legacy JSON parsing
│   │   ├── gap-analysis.ts        # Graph structure analysis (leaf nodes, isolation, density)
│   │   ├── write-extraction.ts    # Entity/relationship writes to Neo4j (instrumented with debug logging)
│   │   └── types.ts               # ExtractedEntity, ExtractedRelationship, OntologyChange, BranchOption, InterviewStreamEvent
│   ├── debug/
│   │   └── logger.ts              # createSessionLogger() — structured logging, in-memory buffer, Neo4j flush
│   ├── terrain/
│   │   ├── heightmap.ts           # Gaussian kernel density from node positions + degree
│   │   ├── exploration-map.ts     # Per-node Gaussian reveal circles
│   │   └── sentiment-map.ts       # Inverse-distance weighted color interpolation
│   └── export/
│       ├── serializers.ts         # Cypher, JSON-LD, GraphML, Structured Prompt serializers
│       ├── screenshot.ts          # Canvas capture via toDataURL + Blob download
│       └── thought-cloud.ts       # LLM prompt construction + summary generation
├── stores/
│   ├── interview-store.ts         # Messages, sessionId, isStreaming (persisted to localStorage)
│   ├── graph-store.ts             # Nodes, edges, fetchGraph()
│   ├── settings-store.ts          # LLM config + debugMode with localStorage persistence (version 6)
│   └── debug-store.ts             # Client-side debug log buffer (Zustand, not persisted)
└── types/
    └── index.ts                   # Shared: Message, Session, BranchOption, GraphNode, GraphEdge, GraphData
```

---

## Prompt Architecture

The interview orchestrator builds a system prompt from 4 layers each turn:

1. **Persona** — Creative mentor style. Incisive questions, no filler, vision + execution focused.
2. **Graph Awareness** — Injected summary of current graph state + ontology. Drives gap-detection.
3. **Rhythm Control** — Varies by exchange count:
   - 0: Opening (warm, broad)
   - 1-3: Deepening (follow-up, why-questions)
   - 4-7: Branching (offer user choice of threads)
   - 8-11: Alternating (deep dives + synthesis)
   - 12+: Reflection (full synthesis, suggest wrapping up)
4. **Extraction** — Two-phase output: write conversational text first, then `---EXTRACTION---` delimiter, then JSON with entities, relationships, and sentiment. Supports legacy single-JSON-blob fallback.

---

## Neo4j Graph Schema

Labels are prefixed with `CRT_` to avoid collision with existing data.

```
(:CRT_Session {id, title, createdAt, status})
  -[:HAS_ENTITY]->
(:CRT_Entity {name, sessionId, type, sentiment?, sentimentSignal?, updatedAt})
  -[:CRT_REL {type, sessionId, sentiment?, sentimentSignal?, extractedAt}]->
(:CRT_Entity)

(:CRT_Entity)-[:HAS_SENTIMENT]->
(:CRT_SentimentEvent {value, intensity, signal, exchangeIndex, createdAt})

(:CRT_Session)-[:HAS_MESSAGE]->
(:CRT_Message {id, role, content, exchangeIndex, timestamp})

(:CRT_Session)-[:HAS_DEBUG_LOG]->
(:CRT_DebugLog {id, timestamp, level, category, message, data?, durationMs?})

(:CRT_Session)-[:HAS_TYPE]->
(:CRT_Type {name, sessionId, frequency, firstSeenExchange, lastSeenExchange})

(:CRT_TypeRelPattern {fromType, toType, relType, sessionId, frequency})
```

Indexes:
- `CRT_Session(id)`
- `CRT_Entity(sessionId)`
- `CRT_Entity(name, sessionId)`

---

## Development Phases

### Phase 1: Foundation ✅ (Current)
- [x] Next.js scaffold with split-panel layout
- [x] Neo4j integration (Bolt driver, Cypher operations, indexes)
- [x] LLM provider configuration (Anthropic, OpenAI, Ollama)
- [x] Interview orchestrator with 4-layer prompt system
- [x] Real-time entity extraction and graph writing
- [x] Three.js 3D graph visualization (upgraded from planned 2D placeholder)

### Phase 2: Intelligence ✅
- [x] True token-level streaming via two-phase output format (text + delimiter + JSON)
- [x] `stream()` method on LLMProvider interface + all 3 provider adapters
- [x] `streamInterviewExchange()` generator in orchestrator
- [x] API route wired to streaming orchestrator
- [x] Session message persistence in Neo4j (CRT_Message nodes)
- [x] Messages API route (`GET /api/sessions/[id]/messages`)
- [x] Session delete API (`DELETE /api/sessions/[id]`)
- [x] Interview store persisted to localStorage
- [x] `loadSession()` action for session resume
- [x] Graph-aware gap detection (leaf nodes, isolated nodes, dense regions, suggested targets)
- [x] Dynamic ontology inference (merge/rename/create actions applied to Neo4j)
- [x] Enhanced sentiment detection (8 values, intensity 0-1, relationship sentiment, CRT_SentimentEvent history)
- [x] Reflection moments every 5th exchange with distinct UI styling
- [x] Choose-your-own-adventure branching with clickable BranchSelector cards
- [x] Session management UI (drawer with list, resume, delete, new session)
- [x] Voice input (Web Speech API with mic button)

### Phase 3: Terrain ✅
- [x] Heightmap generation from graph density/depth metrics
- [x] Fog/reveal shader system — unexplored areas stay dark
- [x] Color temperature mapping from sentiment (warm = frustrated, cool = excited)
- [x] Particle effects for actively discussed nodes
- [x] Real-time terrain updates via SSE graph deltas
- [x] Camera fly-over and smooth transitions (state machine: idle/flying/user_control)
- [x] Post-processing pipeline (Bloom + Vignette)

### Phase 4: Export & Polish ✅
- [x] Multi-format export (Cypher, JSON-LD, GraphML, Structured Prompt)
- [x] Screenshot capture (PNG from Three.js canvas)
- [x] Thought cloud generation — LLM-powered compressed, agent-readable summaries
- [x] Enhanced session management (entity/message counts, search, status badges, relative dates)
- [x] Settings refinement (Test Connection buttons for LLM + Neo4j)
- [x] Toast notification system
- [x] Performance optimization (terrain recomputation memoization)
- [x] Open source preparation (README update, LICENSE, .env.example)

### Future
- Cross-session meta-graph learning (types/patterns from other sessions inform new ones)
- Topological type inference (validate LLM-assigned types using graph neighborhood structure)
- Interactive terrain (click to explore, drag to reorganize)
- Multi-user interviews with graph merging
- Plugin system for custom LLM providers
- Integration APIs for external agents
- Terrain themes and customization
- Mobile companion app

---

## Environment

```
NEO4J_URI=bolt://127.0.0.1:7687
NEO4J_USER=neo4j
NEO4J_PASSWORD=cartographer
```

LLM API keys are configured in the browser at `/settings` (stored in localStorage) or via environment variables.
