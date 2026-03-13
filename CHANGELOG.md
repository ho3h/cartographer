# Changelog

## [Unreleased] — Neural Synapse Visualization

Branch: `feat/neural-visualization`

### Added

- **Zero-config Neo4j auto-provisioning** via [`neo4j-local`](https://github.com/johnymontana/neo4j-local):
  - Neo4j binary and JRE auto-downloaded on first run, cached for subsequent starts
  - APOC plugin pre-installed
  - Graceful shutdown on SIGINT/SIGTERM
  - Falls back to external Neo4j when `NEO4J_URI` env var is set or port 7687 is already occupied
  - New files: `src/lib/neo4j/provisioner.ts`, `src/instrumentation.ts`

### Fixed

- **Voice Q&A mode stops transcribing after 2-3 questions** — `useWebSpeech()` returns a new object literal each render, causing `useEffect` dependency arrays to re-trigger and clear the restart timer before it could fire. Fixed with a stable `speechRef` pattern in `ChatOverlay.tsx`.
- **Extra newline at end of assistant messages** — LLM streaming responses can end with trailing whitespace. Added `trimLastMessage()` to `interview-store.ts`, called in the `finally` block of `handleSend` after streaming completes.

### Removed

- **Anthropic provider** — removed entirely. Only Google Gemini and Ollama (local) are supported.
  - Deleted `src/lib/llm/anthropic.ts`
  - Removed `@anthropic-ai/sdk` from dependencies
  - Removed Anthropic from settings UI, provider factory, config resolver, env files
  - Added v9→v10 settings migration to auto-migrate users from Anthropic to Gemini defaults

### Changed

- `src/lib/neo4j/driver.ts` — added `setCredentials()` for dynamic credential injection from provisioner; env var fallback preserved
- `next.config.ts` — added `serverExternalPackages` for neo4j-local native Node.js modules
- **Neo4j Desktop is no longer a prerequisite** — removed from README setup instructions

### Also added

- **Neural synapse visualization** replacing the PS1-aesthetic terrain system:
  - `NeuronField` — InstancedMesh with custom GLSL shaders (pulse animation, coalescence on birth, fresnel rim glow). Entity type mapped to saturated color palette via consistent hashing.
  - `AxonConnection` — CatmullRomCurve3 TubeGeometry with shader-driven growth animation (`uProgress` 0→1 over 1.5s). Organic arc with perpendicular offset for visual variety.
  - `SynapticParticles` — pooled Points system (15K max) with free-list management. Burst-fires 80-120 bright particles on new relationships, periodic impulses of 30-50 particles every 2-4s per connection.
  - `DendriteSystem` — instanced cylinders with seeded L-system branching (3-5 branches per neuron), biased toward neighbor positions.
  - `AmbientParticles` — 8K background Points with Brownian drift via sin/cos vertex shader.
  - `NeuralPostEffects` — Bloom (mipmapBlur, intensity 1.5, threshold 0.2) + Vignette (darkness 0.5).
  - `NeuralScene` — top-level orchestrator composing all neural components.
- **`useForceLayout` hook** — extracted d3-force-3d simulation into reusable hook with pure 3D layout. Returns both `positions` state (React renders) and `positionsRef` (useFrame animation).
- **`useFormationQueue` hook** — detects new nodes/edges by diffing previous vs current state. Queues FormationEvent[] with timestamps and type (neuron_birth, axon_growth, burst_fire).
- **`useParticleBudget` hook** — FPS-adaptive particle count management using rolling average in useFrame.

### Changed

- `SceneGraph` simplified from ~530 lines to ~50 lines (Canvas + NeuralScene)
- Camera position moved closer: `[0, 8, 15]` (from `[0, 12, 20]`)
- Background changed to `#050510` (very dark blue-black)
- Canvas `powerPreference` changed from `low-power` to `high-performance`
- `CameraController` fly-to offset reduced for closer neural view
- `VisualizationPanel` stripped of terrain prop subscriptions
- `graph-store` cleaned of all terrain state (heightmap, explorationMap, sentimentColorMap, slopeMap)

### Removed

- `src/lib/terrain/` — entire directory (heightmap, exploration-map, sentiment-map, slope-map, rivers, territory-map)
- `TerrainMesh.tsx`, `ParticleField.tsx`, `RiverLines.tsx`, `TerritoryLabels.tsx`, `PostEffects.tsx`
- `shaders/terrain-material.ts`
- `TerrainBounds` interface from types

### Fixed

- **Blank visualization bug** — `useForceLayout` computed positions in useEffect but returned a ref that never triggered re-renders. Added `useState` + `setPositions()` to trigger component updates.
- **InstancedMesh geometry sharing** — `NeuronField` and `DendriteSystem` used shared module-level geometry with `<primitive attach>` pattern that broke with R3F reconciler. Changed to component-local geometry via `useMemo` with imperative `setAttribute()`.
- **Shader uniform conflict** — fragment shader declared `uniform vec3 cameraPosition` which conflicts with Three.js built-in. Renamed to `uCameraPos`.
- **Synaptic particles followed straight lines** — particles used `mix(startPos, endPos, t)` instead of following the curved axon paths. Replaced with cubic Bezier interpolation in vertex shader (4 control points per particle: `aP0`–`aP3`). `buildAxonCurve()` exported from AxonConnection so NeuralScene samples the same curve for particle paths. `fitBezierControlPoints()` converts sampled curve points to Bezier control points.
- **Non-deterministic axon curves** — `Math.random()` inside `useMemo` caused axon arc offsets to change on re-render. Replaced with `seededRandom()` based on start/end positions for stable, deterministic curves.
- **Periodic impulse jitter** — `SynapticParticles` recalculated `Math.random()` interval every frame in `useFrame`, causing particles to fire too frequently. Added `periodicIntervalRef` to store stable intervals per edge, re-randomized only after each impulse fires.

---

## [0.2.0] — 2026-03-01 — Voice & Intelligence

### Added

- **Voice interview modes** — two new ways to interact beyond text:
  - "Let me talk" (monologue): speak freely, entities extracted in real time during pauses
  - "Ask me questions" (Q&A): AI asks questions via typed text, user responds by voice
- **Web Speech API integration** (`useWebSpeech` hook) — browser-native speech recognition (Chrome/Edge), replacing the expensive OpenAI Realtime API
- **Monologue pipeline** (`useMonologuePipeline` hook) — sequential chunk queue with rolling context to prevent duplicate entity extraction across speech segments
- **Smart entity resolution** (`entity-resolution.ts`) — client-side fuzzy dedup using Levenshtein distance, acronym detection (e.g. "MIT" ↔ "Massachusetts Institute of Technology"), and substring matching
- **Confidence scoring** — entities and relationships now carry a 0–1 confidence value (explicit, mentioned, or inferred)
- **Alias tracking** — entities track alternative names; extraction prompt instructs LLM to use canonical names
- **Hierarchical type inference** — `parentType` field enables type hierarchies (e.g. University → Organization)
- **Inferred relationships** — LLM suggests strongly-implied-but-unstated connections between entities
- **Post-session consolidation** (`consolidation.ts`) — LLM reviews the full graph after monologue to merge duplicates, enrich sparse descriptions, and suggest missing relationships
- **Recording replay** (`useRecordingReplay` hook) — load audio files (transcribed via Whisper API) or text files and replay through the monologue pipeline
- **Whisper transcription endpoint** (`/api/voice/transcribe`) — server-side audio-to-text with timestamp segments
- **Transcript panel** (`TranscriptPanel.tsx`) — left-side scrollable overlay showing the user's speech in real time, with interim text pulsing and auto-scroll
- **Benchmark system** (`/benchmark`) — dev tool to compare progressive (chunked) vs batch (single-shot) extraction, with entity recall/precision, relationship coverage, and type consistency scores
- **Neo4j entity merge** (`mergeEntities` query) — transfers all relationships from one entity to another and deletes the source, used by consolidation

### Changed

- **Chat overlay restructured** — idle state now shows three start options (text, monologue, Q&A); mode-specific overlays during active sessions
- **Extraction prompt expanded** — includes entity resolution instructions, confidence scoring, type hierarchy inference, and relationship inference rules
- **Chunk extraction refactored** (`/api/voice/extract`) — supports three modes: `chunk` (monologue), `transcript` (Q&A/legacy), and `consolidation`
- **Settings simplified** — voice config no longer requires OpenAI API key; replaced with mode selector and silence timeout slider
- **Settings store migrated** (v4 → v5) — removed `openaiApiKey`, `voice`, `model` from VoiceConfig; added `defaultMode` and `silenceTimeoutMs`
- **Interview store extended** — now tracks `transcript` entries and `interviewMode`, both persisted to localStorage
- **Extraction Zod schema extended** — validates `confidence`, `aliases`, `parentType`, and `inferredRelationships`
- **Write extraction updated** — passes confidence and aliases to Neo4j entity creation; writes inferred relationships with confidence property

### Removed

- `useRealtimeVoice.ts` — OpenAI Realtime API hook (replaced by Web Speech API)
- `/api/voice/token/route.ts` — OpenAI ephemeral token endpoint (no longer needed)
- `useVoiceInput.ts` — legacy voice input hook
- `ChatInput.tsx`, `ChatPanel.tsx` — replaced by unified `ChatOverlay.tsx`

### Fixed

- Session not created before monologue pipeline starts, causing "sessionId is required" errors
