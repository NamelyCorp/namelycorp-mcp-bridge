// ─────────────────────────────────────────────────────────────────────────────
// MCP HTTP Bridge (Production) — NamelyCorp
// 
// A localhost-first HTTP/JSON-RPC bridge that exposes MCP-compatible tools
// for AI agents, automation frameworks (n8n), and local development.
//
// SECURITY MODEL:
// - Localhost binding by default (127.0.0.1:3333)
// - API authentication required by default
// - CORS disabled by default (explicit allowlist required)
// - Dangerous tools (exec) disabled by default
// - Command whitelisting enforced when exec is enabled
//
// NOT INTENDED FOR:
// - Public internet exposure
// - Multi-tenant environments
// - Untrusted networks
// - Production hosting without proper hardening
//
// Node.js >= 18 required
// ─────────────────────────────────────────────────────────────────────────────

'use strict';

// Ensure common system paths are available
process.env.PATH =
  (process.env.PATH || '') +
  ':/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';

const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const bodyParser = require('body-parser');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const { spawn, exec } = require('child_process');

// ─────────────────────────────────────────────────────────────────────────────
// CONFIGURATION & ENVIRONMENT VARIABLES
// ─────────────────────────────────────────────────────────────────────────────

// Server binding
const HOST = process.env.HOST || '127.0.0.1';
const PORT = parseInt(process.env.PORT || '3333', 10);

// Authentication mode
// - 'required' (DEFAULT): Server refuses to start without MCP_API_KEY
// - 'optional': API key checked if provided, but server starts without it
// - 'off': No authentication (UNSAFE, use only in isolated environments)
const AUTH_MODE = (process.env.MCP_AUTH_MODE || 'required').toLowerCase();
const API_KEY = process.env.MCP_API_KEY || '';

// CORS configuration
// Comma-separated list of allowed origins (e.g., "http://localhost:8080,http://127.0.0.1:5678")
// If unset or empty, CORS is DISABLED (most secure)
const CORS_ORIGINS = process.env.MCP_CORS_ORIGINS || '';

