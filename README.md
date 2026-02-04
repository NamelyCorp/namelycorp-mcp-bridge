# NamelyCorp MCP Bridge

![NamelyCorp](assets/namelycorp.png)

The **NamelyCorp MCP Bridge** is a local-first, extensible HTTP/JSON-RPC bridge that exposes tools from one system so they can be safely accessed and controlled by another system — including AI agents and automation platforms such as **n8n**.

This project is designed to act as a **capability bridge**, not a cloud service.

## What This Is

- A consistent **API surface** for exposing local/system tools
- A bridge layer between otherwise disconnected systems
- A pattern for **tool discovery, execution, and control**
- Extensible: add new tools and make them immediately callable by agents

## What This Is Not

- Not a hosted SaaS
- Not a public-facing API
- Not a turnkey security product
- Not a sandbox for untrusted users

## Security Model

This bridge can be powerful. It ships with **defensive defaults**:

- Binds to `127.0.0.1` by default
- API key authentication **required by default**
- Command execution **disabled by default**
- CORS disabled unless explicitly configured
- Tools are introspectable via `/tools`

> **Do not expose this service directly to the public internet.**
> If you do, you are responsible for the consequences.

## Quick Start (Local)

### Requirements
- Node.js 18+
- npm

### Setup
```bash
git clone https://github.com/NamelyCorp/namelycorp-mcp-bridge.git
cd namelycorp-mcp-bridge
cp .env.example .env
```

Edit `.env` and set at least:
```env
MCP_API_KEY=your-long-random-key
```

### Run
```bash
npm install
npm start
```

### Verify
```bash
curl http://127.0.0.1:3333/health
```

## Tool Discovery

```http
GET /tools
Authorization: Bearer <MCP_API_KEY>
```

Returns tool metadata (name/description/parameters) and enabled/disabled state.

## Using With AI Agents (n8n, etc.)

Typical flow:
1. Agent calls `/tools` to discover capabilities
2. Agent selects a tool
3. Agent calls `/rpc` with parameters
4. Bridge executes and returns structured output

See **docs/api.md** for request/response examples.

## Smoke Test UI

Open `smoke-test.html` in a browser on the same machine as the bridge.

- Click **Check Health**
- Paste your API key and click **List Tools**

## Docker

Docker support is included for convenience. By default, compose binds to localhost.

If you change bind addresses/ports, you are changing the threat model.

## Maintenance Philosophy

This project tracks **latest** tooling by design to stay current.  
If you need strict reproducibility, pin versions in your fork.

## License

MIT
