# Debugging Guide

## Enable Debug Mode

Toggle **Debug Mode** in [Settings](http://localhost:3000/settings) to get full visibility into what happens during each interview exchange.

## What You'll See

1. A yellow `DEBUG <session-id>` badge appears in the top-left — click to copy the session ID
2. A collapsible debug panel appears in the bottom-right showing color-coded logs:
   - **orchestrator** (purple) — graph context loading, system prompt construction, LLM stream timing, extraction parsing
   - **neo4j-write** (green) — per-entity and per-relationship write success/failure
   - **sse** (orange) — client-side event tracking (graph deltas, errors)
3. Click any log entry to expand its data payload (entity names, counts, error details)
4. Use the filter box to search by category, message text, or level
5. Logs are persisted to Neo4j as `CRT_DebugLog` nodes and survive page reloads

## Query Debug Logs in Neo4j

```cypher
MATCH (s:CRT_Session {id: "<session-id>"})-[:HAS_DEBUG_LOG]->(d:CRT_DebugLog)
RETURN d.timestamp, d.level, d.category, d.message, d.data
ORDER BY d.timestamp
```

## Fetch via API

```
GET /api/sessions/<session-id>/debug-logs
```