// Dangerous tool controls
// exec tool is DISABLED by default and requires explicit enablement + whitelist
const ENABLE_EXEC = (process.env.MCP_ENABLE_EXEC || 'false').toLowerCase() === 'true';
const EXEC_WHITELIST = (process.env.MCP_EXEC_WHITELIST || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

// Optional downstream MCP child process (advanced use case)
// Set MCP_CMD to a real command to spawn a child MCP server
// Leave empty or set to 'false'/'true'/'/bin/true' to disable
const MCP_CWD = process.env.MCP_CWD || process.cwd();
const MCP_CMD = process.env.MCP_CMD || '';
const MCP_ARGS = process.env.MCP_ARGS ? process.env.MCP_ARGS.split(' ') : ['dist/index.js'];

// Container execution prefix (for running commands in external containers)
// Example: "docker exec -i container-name bash -lc"
const EXEC_PREFIX = process.env.EXEC_PREFIX || '';

// Tool binary paths (can be customized for container environments)
const NMAP_BIN = process.env.NMAP_BIN || 'nmap';

// ─────────────────────────────────────────────────────────────────────────────
// STARTUP VALIDATION & SECURITY CHECKS
// ─────────────────────────────────────────────────────────────────────────────

console.log('═══════════════════════════════════════════════════════════════');
console.log('MCP HTTP Bridge - Production Mode');
console.log('═══════════════════════════════════════════════════════════════');
console.log(`Bind Address:     ${HOST}:${PORT}`);
console.log(`Auth Mode:        ${AUTH_MODE}`);
console.log(`CORS Origins:     ${CORS_ORIGINS || '(disabled)'}`);
console.log(`Exec Tool:        ${ENABLE_EXEC ? 'ENABLED' : 'DISABLED'}`);
console.log(`Container Mode:   ${EXEC_PREFIX ? 'ON' : 'OFF'}`);
console.log(`Child MCP:        ${MCP_CMD ? 'ENABLED' : 'DISABLED'}`);
console.log('═══════════════════════════════════════════════════════════════');

// CRITICAL SECURITY CHECK: Refuse to start if auth is required but no key provided
if (AUTH_MODE === 'required' && !API_KEY) {
  console.error('');
  console.error('❌ FATAL: MCP_AUTH_MODE=required but MCP_API_KEY is not set');
  console.error('');
  console.error('Security policy requires authentication for this server.');
  console.error('Set MCP_API_KEY to a strong random value (32+ characters recommended).');
  console.error('');
  console.error('Example:');
  console.error('  export MCP_API_KEY="$(openssl rand -base64 32)"');
  console.error('');
  console.error('Or, to disable auth (UNSAFE):');
  console.error('  export MCP_AUTH_MODE=off');
  console.error('');
  process.exit(1);
}

// Warn about dangerous configurations
if (HOST !== '127.0.0.1' && HOST !== 'localhost') {
  console.warn('');
  console.warn('⚠️  WARNING: Server is bound to a non-localhost address');
  console.warn(`    Listening on: ${HOST}`);
  console.warn('    Ensure this is behind a firewall or reverse proxy!');
  console.warn('');
}

if (AUTH_MODE === 'off') {
  console.warn('');
  console.warn('⚠️  WARNING: Authentication is DISABLED');
  console.warn('    Anyone with network access can use all tools');
  console.warn('    This should only be used in isolated environments');
  console.warn('');
}

if (ENABLE_EXEC && EXEC_WHITELIST.length === 0) {
  console.error('');
  console.error('❌ FATAL: MCP_ENABLE_EXEC=true but MCP_EXEC_WHITELIST is empty');
  console.error('');
  console.error('The exec tool requires a non-empty whitelist for security.');
  console.error('Set MCP_EXEC_WHITELIST to comma-separated allowed commands.');
  console.error('');
  console.error('Example:');
  console.error('  export MCP_EXEC_WHITELIST="ping,dig,host,nslookup,curl"');
  console.error('');
  process.exit(1);
}

if (ENABLE_EXEC && AUTH_MODE === 'off') {
  console.error('');
  console.error('❌ FATAL: exec tool cannot be enabled with authentication disabled');
  console.error('');
  console.error('For security, exec requires API authentication.');
  console.error('Set MCP_AUTH_MODE to "required" or "optional" before enabling exec.');
  console.error('');
  process.exit(1);
}

if (ENABLE_EXEC) {
  console.log('');
  console.log('🔓 exec tool is ENABLED');
  console.log(`   Whitelist: ${EXEC_WHITELIST.join(', ')}`);
  console.log('   This allows arbitrary command execution within whitelist');
  console.log('');
}

// ─────────────────────────────────────────────────────────────────────────────
// UTILITY FUNCTIONS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Find executable in PATH
 * @param {string} bin - Binary name or absolute path
 * @returns {string|null} Full path to binary or null if not found
 */
function whichSync(bin) {
  try {
    if (!bin) return null;
    if (bin.startsWith('/')) return fs.existsSync(bin) ? bin : null;
    const PATHS = (process.env.PATH || '').split(':');
    for (const p of PATHS) {
      const full = path.join(p, bin);
      try {
        fs.accessSync(full, fs.constants.X_OK);
        return full;
      } catch {}
    }
  } catch {}
  return null;
}

/**
 * Wrap command with container exec prefix if configured
 * @param {string} cmd - Command to execute
 * @returns {string} Potentially wrapped command
 */
function withPrefix(cmd) {
  // When EXEC_PREFIX is provided, we let the container shell interpret the command
  // JSON.stringify ensures safe quoting of the entire command
  return EXEC_PREFIX ? `${EXEC_PREFIX} ${JSON.stringify(cmd)}` : cmd;
}

/**
 * Sanitize sensitive data from logs
 * @param {object} obj - Object potentially containing secrets
 * @returns {object} Sanitized copy
 */
function sanitizeForLog(obj) {
  const sanitized = { ...obj };
  const sensitiveKeys = ['api_key', 'apiKey', 'password', 'secret', 'token', 'authorization'];
  for (const key of Object.keys(sanitized)) {
    if (sensitiveKeys.some(s => key.toLowerCase().includes(s))) {
      sanitized[key] = '***REDACTED***';
    }
  }
  return sanitized;
}

/**
 * Structured logger
 */
const logger = {
  info: (msg, meta = {}) => {
    console.log(JSON.stringify({
      level: 'info',
      timestamp: new Date().toISOString(),
      message: msg,
      ...sanitizeForLog(meta),
    }));
  },
  warn: (msg, meta = {}) => {
    console.warn(JSON.stringify({
      level: 'warn',
      timestamp: new Date().toISOString(),
      message: msg,
      ...sanitizeForLog(meta),
    }));
  },
  error: (msg, meta = {}) => {
    console.error(JSON.stringify({
      level: 'error',
      timestamp: new Date().toISOString(),
      message: msg,
      ...sanitizeForLog(meta),
    }));
  },
  security: (msg, meta = {}) => {
    console.error(JSON.stringify({
      level: 'security',
      timestamp: new Date().toISOString(),
      message: msg,
      ...sanitizeForLog(meta),
    }));
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// EXPRESS APPLICATION SETUP
// ─────────────────────────────────────────────────────────────────────────────

const app = express();
app.set('trust proxy', false); // We run localhost-first, no proxy by default

// Security headers
app.use(helmet({ 
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: false, // Allow SSE and JSON-RPC patterns
}));

// CORS configuration
if (CORS_ORIGINS) {
  const allowedOrigins = CORS_ORIGINS.split(',').map(o => o.trim()).filter(Boolean);
  logger.info('CORS enabled', { allowedOrigins });
  
  app.use(cors({
    origin: function (origin, callback) {
      // Allow requests with no origin (like curl, Postman, or same-origin)
      if (!origin) return callback(null, true);
      
      if (allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        logger.security('CORS origin rejected', { origin });
        callback(new Error('Not allowed by CORS'));
      }
    },
    credentials: true,
  }));
} else {
  logger.info('CORS disabled (no origins configured)');
  // No CORS middleware = CORS disabled
}

// Compression and parsing
app.use(compression());
app.use(bodyParser.json({ limit: '1mb' }));
app.use(morgan('combined')); // HTTP request logging

// Rate limiting (protect against DoS)
app.use(
  rateLimit({
    windowMs: 30 * 1000, // 30 seconds
    max: 120, // 120 requests per window
    message: 'Too many requests, please slow down',
  })
);

// ─────────────────────────────────────────────────────────────────────────────
// AUTHENTICATION MIDDLEWARE
// ─────────────────────────────────────────────────────────────────────────────

/**
 * API Key authentication middleware
 * Supports both X-API-Key header and Authorization: Bearer token
 */
function requireApiKey(req, res, next) {
  // Skip auth if disabled
  if (AUTH_MODE === 'off') {
    return next();
  }

  // If no API key is configured (auth_mode=optional), skip check
  if (!API_KEY) {
    return next();
  }

  // Extract key from headers
  const rawAuth = req.get('authorization') || '';
  const bearer = rawAuth.startsWith('Bearer ')
    ? rawAuth.slice('Bearer '.length).trim()
    : '';
  const headerKey = req.get('x-api-key') || bearer;

  // Validate key
  if (headerKey && headerKey === API_KEY) {
    return next();
  }

  // Authentication failed
  logger.security('Authentication failed', {
    path: req.path,
    ip: req.ip,
    hasAuth: !!headerKey,
  });

  return res.status(401).json({ 
    error: 'Unauthorized',
    message: 'Valid API key required (X-API-Key or Authorization: Bearer)',
  });
}

// Apply authentication globally
app.use(requireApiKey);

// ─────────────────────────────────────────────────────────────────────────────
// SERVER-SENT EVENTS (SSE) FOR REAL-TIME LOGS
// ─────────────────────────────────────────────────────────────────────────────

const sseClients = new Set();

/**
 * Setup SSE connection for real-time event streaming
 * Used for child process logs and tool execution events
 */
function setupSSE(req, res) {
  const headers = {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  };

  // Apply CORS to SSE if configured
  if (CORS_ORIGINS) {
    const origin = req.get('origin');
    const allowedOrigins = CORS_ORIGINS.split(',').map(o => o.trim());
    if (origin && allowedOrigins.includes(origin)) {
      headers['Access-Control-Allow-Origin'] = origin;
      headers['Access-Control-Allow-Credentials'] = 'true';
    }
  }

  res.writeHead(200, headers);
  sseClients.add(res);

  // Keepalive heartbeat
  const iv = setInterval(() => {
    try {
      res.write(': keepalive\n\n');
    } catch {}
  }, 15000);

  req.on('close', () => {
    clearInterval(iv);
    sseClients.delete(res);
  });
}

/**
 * Broadcast event to all connected SSE clients
 */
function broadcastSSE(payload) {
  const msg = typeof payload === 'string' ? payload : JSON.stringify(payload);
  for (const c of sseClients) {
    try {
      c.write(`data: ${msg}\n\n`);
    } catch {}
  }
}

app.get('/sse', setupSSE);
app.get('/mcp/sse', setupSSE);

// ─────────────────────────────────────────────────────────────────────────────
// OPTIONAL CHILD MCP PROCESS MANAGEMENT
// ─────────────────────────────────────────────────────────────────────────────

let mcpChild = null;
let backoffMs = 1000;

/**
 * Check if child MCP process should be spawned
 */
function childEnabled() {
  const disabled =
    !MCP_CMD ||
    MCP_CMD === '/bin/true' ||
    MCP_CMD === 'true' ||
    MCP_CMD === 'false';
  return !disabled;
}

/**
 * Spawn and manage optional child MCP server
 * This is for advanced users who want to proxy to another MCP implementation
 */
function startMcpChild() {
  if (!childEnabled()) {
    logger.info('Child MCP process disabled');
    return;
  }

  logger.info('Spawning child MCP process', {
    command: MCP_CMD,
    args: MCP_ARGS.join(' '),
    cwd: MCP_CWD,
  });

  mcpChild = spawn(MCP_CMD, MCP_ARGS, {
    cwd: MCP_CWD,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  mcpChild.stdout.on('data', (b) => {
    const s = b.toString();
    s.split('\n')
      .filter(Boolean)
      .forEach((line) => {
        console.log('[MCP stdout]', line);
        broadcastSSE({ stream: 'stdout', line });
      });
  });

  mcpChild.stderr.on('data', (b) => {
    const s = b.toString();
    s.split('\n')
      .filter(Boolean)
      .forEach((line) => {
        console.error('[MCP stderr]', line);
        broadcastSSE({ stream: 'stderr', line });
      });
  });

  mcpChild.on('close', (code) => {
    logger.warn('Child MCP process exited', { exitCode: code });
    mcpChild = null;
    
    // Exponential backoff restart
    if (childEnabled()) {
      setTimeout(startMcpChild, backoffMs);
      backoffMs = Math.min(backoffMs * 2, 30000);
    }
  });

  mcpChild.on('error', (err) => {
    logger.error('Child MCP process error', { error: err.message });
  });

  backoffMs = 1000; // Reset backoff on successful start
}

// Start child if configured
startMcpChild();

// ─────────────────────────────────────────────────────────────────────────────
// SHELL EXECUTION HELPERS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Execute shell command with timeout and output capture
 * Container-aware: uses EXEC_PREFIX if configured
 * 
 * @param {string} cmd - Command to execute
 * @param {object} opts - Options (cwd, timeoutMs, maxBuffer)
 * @returns {Promise<{exitCode, stdout, stderr, error}>}
 */
function runShell(cmd, opts = {}) {
  const finalCmd = EXEC_PREFIX 
    ? withPrefix(cmd) 
    : `bash -lc ${JSON.stringify(cmd)}`;
  
  const options = {
    cwd: opts.cwd || process.cwd(),
    timeout: opts.timeoutMs ?? 300000, // 5 minutes default
    maxBuffer: opts.maxBuffer ?? 10 * 1024 * 1024, // 10MB
    env: process.env,
  };

  return new Promise((resolve) => {
    exec(finalCmd, options, (error, stdout, stderr) => {
      const exitCode = typeof error?.code === 'number' ? error.code : 0;
      resolve({
        exitCode,
        stdout: (stdout || '').trimEnd(),
        stderr: (stderr || '').trimEnd(),
        error: error ? String(error.message) : null,
      });
    });
  });
}

/**
 * Verify command is whitelisted (for exec tool)
 * Matches first word of command against whitelist
 * 
 * @param {string} command - Command string to validate
 * @returns {{ok: boolean, reason?: string}}
 */
function ensureWhitelisted(command) {
  if (EXEC_WHITELIST.length === 0) {
    return { ok: false, reason: 'Whitelist is empty' };
  }
  
  const first = String(command || '')
    .trim()
    .split(/\s+/)[0];
  
  return EXEC_WHITELIST.includes(first)
    ? { ok: true }
    : { ok: false, reason: `Command '${first}' not whitelisted` };
}

// ─────────────────────────────────────────────────────────────────────────────
// TOOL IMPLEMENTATIONS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * TOOL: exec
 * Execute arbitrary shell commands (whitelisted only)
 * 
 * SECURITY: This is the most dangerous tool
 * - Only registered if MCP_ENABLE_EXEC=true
 * - Requires non-empty whitelist
 * - Requires authentication enabled
 */
async function tool_exec(query = {}) {
  const command = String(query.command || '').trim();
  
  if (!command) {
    return {
      exitCode: 127,
      stdout: '',
      stderr: 'No command provided',
    };
  }

  // Enforce whitelist
  const check = ensureWhitelisted(command);
  if (!check.ok) {
    logger.security('Exec command blocked by whitelist', { 
      command: command.split(/\s+/)[0],
      reason: check.reason,
    });
    return { 
      exitCode: 126, 
      stdout: '', 
      stderr: check.reason,
    };
  }

  logger.info('Executing command', { 
    command: command.split(/\s+/)[0],
    cwd: query.cwd || process.cwd(),
  });

  return await runShell(command, { cwd: query.cwd || process.cwd() });
}

/**
 * TOOL: nmap_scan
 * Run network port scans using nmap
 */
function buildNmapCmd({ target, ports = '22,80,443,8080', scan_type = 'quick' }) {
  if (!target || typeof target !== 'string') {
    throw new Error('nmap_scan: target is required');
  }
  const base = ['-Pn']; // Skip ping
  if (scan_type === 'service') base.push('-sV');
  else if (scan_type === 'os') base.push('-O');
  return [NMAP_BIN, ...base, '-p', ports, target].join(' ');
}

async function tool_nmap_scan(query = {}) {
  const cmd = buildNmapCmd(query);
  logger.info('Running nmap scan', { target: query.target, scan_type: query.scan_type });
  return await runShell(cmd, {
    timeoutMs: 300000,
    maxBuffer: 20 * 1024 * 1024,
  });
}

/**
 * TOOL: whoami
 * Return current user and working directory
 */
async function tool_whoami() {
  const cmd = EXEC_PREFIX
    ? withPrefix('whoami && pwd')
    : 'whoami && pwd';
  return await runShell(cmd);
}

/**
 * TOOL: ping_host
 * ICMP ping test with packet count limit
 */
async function tool_ping_host(query = {}) {
  const target = String(query.target || '').trim();
  if (!target) {
    return { exitCode: 2, stdout: '', stderr: 'No target provided' };
  }
  const count = Math.max(1, Math.min(parseInt(query.count || 4, 10), 20));
  const cmd = `ping -c ${count} ${JSON.stringify(target)}`;
  return await runShell(cmd, { timeoutMs: 60000 });
}

/**
 * TOOL: dns_lookup
 * Resolve hostname to IP addresses
 */
async function tool_dns_lookup(query = {}) {
  const hostname = String(query.hostname || '').trim();
  if (!hostname) {
    return { exitCode: 2, stdout: '', stderr: 'No hostname provided' };
  }
  const cmd = `host ${JSON.stringify(hostname)}`;
  return await runShell(cmd, { timeoutMs: 30000 });
}

/**
 * TOOL: http_get
 * Fetch HTTP(S) URL body using curl
 */
async function tool_http_get(query = {}) {
  const url = String(query.url || '').trim();
  if (!url) {
    return { exitCode: 2, stdout: '', stderr: 'No URL provided' };
  }
  const maxBytes = Math.min(parseInt(query.maxBytes || 100000, 10), 1000000);
  const cmd = `curl -sS -L --max-filesize ${maxBytes} ${JSON.stringify(url)}`;
  return await runShell(cmd, { timeoutMs: 60000 });
}

/**
 * TOOL: http_headers
 * Fetch HTTP(S) response headers only
 */
async function tool_http_headers(query = {}) {
  const url = String(query.url || '').trim();
  if (!url) {
    return { exitCode: 2, stdout: '', stderr: 'No URL provided' };
  }
  const cmd = `curl -sS -I ${JSON.stringify(url)}`;
  return await runShell(cmd, { timeoutMs: 30000 });
}

/**
 * TOOL: tcp_connect
 * Test TCP port connectivity using bash /dev/tcp
 */
async function tool_tcp_connect(query = {}) {
  const host = String(query.host || '').trim();
  const port = parseInt(query.port || 0, 10);
  if (!host || port < 1 || port > 65535) {
    return { exitCode: 2, stdout: '', stderr: 'Invalid host or port' };
  }
  const timeout = Math.max(1, Math.min(parseInt(query.timeout || 5, 10), 30));
  const cmd = `timeout ${timeout} bash -c 'cat < /dev/tcp/${host}/${port}' && echo OPEN || echo CLOSED_OR_FILTERED`;
  return await runShell(cmd, { timeoutMs: (timeout + 5) * 1000 });
}

/**
 * TOOL: traceroute_host
 * Trace network path to host
 */
async function tool_traceroute_host(query = {}) {
  const target = String(query.target || '').trim();
  if (!target) {
    return { exitCode: 2, stdout: '', stderr: 'No target provided' };
  }
  // Try traceroute first, fall back to tracepath
  const cmd = `command -v traceroute >/dev/null && traceroute -m 30 ${JSON.stringify(target)} || tracepath ${JSON.stringify(target)}`;
  return await runShell(cmd, { timeoutMs: 120000 });
}

/**
 * TOOL: ssl_cert_info
 * Extract SSL/TLS certificate information
 */
async function tool_ssl_cert_info(query = {}) {
  const host = String(query.host || '').trim();
  const port = parseInt(query.port || 443, 10);
  if (!host) {
    return { exitCode: 2, stdout: '', stderr: 'No host provided' };
  }
  const cmd = `echo | openssl s_client -connect ${host}:${port} -servername ${host} 2>/dev/null | openssl x509 -noout -subject -issuer -dates 2>/dev/null`;
  return await runShell(cmd, { timeoutMs: 30000 });
}

/**
 * TOOL: whois_lookup
 * Query WHOIS information for domain or IP
 */
async function tool_whois_lookup(query = {}) {
  const target = String(query.target || '').trim();
  if (!target) {
    return { exitCode: 2, stdout: '', stderr: 'No target provided' };
  }
  const cmd = `whois ${JSON.stringify(target)}`;
  return await runShell(cmd, { timeoutMs: 30000 });
}

/**
 * TOOL: tcp_banner
 * Grab service banner from TCP port
 */
async function tool_tcp_banner(query = {}) {
  const host = String(query.host || '').trim();
  const port = parseInt(query.port || 0, 10);
  if (!host || port < 1 || port > 65535) {
    return { exitCode: 2, stdout: '', stderr: 'Invalid host or port' };
  }
  const timeout = Math.max(1, Math.min(parseInt(query.timeout || 5, 10), 30));
  const maxBytes = Math.max(256, Math.min(parseInt(query.maxBytes || 4096, 10), 65536));
  const probe = query.probe || 'HEAD / HTTP/1.0\\r\\n\\r\\n';
  
  // Use bash to connect and grab banner
  const cmd = `timeout ${timeout} bash -c 'exec 3<>/dev/tcp/${host}/${port} && printf "${probe}" >&3 && head -c ${maxBytes} <&3'`;
  return await runShell(cmd, { timeoutMs: (timeout + 5) * 1000 });
}

// ─────────────────────────────────────────────────────────────────────────────
// TOOL REGISTRY
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Available tools mapped to their implementations
 * Note: exec tool is conditionally registered based on MCP_ENABLE_EXEC
 */
const tools = {
  whoami: tool_whoami,
  ping_host: tool_ping_host,
  dns_lookup: tool_dns_lookup,
  http_get: tool_http_get,
  http_headers: tool_http_headers,
  tcp_connect: tool_tcp_connect,
  traceroute_host: tool_traceroute_host,
  ssl_cert_info: tool_ssl_cert_info,
  whois_lookup: tool_whois_lookup,
  tcp_banner: tool_tcp_banner,
  nmap_scan: tool_nmap_scan,
};

// Conditionally register exec tool
if (ENABLE_EXEC) {
  tools.exec = tool_exec;
  logger.info('Registered exec tool', { whitelist: EXEC_WHITELIST });
} else {
  logger.info('Exec tool disabled (not registered)');
}

// ─────────────────────────────────────────────────────────────────────────────
// TOOL METADATA & CAPABILITY TIERS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Tool capability tiers (for documentation and governance)
 * 
 * SAFE MODE (default):
 * - Read-only network tools (ping, dns, http_get, tcp_connect)
 * - Information gathering (whoami, ssl_cert_info, whois_lookup)
 * - No persistent changes to system
 * 
 * OPS MODE (requires nmap):
 * - Network scanning (nmap_scan)
 * - Service fingerprinting
 * - Still read-only, but more intrusive
 * 
 * AGENT MODE (requires MCP_ENABLE_EXEC=true):
 * - Arbitrary command execution (exec)
 * - System modifications possible
 * - For automation platforms (n8n, Make, Zapier)
 * - REQUIRES: Authentication + Whitelist
 */

const TOOL_METADATA = {
  whoami: {
    tier: 'SAFE',
    description: 'Return current user and working directory',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  ping_host: {
    tier: 'SAFE',
    description: 'ICMP ping test (default 4 packets, max 20)',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'Hostname or IP to ping' },
        count: { type: 'integer', description: 'Packet count (1-20, default 4)' },
      },
      required: ['target'],
    },
  },
  dns_lookup: {
    tier: 'SAFE',
    description: 'Resolve hostname to IP addresses using host command',
    inputSchema: {
      type: 'object',
      properties: {
        hostname: { type: 'string', description: 'Hostname to resolve' },
      },
      required: ['hostname'],
    },
  },
  http_get: {
    tier: 'SAFE',
    description: 'Fetch HTTP(S) URL body via curl (default 100k, max 1M)',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'URL to fetch' },
        maxBytes: { type: 'integer', description: 'Max bytes of body (default 100k, max 1M)' },
      },
      required: ['url'],
    },
  },
  http_headers: {
    tier: 'SAFE',
    description: 'Fetch only HTTP(S) response headers (curl -I)',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'URL to probe' },
      },
      required: ['url'],
    },
  },
  tcp_connect: {
    tier: 'SAFE',
    description: 'Test TCP port connectivity using bash /dev/tcp',
    inputSchema: {
      type: 'object',
      properties: {
        host: { type: 'string', description: 'Hostname or IP' },
        port: { type: 'integer', description: 'Port number' },
        timeout: { type: 'integer', description: 'Timeout seconds (1–30, default 5)' },
      },
      required: ['host', 'port'],
    },
  },
  traceroute_host: {
    tier: 'SAFE',
    description: 'Trace network path to host using traceroute/tracepath',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'Hostname or IP' },
      },
      required: ['target'],
    },
  },
  ssl_cert_info: {
    tier: 'SAFE',
    description: 'Extract SSL/TLS certificate subject/issuer/dates via openssl',
    inputSchema: {
      type: 'object',
      properties: {
        host: { type: 'string', description: 'Hostname' },
        port: { type: 'integer', description: 'Port (default 443)' },
      },
      required: ['host'],
    },
  },
  whois_lookup: {
    tier: 'SAFE',
    description: 'Query WHOIS information for domain or IP',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'Domain or IP to query' },
      },
      required: ['target'],
    },
  },
  tcp_banner: {
    tier: 'SAFE',
    description: 'Grab service banner from TCP port',
    inputSchema: {
      type: 'object',
      properties: {
        host: { type: 'string', description: 'Hostname or IP' },
        port: { type: 'integer', description: 'Port number' },
        probe: { type: 'string', description: 'Probe string to send (default HTTP HEAD)' },
        timeout: { type: 'integer', description: 'Timeout seconds (1–30, default 5)' },
        maxBytes: { type: 'integer', description: 'Max bytes to read (default 4096)' },
      },
      required: ['host', 'port'],
    },
  },
  nmap_scan: {
    tier: 'OPS',
    description: 'Network port scanning using nmap (requires nmap binary)',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'Hostname or IP to scan' },
        ports: { type: 'string', description: 'Port list (default: 22,80,443,8080)' },
        scan_type: { 
          type: 'string', 
          enum: ['quick', 'service', 'os'],
          description: 'Scan type: quick, service (-sV), os (-O)',
        },
      },
      required: ['target'],
    },
  },
  exec: {
    tier: 'AGENT',
    description: 'Execute arbitrary shell commands (whitelist enforced, auth required)',
    inputSchema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Shell command to execute (first word must be whitelisted)' },
        cwd: { type: 'string', description: 'Working directory (optional)' },
      },
      required: ['command'],
    },
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// MCP JSON-RPC HANDLERS
// ─────────────────────────────────────────────────────────────────────────────

