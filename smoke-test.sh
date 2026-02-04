#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════════
# MCP HTTP Bridge - Smoke Test Script
# ═══════════════════════════════════════════════════════════════════════════
#
# Quick validation script to verify installation and configuration.
# Run this after installation to ensure everything is working correctly.
#
# Usage:
#   chmod +x smoke-test.sh
#   ./smoke-test.sh
#
# ═══════════════════════════════════════════════════════════════════════════

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Configuration
HOST="${HOST:-127.0.0.1}"
PORT="${PORT:-3333}"
BASE_URL="http://${HOST}:${PORT}"

echo "════════════════════════════════════════════════════════════════"
echo "MCP HTTP Bridge - Smoke Test"
echo "════════════════════════════════════════════════════════════════"
echo ""

# ─────────────────────────────────────────────────────────────────────────────
# Helper Functions
# ─────────────────────────────────────────────────────────────────────────────

pass() {
  echo -e "${GREEN}✓${NC} $1"
}

fail() {
  echo -e "${RED}✗${NC} $1"
}

warn() {
  echo -e "${YELLOW}⚠${NC} $1"
}

test_endpoint() {
  local endpoint="$1"
  local description="$2"
  local expected_status="${3:-200}"
  
  if [ -n "$API_KEY" ]; then
    response=$(curl -s -w "\n%{http_code}" -H "X-API-Key: $API_KEY" "${BASE_URL}${endpoint}" 2>/dev/null || echo -e "\n000")
  else
    response=$(curl -s -w "\n%{http_code}" "${BASE_URL}${endpoint}" 2>/dev/null || echo -e "\n000")
  fi
  
  status=$(echo "$response" | tail -n1)
  body=$(echo "$response" | sed '$d')
  
  if [ "$status" = "$expected_status" ]; then
    pass "$description"
    return 0
  else
    fail "$description (HTTP $status, expected $expected_status)"
    return 1
  fi
}

# ─────────────────────────────────────────────────────────────────────────────
# Pre-flight Checks
# ─────────────────────────────────────────────────────────────────────────────

echo "Pre-flight checks:"
echo ""

# Check if curl is available
if ! command -v curl &> /dev/null; then
  fail "curl is not installed (required for testing)"
  echo ""
  echo "Install curl:"
  echo "  Ubuntu/Debian: sudo apt-get install curl"
  echo "  macOS: brew install curl"
  echo "  Windows: Install Git Bash or WSL"
  exit 1
fi
pass "curl is installed"

# Check if server is running
if ! curl -s -o /dev/null -w "%{http_code}" "${BASE_URL}/health" | grep -q "200\|401"; then
  fail "Server is not responding at ${BASE_URL}"
  echo ""
  echo "Start the server first:"
  echo "  Native: npm start"
  echo "  Docker: docker-compose up -d"
  exit 1
fi
pass "Server is responding at ${BASE_URL}"

# Check if API key is set (if auth is enabled)
if [ -z "$MCP_API_KEY" ]; then
  warn "MCP_API_KEY not set (authentication may be required)"
  echo "  If authentication is enabled, set: export MCP_API_KEY=your-key"
else
  API_KEY="$MCP_API_KEY"
  pass "API key is configured"
fi

echo ""

# ─────────────────────────────────────────────────────────────────────────────
# Endpoint Tests
# ─────────────────────────────────────────────────────────────────────────────

echo "Testing endpoints:"
echo ""

# Test health endpoint (should work without auth)
if curl -s "${BASE_URL}/health" | grep -q '"ok":true'; then
  pass "GET /health (no auth)"
else
  fail "GET /health (no auth)"
fi

# Test health with auth (if API key is set)
if [ -n "$API_KEY" ]; then
  test_endpoint "/health" "GET /health (with auth)"
fi

# Test tools endpoint
test_endpoint "/tools" "GET /tools"

# Test root endpoint
test_endpoint "/" "GET /"

echo ""

# ─────────────────────────────────────────────────────────────────────────────
# Tool Execution Tests
# ─────────────────────────────────────────────────────────────────────────────

echo "Testing tool execution:"
echo ""

