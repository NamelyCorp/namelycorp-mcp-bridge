# API

The NamelyCorp MCP Bridge exposes a small HTTP API for tool discovery and execution.

> Intended use: **local-first** automation and AI agent integration.  
> Do not expose the bridge to the public internet.

## Authentication

By default, requests require an API key.

Send either:

- `Authorization: Bearer <MCP_API_KEY>`
- `x-api-key: <MCP_API_KEY>`

If auth is required and missing/invalid, you will receive `401 Unauthorized`.

## Endpoints

### `GET /health`

Basic liveness check.

**Example**
```bash
curl -s http://127.0.0.1:3333/health
```

### `GET /tools`

Returns tool metadata and enabled/disabled state.

**Example**
```bash
curl -s http://127.0.0.1:3333/tools \
  -H "Authorization: Bearer $MCP_API_KEY"
```

### `POST /rpc`

Executes a tool call. The bridge supports two common payload shapes:

#### A) Tool-form payload

**Request**
```bash
curl -s http://127.0.0.1:3333/rpc \
  -H "Authorization: Bearer $MCP_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "tool": "dns_lookup",
    "query": { "name": "namelycorp.com" }
  }'
```

**Response (shape)**
```json
{
  "ok": true,
  "tool": "dns_lookup",
  "result": { "stdout": "...", "stderr": "", "code": 0 }
}
```

#### B) JSON-RPC 2.0 payload

**Request**
```bash
curl -s http://127.0.0.1:3333/rpc \
  -H "Authorization: Bearer $MCP_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc": "2.0",
    "method": "tools/list",
    "params": {},
    "id": 1
  }'
```

**Response (shape)**
```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "tools": [ /* tool metadata */ ]
  }
}
```

> If the bridge is configured to forward unknown JSON-RPC methods to an MCP child process, those methods may be proxied.

## Errors

- `400` for invalid JSON or invalid request format
- `401` for missing/invalid API key (when required)
- `404` for unknown routes
- `500` for unexpected execution errors

## Streaming (SSE)

If enabled by your build/config, the bridge may expose an SSE endpoint (Server-Sent Events) for streaming status.

SSE should be treated as local-only. Ensure CORS settings match your intended clients.