const mcpHandlers = {
  /**
   * Initialize MCP session
   */
  initialize: async (params, id) => ({
    jsonrpc: '2.0',
    id,
    result: {
      protocolVersion: '0.1.0',
      serverInfo: {
        name: 'mcp-http-bridge',
        version: '1.0.0',
      },
      capabilities: {
        tools: {},
      },
    },
  }),

  /**
   * List available tools
   */
  'tools/list': async (params, id) => ({
    jsonrpc: '2.0',
    id,
    result: {
      tools: Object.keys(tools).map(name => ({
        name,
        description: TOOL_METADATA[name]?.description || 'No description available',
        inputSchema: TOOL_METADATA[name]?.inputSchema || { type: 'object', properties: {} },
      })),
    },
  }),

  /**
   * Call a tool
   */
  'tools/call': async (params, id) => {
    const name = params?.name;
    const args = params?.arguments || {};
    const impl = tools[name];

    if (!impl) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Tool not found: ${name}` },
      };
    }

    logger.info('Tool invoked', { tool: name, args: sanitizeForLog(args) });
    const t0 = Date.now();
    
    let result;
    try {
      result = await impl(args);
    } catch (error) {
      logger.error('Tool execution failed', { 
        tool: name, 
        error: error.message,
      });
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32603, message: `Tool execution failed: ${error.message}` },
      };
    }

    const duration = ((Date.now() - t0) / 1000).toFixed(2);

    const textReport = [
      `[${name}] exit=${result.exitCode} duration=${duration}s`,
      result.stdout ? `\n${result.stdout}` : '',
      result.stderr ? `\n\nstderr:\n${result.stderr}` : '',
    ].join('');

    logger.info('Tool completed', { 
      tool: name, 
      exitCode: result.exitCode, 
      duration: `${duration}s`,
    });

    return {
      jsonrpc: '2.0',
      id,
      result: {
        content: [{ type: 'text', text: textReport }],
        raw: result,
      },
    };
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// HTTP ROUTES
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Health check endpoint
 * Returns server status and configuration summary
 */
app.get('/health', (req, res) => {
  const nmapAvailable = whichSync(NMAP_BIN) !== null;
  res.json({
    ok: true,
    server: 'mcp-http-bridge',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    config: {
      host: HOST,
      port: PORT,
      authMode: AUTH_MODE,
      corsEnabled: !!CORS_ORIGINS,
      containerMode: !!EXEC_PREFIX,
      childMcpEnabled: childEnabled(),
    },
    capabilities: {
      nmapAvailable,
      execEnabled: ENABLE_EXEC,
      toolCount: Object.keys(tools).length,
    },
  });
});

/**
 * Tool introspection endpoint
 * Returns detailed information about all registered tools
 */
app.get('/tools', (req, res) => {
  const toolList = Object.keys(tools).map(name => {
    const meta = TOOL_METADATA[name] || {};
    return {
      name,
      enabled: true,
      tier: meta.tier || 'UNKNOWN',
      description: meta.description || 'No description available',
      inputSchema: meta.inputSchema || { type: 'object', properties: {} },
    };
  });

  res.json({
    tools: toolList,
    tiers: {
      SAFE: 'Read-only network and system information tools',
      OPS: 'Network scanning and service fingerprinting',
      AGENT: 'Arbitrary command execution (requires auth + whitelist)',
    },
    totalCount: toolList.length,
  });
});

/**
 * Legacy MCP health endpoint
 */
app.get('/mcp/health', (req, res) => res.json({ ok: true }));

/**
 * Simple GET endpoints for MCP clients
 */
app.get(['/', '/rpc', '/mcp'], (req, res) => {
  res.json({
    ok: true,
    server: 'mcp-http-bridge',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    tools: Object.keys(tools),
    endpoints: {
      health: 'GET /health',
      tools: 'GET /tools',
      sse: 'GET /sse',
      rpc: 'POST /rpc',
    },
  });
});

/**
 * Main JSON-RPC and tool execution endpoint
 * Supports both JSON-RPC 2.0 and simplified tool invocation
 */
app.post(['/', '/rpc', '/rpc/', '/mcp', '/mcp/'], async (req, res) => {
  const body = req.body || {};

  // Simple tool form: { tool: "exec", query: {...} }
  if (body.tool && typeof body.tool === 'string') {
    const impl = tools[body.tool];
    if (!impl) {
      return res.status(400).json({ 
        error: `Unknown tool: ${body.tool}`,
        availableTools: Object.keys(tools),
      });
    }

    try {
      logger.info('Simple tool invocation', { tool: body.tool });
      const result = await impl(body.query || {});
      return res.json({ success: true, tool: body.tool, result });
    } catch (e) {
      logger.error('Simple tool invocation failed', { 
        tool: body.tool, 
        error: e.message,
      });
      return res.status(500).json({ 
        success: false, 
        error: String(e.message),
      });
    }
  }

  // JSON-RPC 2.0 form
  const { method, params, id } = body;
  if (!method) {
    return res.status(400).json({ 
      error: 'Missing method or tool',
      hint: 'Use JSON-RPC 2.0 format or simple tool form',
    });
  }

  // Handle MCP protocol methods
  if (mcpHandlers[method]) {
    try {
      const reply = await mcpHandlers[method](params, id);
      broadcastSSE(reply); // Broadcast to SSE clients
      return res.json(reply);
    } catch (err) {
      logger.error('MCP handler error', { 
        method, 
        error: err.message,
      });
      return res.status(500).json({
        jsonrpc: '2.0',
        id,
        error: {
          code: -32603,
          message: String(err?.message || err),
        },
      });
    }
  }

  // Forward to child MCP if enabled
  if (childEnabled() && mcpChild?.stdin?.writable) {
    try {
      logger.info('Forwarding to child MCP', { method });
      mcpChild.stdin.write(JSON.stringify(body) + '\n');
      return res.status(202).json({ forwarded: true, method });
    } catch (e) {
      logger.error('Failed to forward to child MCP', { 
        method, 
        error: e.message,
      });
      return res.status(500).json({ 
        error: `Failed forwarding to child: ${String(e)}`,
      });
    }
  }

  // Unknown method
  return res.json({
    jsonrpc: '2.0',
    id: id ?? null,
    error: {
      code: -32601,
      message: `Method not implemented: ${method}`,
    },
  });
});

/**
 * Global error handler
 */
app.use((err, req, res, _next) => {
  logger.error('Unhandled error', { 
    error: err.message,
    path: req.path,
  });
  res.status(500).json({ error: 'Internal server error' });
});

// ─────────────────────────────────────────────────────────────────────────────
// SERVER STARTUP
// ─────────────────────────────────────────────────────────────────────────────

app.listen(PORT, HOST, () => {
  console.log('');
  console.log('═══════════════════════════════════════════════════════════════');
  console.log(`✅ MCP HTTP Bridge running on http://${HOST}:${PORT}`);
  console.log('═══════════════════════════════════════════════════════════════');
  console.log('');
  console.log('Endpoints:');
  console.log(`  GET  /health       - Server health and configuration`);
  console.log(`  GET  /tools        - Tool introspection and metadata`);
  console.log(`  GET  /sse          - Server-sent events stream`);
  console.log(`  POST /rpc          - JSON-RPC 2.0 tool execution`);
  console.log('');
  console.log('Registered tools:');
  Object.keys(tools).forEach(name => {
    const tier = TOOL_METADATA[name]?.tier || '?';
    console.log(`  - ${name.padEnd(20)} [${tier}]`);
  });
  console.log('');
  console.log('Security:');
  console.log(`  Auth Mode:     ${AUTH_MODE.toUpperCase()}`);
  console.log(`  CORS:          ${CORS_ORIGINS ? 'ENABLED' : 'DISABLED'}`);
  console.log(`  Exec Tool:     ${ENABLE_EXEC ? 'ENABLED' : 'DISABLED'}`);
  console.log('');
  console.log('═══════════════════════════════════════════════════════════════');
  console.log('');
});

// ─────────────────────────────────────────────────────────────────────────────
// GRACEFUL SHUTDOWN
// ─────────────────────────────────────────────────────────────────────────────

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

function shutdown(sig) {
  logger.info('Shutdown initiated', { signal: sig });

  // Close SSE connections
  for (const c of sseClients) {
    try {
      c.end();
    } catch {}
  }

  // Kill child process
  try {
    mcpChild?.kill();
  } catch {}

  console.log('');
  console.log('Shutdown complete.');
  process.exit(0);
}