# Test whoami tool (safe, always available)
if [ -n "$API_KEY" ]; then
  response=$(curl -s -X POST "${BASE_URL}/rpc" \
    -H "X-API-Key: $API_KEY" \
    -H "Content-Type: application/json" \
    -d '{
      "tool": "whoami",
      "query": {}
    }' 2>/dev/null)
  
  if echo "$response" | grep -q '"success":true'; then
    pass "Tool execution: whoami"
  else
    fail "Tool execution: whoami"
    echo "Response: $response"
  fi
else
  warn "Skipping tool tests (no API key)"
fi

echo ""

# ─────────────────────────────────────────────────────────────────────────────
# Configuration Check
# ─────────────────────────────────────────────────────────────────────────────

echo "Configuration analysis:"
echo ""

# Check health response for configuration details
if [ -n "$API_KEY" ]; then
  health_response=$(curl -s -H "X-API-Key: $API_KEY" "${BASE_URL}/health")
else
  health_response=$(curl -s "${BASE_URL}/health")
fi

# Extract config from health response
if echo "$health_response" | grep -q '"authMode"'; then
  auth_mode=$(echo "$health_response" | grep -o '"authMode":"[^"]*"' | cut -d'"' -f4)
  echo "Auth Mode: $auth_mode"
  
  if [ "$auth_mode" = "off" ]; then
    warn "Authentication is DISABLED (unsafe for production)"
  elif [ "$auth_mode" = "required" ]; then
    pass "Authentication is REQUIRED (recommended)"
  else
    warn "Authentication is OPTIONAL"
  fi
fi

if echo "$health_response" | grep -q '"corsEnabled"'; then
  cors_enabled=$(echo "$health_response" | grep -o '"corsEnabled":[^,}]*' | cut -d':' -f2)
  if [ "$cors_enabled" = "true" ]; then
    echo "CORS: Enabled"
  else
    pass "CORS: Disabled (most secure)"
  fi
fi

if echo "$health_response" | grep -q '"execEnabled"'; then
  exec_enabled=$(echo "$health_response" | grep -o '"execEnabled":[^,}]*' | cut -d':' -f2)
  if [ "$exec_enabled" = "true" ]; then
    warn "exec tool is ENABLED (use with caution)"
  else
    pass "exec tool is DISABLED (safe mode)"
  fi
fi

echo ""

# ─────────────────────────────────────────────────────────────────────────────
# Security Recommendations
# ─────────────────────────────────────────────────────────────────────────────

echo "Security recommendations:"
echo ""

# Check if running on localhost
if [ "$HOST" != "127.0.0.1" ] && [ "$HOST" != "localhost" ]; then
  warn "Server is NOT bound to localhost (HOST=$HOST)"
  echo "  For security, use: HOST=127.0.0.1"
else
  pass "Server is bound to localhost"
fi

# Check if .env exists
if [ -f ".env" ]; then
  pass ".env file exists"
  
  # Check if .env is in .gitignore
  if [ -f ".gitignore" ] && grep -q "^\.env$" .gitignore; then
    pass ".env is in .gitignore"
  else
    warn ".env may not be in .gitignore (check to prevent secret leaks)"
  fi
else
  warn ".env file not found"
  echo "  Create from template: cp .env.example .env"
fi

# Check file permissions on .env
if [ -f ".env" ]; then
  perms=$(stat -c "%a" .env 2>/dev/null || stat -f "%A" .env 2>/dev/null)
  if [ "$perms" = "600" ] || [ "$perms" = "400" ]; then
    pass ".env has secure permissions ($perms)"
  else
    warn ".env permissions are $perms (recommend 600)"
    echo "  Fix with: chmod 600 .env"
  fi
fi

echo ""

# ─────────────────────────────────────────────────────────────────────────────
# Summary
# ─────────────────────────────────────────────────────────────────────────────

echo "════════════════════════════════════════════════════════════════"
echo "Smoke test complete!"
echo "════════════════════════════════════════════════════════════════"
echo ""

if [ -n "$API_KEY" ]; then
  echo "Server is operational and ready for use."
else
  echo "Server is running, but authentication status is unknown."
  echo "Set MCP_API_KEY environment variable for authenticated tests."
fi

echo ""
echo "Next steps:"
echo "  1. Review configuration: GET ${BASE_URL}/health"
echo "  2. List available tools: GET ${BASE_URL}/tools"
echo "  3. Test tool execution: See README.md for examples"
echo ""
echo "Documentation: README.md"
echo "Security guide: SECURITY.md"
echo ""
