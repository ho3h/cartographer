# Architecture

## System Overview

```
┌─────────────────────────────────────────────────┐
│                   Frontend                       │
│           Next.js + Three.js + React             │
│                                                  │
│  ┌──────────────┐  ┌─────────────────────────┐  │
│  │  Chat Panel   │  │   3D Graph Visualizer   │  │
│  │  (Interview)  │  │   (Three.js Canvas)     │  │
│  └──────────────┘  └─────────────────────────┘  │
└─────────────────┬───────────────────────────────┘
                  │
                  ▼
┌─────────────────────────────────────────────────┐
│              Next.js API Routes                  │
│                                                  │
│  /api/interview        → Orchestrator + LLM + SSE│
│  /api/voice/extract    → Chunked extraction      │
│  /api/voice/transcribe → Whisper transcription   │
│  /api/sessions         → Session CRUD + Export   │
│  /api/graph/:id        → Graph data for viz      │
│  /api/benchmark        → Extraction comparison   │
│  /api/test             → Connection health checks│
└────────┬────────────────────┬───────────────────┘
         │                    │
         ▼                    ▼
┌────────────────┐   ┌────────────────────────────┐
│  LLM Provider  │   │         Neo4j              │
│  Anthropic     │   │  Knowledge Graph Storage    │
│  Gemini        │   │  bolt://localhost:7687      │
│  Ollama        │   │                             │
└────────────────┘   └────────────────────────────┘
```

## Key Components

| Component | Path | Purpose |
|---|---|---|
| Chat Overlay | `src/components/chat/ChatOverlay.tsx` | Interview UI with text, Q&A voice, and monologue modes |
| Transcript Panel | `src/components/chat/TranscriptPanel.tsx` | Left-side scrollable live transcript |
| 3D Scene | `src/components/visualization/SceneGraph.tsx` | Three.js canvas + NeuralScene orchestrator |
| Neural Scene | `src/components/visualization/neural/NeuralScene.tsx` | Composes all neural components (neurons, axons, particles, dendrites) |
| Neuron Field | `src/components/visualization/neural/NeuronField.tsx` | InstancedMesh neurons with custom GLSL (pulse, coalescence, fresnel glow) |
| Axon Connections | `src/components/visualization/neural/AxonConnection.tsx` | CatmullRom tube geometry with shader growth animation |
| Synaptic Particles | `src/components/visualization/neural/SynapticParticles.tsx` | 15K pooled GPU particles with burst-fire and periodic impulses |
| Dendrite System | `src/components/visualization/neural/DendriteSystem.tsx` | Instanced L-system branching per neuron |
| Camera Controller | `src/components/visualization/CameraController.tsx` | State machine camera (idle/fly/user) |
| Interview Orchestrator | `src/lib/interview/orchestrator.ts` | Core brain: prompt → LLM → extraction → Neo4j |
| Prompt System | `src/lib/interview/prompts.ts` | 4-layer prompt architecture |
| Entity Resolution | `src/lib/interview/entity-resolution.ts` | Fuzzy dedup, acronym detection, alias matching |
| Consolidation | `src/lib/interview/consolidation.ts` | Post-session LLM graph review and enrichment |
| Force Layout | `src/hooks/useForceLayout.ts` | d3-force-3d simulation as reusable hook |
| Formation Queue | `src/hooks/useFormationQueue.ts` | Detects new nodes/edges, queues birth/growth animations |
| Particle Budget | `src/hooks/useParticleBudget.ts` | FPS-adaptive particle count management |
| Web Speech Hook | `src/hooks/useWebSpeech.ts` | Browser-native speech recognition wrapper |
| Monologue Pipeline | `src/hooks/useMonologuePipeline.ts` | Adaptive auto-flush extraction with rolling context |
| Recording Replay | `src/hooks/useRecordingReplay.ts` | Audio/text file replay through pipeline |
| Export System | `src/lib/export/` | Cypher, JSON-LD, GraphML, prompt, thought cloud |
| Debug Logger | `src/lib/debug/logger.ts` | Structured session-scoped logging with Neo4j persistence |
| LLM Providers | `src/lib/llm/` | Anthropic, Gemini, Ollama adapters |
| Neo4j Queries | `src/lib/neo4j/queries.ts` | All Cypher operations |
| Stores | `src/stores/` | Zustand state (interview, graph, settings, debug) |

## Data Flow

### Text / Q&A mode

1. User types or speaks a message
2. `POST /api/interview` sends it to the Interview Orchestrator
3. Orchestrator builds a system prompt (persona + graph state + rhythm + extraction instructions)
4. LLM returns structured JSON: conversational response + extracted entities/relationships
5. Entities and relationships are written to Neo4j via Cypher
6. Conversational response streams back via SSE
7. Client fetches updated graph data and the 3D visualization re-renders

### Monologue mode

1. User speaks freely; Web Speech API captures sentences in real time
2. The pipeline accumulates sentences and auto-flushes adaptively — small frequent chunks when the LLM keeps up, larger batches when it falls behind
3. Chunks are submitted to `POST /api/voice/extract`; the LLM extracts entities/relationships guided by rolling context
4. New entities are written to Neo4j and merged into the live 3D visualization
5. On stop, a consolidation pass reviews the full graph to merge duplicates, normalize relationship types, and infer missing relationships

## Neo4j Schema

Cartographer uses `CRT_` prefixed labels to coexist with other data in the same Neo4j database.

```
(:CRT_Session)  -[:HAS_ENTITY]->     (:CRT_Entity)
(:CRT_Entity)   -[:CRT_REL]->        (:CRT_Entity)
(:CRT_Session)  -[:HAS_TYPE]->       (:CRT_Type)          # Meta-graph: type nodes
(:CRT_TypeRelPattern)                                      # Meta-graph: relationship patterns between types
(:CRT_Session)  -[:HAS_DEBUG_LOG]->   (:CRT_DebugLog)
```
