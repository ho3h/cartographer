#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$ROOT_DIR/.env.local"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Missing .env.local at: $ENV_FILE" >&2
  exit 1
fi

if command -v neo4j-mcp >/dev/null 2>&1; then
  NEO4J_MCP_BIN="$(command -v neo4j-mcp)"
elif [[ -x "$HOME/go/bin/neo4j-mcp" ]]; then
  NEO4J_MCP_BIN="$HOME/go/bin/neo4j-mcp"
else
  echo "neo4j-mcp binary not found. Install with:" >&2
  echo "  go install github.com/neo4j/mcp/cmd/neo4j-mcp@latest" >&2
  exit 1
fi

# Load project-local Neo4j env vars.
set -a
source "$ENV_FILE"
set +a

export NEO4J_URI="${NEO4J_URI:-}"
export NEO4J_USERNAME="${NEO4J_USERNAME:-${NEO4J_USER:-}}"
export NEO4J_PASSWORD="${NEO4J_PASSWORD:-}"
export NEO4J_DATABASE="${NEO4J_DATABASE:-neo4j}"

if [[ -z "$NEO4J_URI" || -z "$NEO4J_USERNAME" || -z "$NEO4J_PASSWORD" ]]; then
  echo "Missing required Neo4j vars in .env.local." >&2
  echo "Expected: NEO4J_URI, NEO4J_USER (or NEO4J_USERNAME), NEO4J_PASSWORD" >&2
  exit 1
fi

# Default to read-only mode for safety; override with NEO4J_READ_ONLY=false.
export NEO4J_READ_ONLY="${NEO4J_READ_ONLY:-true}"

exec "$NEO4J_MCP_BIN" "$@"
