# Changelog

All notable changes to the MCP HTTP Bridge will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [1.0.0] - 2025-02-04

### 🎉 Initial Release

First production-ready release of the MCP HTTP Bridge.

### Added

#### Core Features
- HTTP/JSON-RPC bridge for MCP-compatible tools
- Localhost-first architecture (127.0.0.1 binding)
- Three authentication modes: `required`, `optional`, `off`
- Configurable CORS with origin allowlisting
- Server-Sent Events (SSE) for real-time logging
- Structured JSON logging with secret redaction

#### Security
- API key authentication (X-API-Key and Bearer token support)
- Mandatory authentication by default (`MCP_AUTH_MODE=required`)
- Server refuses to start without API key when auth is required
- Rate limiting (120 requests per 30 seconds)
- Security headers via Helmet.js
- Non-root user execution in Docker (mcpusr)
- Command whitelisting for exec tool

#### Tools - SAFE MODE (Default)
- `whoami` - Current user and working directory
- `ping_host` - ICMP ping tests with packet count limit
- `dns_lookup` - DNS resolution via host command
- `http_get` - HTTP content fetching with size limits
- `http_headers` - HTTP header inspection
- `tcp_connect` - TCP port connectivity testing
- `traceroute_host` - Network path tracing
- `ssl_cert_info` - SSL/TLS certificate information
- `whois_lookup` - Domain/IP WHOIS queries
- `tcp_banner` - Service banner grabbing

#### Tools - OPS MODE
- `nmap_scan` - Network port scanning (requires nmap binary)

#### Tools - AGENT MODE
- `exec` - Arbitrary command execution with strict whitelisting
  - Disabled by default (`MCP_ENABLE_EXEC=false`)
  - Requires authentication enabled
  - Requires non-empty whitelist
  - Validates first word of command against whitelist

#### Endpoints
- `GET /health` - Server health and configuration status
- `GET /tools` - Tool introspection with metadata
- `GET /sse` - Server-Sent Events stream
- `POST /rpc` - JSON-RPC 2.0 and simple tool invocation
- `GET /mcp/*` - Legacy MCP protocol endpoints

#### Docker
- Alpine-based image (minimal attack surface)
- Multi-stage build support
- Health check configuration
- Optional network capabilities (NET_RAW, NET_ADMIN)
- Volume mounts for child MCP server and results
- docker-compose.yml with localhost binding

#### Documentation
- Comprehensive README.md with quickstart guides
- SECURITY.md with threat model and best practices
- .env.example with detailed configuration comments
- Inline code documentation and comments
- Usage examples (curl, n8n integration)

#### Configuration
- Environment-based configuration via .env
- Capability tiers (SAFE/OPS/AGENT modes)
- Child MCP server support (optional)
- Container execution prefix support
- Configurable tool binaries (NMAP_BIN)

### Security

#### Default Security Posture
- ✅ Localhost binding (127.0.0.1)
- ✅ Authentication required
- ✅ CORS disabled
- ✅ exec tool disabled
- ✅ Non-root user (Docker)
- ✅ Rate limiting enabled

#### Validation Rules
- Server refuses to start if `MCP_AUTH_MODE=required` and no API key
- Server refuses to start if `MCP_ENABLE_EXEC=true` without whitelist
- Server refuses to start if exec enabled with `MCP_AUTH_MODE=off`
- CORS origins must be explicitly configured (no wildcards)
- Exec tool not registered unless explicitly enabled

### Performance
- Compression middleware for reduced bandwidth
- Connection keep-alive for SSE
- Efficient logging with minimal overhead
- Rate limiting to prevent abuse

### Developer Experience
- npm scripts for common tasks (start, dev, lint, test)
- Docker build and compose scripts
- Clear error messages with actionable guidance
- Structured logs for debugging
- Tool introspection endpoint

---

## [Unreleased]

### Planned Features
- [ ] WebSocket support for bidirectional communication
- [ ] Plugin system for custom tools
- [ ] Built-in metrics and monitoring dashboard
- [ ] Multi-factor authentication support
- [ ] Role-based access control (RBAC)
- [ ] Request/response caching
- [ ] Batch tool execution
- [ ] Async job queue for long-running tasks

### Under Consideration
- [ ] gRPC support alongside HTTP
- [ ] GraphQL endpoint for tool introspection
- [ ] Built-in rate limit customization per tool
- [ ] Tool execution sandboxing (additional isolation)
- [ ] S3/blob storage integration for results
- [ ] Kubernetes deployment templates

---

## Version History

### Version Numbering

This project follows [Semantic Versioning](https://semver.org/):

- **MAJOR** version: Incompatible API changes
- **MINOR** version: New functionality (backwards-compatible)
- **PATCH** version: Backwards-compatible bug fixes

### Release Schedule

- **Major releases**: As needed (breaking changes)
- **Minor releases**: Monthly (new features)
- **Patch releases**: Weekly or as needed (bug fixes, security)

### Support Policy

- **Latest major version**: Full support (features + security)
- **Previous major version**: Security fixes only (6 months)
- **Older versions**: No support (please upgrade)

---

## Contributing

See our [Contributing Guidelines](CONTRIBUTING.md) for:
- How to propose changes
- Code style and standards
- Testing requirements
- Pull request process

---

## Links

- [GitHub Repository](https://github.com/namelycorp/mcp-http-bridge)
- [Issue Tracker](https://github.com/namelycorp/mcp-http-bridge/issues)
- [Security Policy](SECURITY.md)
- [License](LICENSE)

---

[1.0.0]: https://github.com/namelycorp/mcp-http-bridge/releases/tag/v1.0.0
[Unreleased]: https://github.com/namelycorp/mcp-http-bridge/compare/v1.0.0...HEAD
