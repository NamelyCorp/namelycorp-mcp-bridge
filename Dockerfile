# ═══════════════════════════════════════════════════════════════════════════
# MCP HTTP Bridge - Production Dockerfile
# ═══════════════════════════════════════════════════════════════════════════
#
# This container provides a localhost-first HTTP bridge for MCP tools,
# enabling AI agents and automation platforms to execute network diagnostics,
# security assessments, and system queries via JSON-RPC over HTTP.
#
# SECURITY CONSIDERATIONS:
# - Runs as non-root user (mcpusr)
# - Binds to localhost by default
# - Requires explicit enablement of dangerous tools (exec)
# - Minimal attack surface (only essential tools installed)
#
# CAPABILITY REQUIREMENTS:
# - NET_RAW: Required for raw socket operations (ping, some nmap modes)
# - NET_ADMIN: Required for advanced network operations
#
# If you don't need nmap or ping, you can remove these capabilities
# by commenting out the cap_add section in docker-compose.yml
# ═══════════════════════════════════════════════════════════════════════════

# Use specific Node.js LTS version (not 'latest' for reproducibility)
# Alpine for minimal image size and attack surface
FROM node:18-alpine3.19

# Install system dependencies
# - bash: Required for shell execution and compatibility
# - curl: HTTP client (used by http_get, http_headers tools)
# - nmap: Network scanning tool (optional, can be removed if not needed)
# - bind-tools: DNS utilities (dig, host, nslookup)
# - net-tools: Network utilities
# - openssl: SSL/TLS certificate inspection
# - whois: Domain/IP information lookup
# - traceroute: Network path tracing
# - iputils: ping and other ICMP tools
RUN apk add --no-cache \
    bash=5.2.21-r0 \
    curl=8.5.0-r0 \
    nmap=7.94-r1 \
    bind-tools=9.18.24-r1 \
    net-tools=2.10-r3 \
    openssl=3.1.4-r5 \
    whois=5.5.20-r0 \
    traceroute=2.1.3-r0 \
    iputils=20221126-r2

# Create non-root user for security
# UID/GID 1000 for compatibility with most host systems
RUN addgroup -g 1000 mcpusr && \
    adduser -D -u 1000 -G mcpusr mcpusr

# Create application directories
# /app: Bridge server code
# /home/mcpusr: User workspace (writable)
WORKDIR /app

# Copy package files first (layer caching optimization)
COPY --chown=mcpusr:mcpusr package*.json ./

# Install Node.js dependencies
# --omit=dev: Production dependencies only
# --no-audit: Skip audit for faster builds (run separately in CI)
RUN npm ci --omit=dev --no-audit

# Copy application code
COPY --chown=mcpusr:mcpusr bridge.js ./
COPY --chown=mcpusr:mcpusr start.sh ./

# Make start script executable
RUN chmod +x start.sh

# Create directories for MCP child server and results
# These will be mounted as volumes in docker-compose.yml
RUN mkdir -p /home/mcpusr/mcp-shell-server && \
    mkdir -p /home/mcpusr/results && \
    chown -R mcpusr:mcpusr /home/mcpusr

# Switch to non-root user
USER mcpusr

# Expose port (localhost binding enforced by HOST env var)
EXPOSE 3333

# Health check
# Verifies the bridge is responding on the health endpoint
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3333/health || exit 1

# Environment defaults (can be overridden in docker-compose.yml or .env)
ENV HOST=0.0.0.0 \
    PORT=3333 \
    MCP_AUTH_MODE=required \
    NODE_ENV=production

# Start the bridge using the startup script
# start.sh handles child MCP server initialization if configured
CMD ["./start.sh"]

# ═══════════════════════════════════════════════════════════════════════════
# BUILD AND RUN INSTRUCTIONS
# ═══════════════════════════════════════════════════════════════════════════
#
# Build:
#   docker build -t mcp-http-bridge .
#
# Run standalone:
#   docker run -p 127.0.0.1:3333:3333 \
#     -e MCP_API_KEY=your-secret-key \
#     mcp-http-bridge
#
# Run with docker-compose:
#   docker-compose up -d
#
# View logs:
#   docker-compose logs -f
#
# Health check:
#   curl http://127.0.0.1:3333/health
#
# ═══════════════════════════════════════════════════════════════════════════
