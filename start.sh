#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════════
# MCP HTTP Bridge - Container Startup Script
# ═══════════════════════════════════════════════════════════════════════════
#
# This script handles container initialization and process management:
#   1. Validates environment
#   2. Installs child MCP server dependencies (if configured)
#   3. Builds TypeScript child server (if needed)
#   4. Starts the HTTP bridge
#
# SECURITY:
# - Runs as non-root user (mcpusr) in production
# - Drops privileges if started as root
#
# ERROR HANDLING:
# - Exit on any error (set -e)
# - Exit on undefined variables (set -u)
# - Propagate errors in pipelines (set -o pipefail)
# ═══════════════════════════════════════════════════════════════════════════

set -Eeuo pipefail

# ─────────────────────────────────────────────────────────────────────────────
# Configuration Variables
# ─────────────────────────────────────────────────────────────────────────────

# Server binding configuration (defaults from environment or fallback)
HOST="${HOST:-0.0.0.0}"
PORT="${PORT:-3333}"

# Child MCP server configuration (optional)
# MCP_CWD: Working directory for child server
# MCP_CMD: Command to execute (e.g., 'node')
# MCP_ARGS: Arguments for command (e.g., 'dist/index.js')
MCP_ROOT="${MCP_CWD:-/home/mcpusr/mcp-shell-server}"

# Bridge server location (always in /app)
BRIDGE_DIR="/app"

# ─────────────────────────────────────────────────────────────────────────────
# Startup Banner
# ─────────────────────────────────────────────────────────────────────────────

echo "════════════════════════════════════════════════════════════════"
echo "MCP HTTP Bridge - Container Starting"
echo "════════════════════════════════════════════════════════════════"
echo "Node.js version: $(node -v)"
echo "npm version: $(npm -v)"
echo "User: $(whoami) (UID: $(id -u))"
echo "Bridge directory: ${BRIDGE_DIR}"
echo "MCP root directory: ${MCP_ROOT}"
echo "════════════════════════════════════════════════════════════════"

# ─────────────────────────────────────────────────────────────────────────────
# Validate MCP Root Directory
# ─────────────────────────────────────────────────────────────────────────────

# Check if MCP_ROOT exists (required if MCP_CMD is set)
if [[ ! -d "$MCP_ROOT" ]]; then
  echo "⚠️  WARNING: MCP root directory not found: $MCP_ROOT"
  echo "   This is OK if you're not using a child MCP server."
  echo "   If you intended to use MCP_CMD, check your volume mounts."
  
  # If MCP_CMD is set, this is an error
  if [[ -n "${MCP_CMD:-}" && "$MCP_CMD" != "false" && "$MCP_CMD" != "true" && "$MCP_CMD" != "/bin/true" ]]; then
    echo "❌ ERROR: MCP_CMD is set but MCP_ROOT directory is missing!"
    echo "   MCP_CMD: ${MCP_CMD}"
    echo "   Expected directory: ${MCP_ROOT}"
    exit 1
  fi
fi

# ─────────────────────────────────────────────────────────────────────────────
# Create Logs Directory (Child MCP Server)
# ─────────────────────────────────────────────────────────────────────────────

# Create logs directory for child MCP server (if MCP_ROOT exists)
# This directory must be writable without requiring chown
if [[ -d "$MCP_ROOT" ]]; then
  echo "Creating logs directory: ${MCP_ROOT}/logs"
  mkdir -p "$MCP_ROOT/logs" || true
  
  # If running as root, change ownership to mcpusr
  if [[ "$(id -u)" == "0" ]]; then
    echo "Changing ownership of logs directory to mcpusr:mcpusr"
    chown -R mcpusr:mcpusr "$MCP_ROOT/logs" || true
  fi
  
  # Ensure logs directory is writable
  chmod 775 "$MCP_ROOT/logs" || true
  touch "$MCP_ROOT/logs/mcp_server.log" || true
fi

# ─────────────────────────────────────────────────────────────────────────────
# Install Child MCP Server Dependencies
# ─────────────────────────────────────────────────────────────────────────────

