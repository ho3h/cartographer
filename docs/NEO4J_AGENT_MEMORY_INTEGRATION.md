# Integrating neo4j-agent-memory into Cartographer

This doc explores [neo4j-labs/agent-memory](https://github.com/neo4j-labs/agent-memory) and how to integrate it with Cartographer.

## What is neo4j-agent-memory?

A **graph-native memory system for AI agents** backed by Neo4j. It provides:

| Capability | Description |
|-------------|-------------|
| **Short-term memory** | Conversation history (messages per session) |
| **Long-term memory** | Entities (POLE+O), preferences, facts, with vector search |
| **Reasoning memory** | Traces, steps, tool calls for agent introspection |
| **Entity extraction** | Multi-stage pipeline: spaCy → GLiNER → LLM, with merge strategies |
| **Relationship extraction** | GLiREL (no LLM) + automatic storage as graph edges |
| **Entity resolution** | Exact, fuzzy, semantic matching; dedup on ingest |
| **Context API** | `get_context(query, session_id)` for LLM prompt building |
| **Integrations** | LangChain, Pydantic AI, LlamaIndex, CrewAI, MCP server |

## Cartographer today

- **Stack**: Next.js 16, TypeScript, Neo4j (Bolt), Zustand, Three.js.
- **Flow**: User talks → orchestrator builds prompt from graph summary + ontology + gaps → LLM returns conversational reply + structured extraction (entities/relationships) → `writeExtractionToNeo4j` → 3D viz updates.
- **Neo4j schema**: `CRT_Session`, `CRT_Entity`, `CRT_REL`, `CRT_Type` (meta-graph), `CRT_DebugLog`. Session-scoped; no vector indexes in current schema.
- **Extraction**: Single LLM call (Anthropic/Gemini/Ollama) with a strict JSON schema; entity resolution in Node (Levenshtein, acronyms, aliases).
- **Voice**: Chunked monologue or Q&A transcript → `POST /api/voice/extract` → same LLM extraction + optional consolidation.

## Constraint: Python vs Node

**neo4j-agent-memory is Python-only.** Cartographer is entirely Node/Next.js. So integration is either:

1. **Add a Python service** that Cartographer calls over HTTP (or message queue).
2. **Use the MCP server** from agent-memory so an external agent (e.g. Cursor) can use memory tools; Cartographer itself does not call agent-memory directly.
3. **Adopt ideas only** — reimplement patterns (short/long/reasoning memory, richer extraction pipeline) in TypeScript/Neo4j without the Python library.

Below we focus on **Option 1 (Python sidecar)** and **Option 3 (ideas in Node)** so Cartographer the app gains the benefits.

---

## Integration options

### Option A: Python memory sidecar (recommended for full agent-memory features)

Run a small **Python FastAPI service** that uses `neo4j-agent-memory` and shares the same Neo4j instance. Cartographer calls it via HTTP.

**Architecture:**

```
┌─────────────────────────────────────────────────────────────────┐
│  Cartographer (Next.js)                                         │
│  /api/interview, /api/voice/extract, /api/graph, ...            │
└──────────────┬─────────────────────────────┬───────────────────┘
               │                             │
               ▼                             ▼
┌──────────────────────────┐    ┌────────────────────────────────┐
│  Neo4j (shared)          │    │  Python memory service            │
│  CRT_* (Cartographer)    │    │  neo4j-agent-memory              │
│  Conversation, Entity,   │◄───│  - short_term.add_message       │
│  Message, ReasoningTrace │    │  - long_term.add_entity / search │
│  (agent-memory schema)   │    │  - get_context()                 │
└──────────────────────────┘    │  - extraction pipeline (optional)│
                                └────────────────────────────────┘
```

**What the sidecar can do:**

1. **Mirror conversation into short-term memory**  
   After each exchange, Cartographer `POST`s `{ session_id, role, content }` to the sidecar; sidecar calls `memory.short_term.add_message(session_id, role, content)`. Session IDs align with `CRT_Session.id`.

2. **Enrich orchestrator context**  
   Before building the system prompt, Cartographer calls the sidecar `GET /context?session_id=...&query=...`. Sidecar returns `memory.get_context(query, session_id)` (conversation + vector/graph search). Orchestrator appends this to the prompt.

3. **Optional: extraction via agent-memory pipeline**  
   Cartographer sends transcript/chunk to the sidecar; sidecar runs spaCy → GLiNER → LLM (or GLiREL for relations), then returns entities/relationships in a **Cartographer-shaped JSON** (same as current `ExtractionResult`). Cartographer continues to use `writeExtractionToNeo4j` so the 3D graph stays CRT_*-based. Optionally, sidecar also writes into agent-memory long-term (so `get_context` can use them).

4. **Reasoning traces**  
   For each “turn” the orchestrator could send: task, steps (e.g. “chose next question from gap analysis”), outcome. Sidecar calls `memory.reasoning.start_trace`, `add_step`, `complete_trace`. Helps future “interviewer that learns from its own reasoning.”

**Implementation sketch (Python service):**

```python
# memory_service/main.py (FastAPI)
from fastapi import FastAPI
from neo4j_agent_memory import MemoryClient, MemorySettings, Neo4jConfig
from pydantic import SecretStr

app = FastAPI()
# Load NEO4J_URI, NEO4J_USER, NEO4J_PASSWORD from env (same as Cartographer)

@app.post("/memory/message")
async def add_message(session_id: str, role: str, content: str):
    async with MemoryClient(settings) as memory:
        await memory.short_term.add_message(session_id, role=role, content=content)
    return {"ok": True}

@app.get("/memory/context")
async def get_context(session_id: str, query: str):
    async with MemoryClient(settings) as memory:
        context = await memory.get_context(query, session_id=session_id)
    return {"context": context}

# Optional: POST /memory/extract → run pipeline, return Cartographer-shaped JSON
# Optional: POST /memory/reasoning/trace → record trace
```

Cartographer changes:

- **Interview route**: After streaming completes, `fetch(MEMORY_SERVICE_URL + "/memory/message", { method: "POST", body: { session_id, role: "user", content: userMessage } })`, and same for assistant reply. Optionally before building the prompt: `context = await fetch(.../memory/context?session_id=...&query=...)` and inject `context.context` into the system prompt.
- **Voice extract**: Either keep current LLM extraction in Node or POST chunk to `/memory/extract` and map response to `ExtractionResult` then call `writeExtractionToNeo4j` as today.

**Pros:** Full agent-memory features (vector search, POLE+O, reasoning, MCP later).  
**Cons:** Two runtimes, deployment complexity, need to keep session_id and schema alignment (CRT_* vs Conversation/Message/Entity).

---

### Option B: Use agent-memory only for context (minimal integration)

If you want **only** “smarter context for the interviewer” and are fine keeping extraction and storage in Cartographer:

- Run the **Python MCP server** (or a tiny FastAPI wrapper) that only exposes `get_context(session_id, query)`.
- Cartographer calls it once per exchange to get a string to add to the system prompt. No need to mirror messages into agent-memory if you don’t care about long-term/preferences yet — but then `get_context` would have little to work with unless you also mirror (or sync) conversation.

So in practice “context-only” still benefits from **mirroring messages** into agent-memory short-term (and optionally long-term entities from Cartographer). That brings you back to Option A with a smaller surface (only message mirroring + context endpoint).

---

### Option C: Reimplement ideas in Node (no Python)

Keep a single stack and improve Cartographer’s own graph and extraction:

1. **Conversation storage in Neo4j**  
   Add `CRT_Message` (or reuse a single “transcript” node per session) and store each user/assistant message. Then “context” for the orchestrator = last N messages + optional Cypher over the existing graph (e.g. “entities and relationships touched in last 3 exchanges”).

2. **Vector search in Neo4j**  
   Neo4j 5.11+ supports vector index. Add an embedding step (e.g. via existing Gemini/Anthropic embedding API or a small embedding service). Store embeddings on `CRT_Entity` or on messages; implement “similar past messages” or “similar entities” in Cypher to enrich the prompt. This gives you “long-term” style retrieval without the Python library.

3. **Richer extraction pipeline in Node**  
   Cartographer could add a “fast path”: call a local or remote NER (e.g. a small GLiNER or spaCy HTTP API) for a first pass, then LLM only for disambiguation and relationship typing. You don’t need the full agent-memory pipeline to get “multi-stage” benefits.

4. **Reasoning traces in Neo4j**  
   Add `CRT_ReasoningTrace` and `CRT_ReasoningStep` (or similar), and have the orchestrator write a trace per exchange (task, steps, outcome). No Python required.

**Pros:** No Python, single deploy, full control.  
**Cons:** More work to reach feature parity (vector search, POLE+O, merge strategies, dedup).

---

## Schema coexistence

Both can use the same Neo4j database:

- **Cartographer**: `CRT_Session`, `CRT_Entity`, `CRT_REL`, `CRT_Type`, `CRT_DebugLog`.
- **agent-memory**: `Conversation`, `Message`, `Entity` (with POLE+O labels), `Preference`, `Fact`, `ReasoningTrace`, `ReasoningStep`, etc.

Linking:

- Use the **same session identifier**: Cartographer’s `CRT_Session.id` = agent-memory’s `session_id` (e.g. for short_term and reasoning). No need to create a separate “Conversation” node if you use session_id as the conversation key.
- **Entities**: Either keep two worlds (CRT_Entity for viz, agent-memory Entity for context) or add a sync step that creates/updates agent-memory entities from CRT_Entity (or vice versa) so `get_context` and vector search see the same concepts.

---

## Recommended path

1. **Short term (minimal Python):**  
   - Run the **memory sidecar** (Option A) with two endpoints: **add_message** and **get_context**.  
   - In Cartographer: after each interview exchange, POST user + assistant messages to the sidecar; before building the system prompt, GET context and append to the prompt.  
   - Same Neo4j; session_id = `CRT_Session.id`. No change to extraction or CRT_ schema yet.

2. **Next:**  
   - Add **reasoning trace** endpoint and have the orchestrator record a short trace per exchange (task, key step, outcome).  
   - Optionally add **long-term preferences/facts** (e.g. “user prefers visual thinking”) from the interviewer’s summary or from explicit extraction, and feed them via `get_context`.

3. **Optional (if you want better extraction):**  
   - Add sidecar **extract** endpoint using agent-memory’s pipeline; Cartographer sends chunk/transcript, receives Cartographer-shaped extraction, still writes via `writeExtractionToNeo4j`.  
   - Optionally sync CRT_Entity → agent-memory Entity so vector/graph search in `get_context` sees the same graph.

4. **Alternative (zero Python):**  
   - Follow Option C: persist messages and reasoning in Neo4j (CRT_* or new labels), add vector index and embedding step in Node, and optionally a two-stage extraction (NER + LLM) in Node. No agent-memory dependency.

---

## Quick reference: agent-memory vs Cartographer

| Feature | agent-memory | Cartographer |
|--------|----------------|--------------|
| Conversation storage | Short-term (Conversation/Message) | In-memory / API; not in Neo4j |
| Entity model | POLE+O, subtypes, embeddings | CRT_Entity, type + typeHypotheses, sentiment |
| Extraction | spaCy → GLiNER → LLM; GLiREL relations | Single LLM call, Zod schema |
| Resolution | Exact, fuzzy, semantic | Levenshtein, acronyms, aliases |
| Context for LLM | `get_context(query, session_id)` | readGraphSummary + readGraph + gap analysis |
| Reasoning | ReasoningTrace, steps, tool calls | Not stored |
| Deployment | Python | Next.js (Node) |

Using a small Python sidecar (Option A) lets you adopt agent-memory’s memory and context model while keeping Cartographer’s interview UX and 3D graph unchanged; you can then evolve toward shared extraction or sync if you want one unified graph.