# If MCP_ROOT exists and contains a package.json, install dependencies
if [[ -d "$MCP_ROOT" ]]; then
  cd "$MCP_ROOT"
  
  if [[ ! -d node_modules ]]; then
    echo "════════════════════════════════════════════════════════════════"
    echo "Installing child MCP server dependencies..."
    echo "════════════════════════════════════════════════════════════════"
    
    # Use npm ci if package-lock.json exists (faster, more deterministic)
    # Otherwise fall back to npm install
    if [[ -f package-lock.json ]]; then
      echo "Using npm ci (package-lock.json found)"
      npm ci --omit=dev || npm ci || npm install --omit=dev
    else
      echo "Using npm install (no package-lock.json)"
      npm install --omit=dev
    fi
    
    echo "✅ Dependencies installed"
  else
    echo "✅ node_modules already exists, skipping dependency installation"
  fi
fi

# ─────────────────────────────────────────────────────────────────────────────
# Build Child MCP Server (TypeScript)
# ─────────────────────────────────────────────────────────────────────────────

# If tsconfig.json exists but dist/index.js doesn't, build the project
if [[ -d "$MCP_ROOT" ]]; then
  cd "$MCP_ROOT"
  
  ENTRY=""
  
  # Detect if this is a TypeScript project that needs building
  if [[ -f tsconfig.json && ! -f dist/index.js ]]; then
    echo "════════════════════════════════════════════════════════════════"
    echo "Building TypeScript child MCP server..."
    echo "════════════════════════════════════════════════════════════════"
    
    # Try to use 'npm run build' if available, otherwise use tsc directly
    if npm run | grep -qE '^\s*build'; then
      echo "Using 'npm run build'"
      npm run build
    else
      echo "Using 'npx tsc'"
      npx tsc
    fi
    
    echo "✅ Build complete"
  fi
  
  # ───────────────────────────────────────────────────────────────────────────
  # Determine Entry Point
  # ───────────────────────────────────────────────────────────────────────────
  
  # Priority:
  #   1. dist/index.js (compiled TypeScript)
  #   2. index.js (JavaScript)
  #   3. src/index.ts (TypeScript with ts-node)
  
  if [[ -f dist/index.js ]]; then
    ENTRY="dist/index.js"
    echo "✅ Entry point: ${ENTRY}"
  elif [[ -f index.js ]]; then
    ENTRY="index.js"
    echo "✅ Entry point: ${ENTRY}"
  elif [[ -f src/index.ts ]]; then
    ENTRY="src/index.ts"
    echo "✅ Entry point: ${ENTRY} (using ts-node)"
    # Enable ts-node for runtime TypeScript execution
    export NODE_OPTIONS="--require ts-node/register/transpile-only ${NODE_OPTIONS:-}"
  else
    echo "⚠️  WARNING: No entry point found in ${MCP_ROOT}"
    echo "   Looked for: dist/index.js, index.js, src/index.ts"
    echo "   Child MCP server will not be started"
  fi
  
  # Export entry point for bridge.js to use
  if [[ -n "$ENTRY" ]]; then
    export MCP_ARGS="$ENTRY"
  fi
fi

# ─────────────────────────────────────────────────────────────────────────────
# Start HTTP Bridge Server
# ─────────────────────────────────────────────────────────────────────────────

cd "$BRIDGE_DIR"

echo "════════════════════════════════════════════════════════════════"
echo "Starting MCP HTTP Bridge"
echo "════════════════════════════════════════════════════════════════"
echo "Host: ${HOST}"
echo "Port: ${PORT}"
echo "MCP Working Directory: ${MCP_CWD:-<not set>}"
echo "MCP Command: ${MCP_CMD:-<not set>}"
echo "MCP Args: ${MCP_ARGS:-<not set>}"
echo "════════════════════════════════════════════════════════════════"

# Export configuration for bridge.js
export HOST
export PORT
export MCP_CWD="$MCP_ROOT"
export MCP_CMD="${MCP_CMD:-}"
export MCP_ARGS="${MCP_ARGS:-}"

# ───────────────────────────────────────────────────────────────────────────
# Privilege Dropping
# ───────────────────────────────────────────────────────────────────────────

# If we started as root (UID 0), drop to mcpusr for security
# Otherwise, run as current user
if [[ "$(id -u)" == "0" ]]; then
  echo "🔒 Dropping privileges: root -> mcpusr"
  exec runuser -u mcpusr -- node /app/bridge.js
else
  echo "🔒 Running as user: $(whoami)"
  exec node /app/bridge.js
fi

# ═══════════════════════════════════════════════════════════════════════════
# This point should never be reached (exec replaces the process)
# ═══════════════════════════════════════════════════════════════════════════
