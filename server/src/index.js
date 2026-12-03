// Entry point: reads config from the environment and starts the HTTP server.
// Start with `npm start` (loads .env if it exists).

import http from 'node:http';
import os from 'node:os';
import { createApp, loadConfig } from './app.js';

/** @param {string} message */
function fail(message) {
  console.error(`[emerald-server] ${message}`);
  process.exit(1);
}

let config;
try {
  config = loadConfig(process.env);
} catch (err) {
  fail(/** @type {Error} */ (err).message);
}

if (!config.accessToken) {
  fail(
    'EMERALD_ACCESS_TOKEN is not set. Generate one with "npm run token", put it in server/.env, and enter the same token in the app.',
  );
}
if (config.accessToken.length < 24) {
  console.warn('[emerald-server] Warning: EMERALD_ACCESS_TOKEN is short. Use "npm run token" to generate a strong one.');
}
const configuredProviders = [
  config.openaiApiKey ? 'openai' : null,
  config.providers?.anthropic?.apiKey ? 'anthropic' : null,
  config.providers?.gemini?.apiKey ? 'gemini' : null,
  config.providers?.openrouter?.apiKey ? 'openrouter' : null,
  config.providers?.ollama?.baseUrl ? 'ollama' : null,
].filter(Boolean);
if (configuredProviders.length === 0) {
  console.warn(
    '[emerald-server] Warning: no AI provider is configured (OPENAI_API_KEY, ANTHROPIC_API_KEY, GEMINI_API_KEY, OPENROUTER_API_KEY or OLLAMA_BASE_URL). AI requests will fail with 503.',
  );
}

const app = createApp(config);
const server = http.createServer(app);

// Allow slow tablet uploads of large images, but not forever.
server.requestTimeout = 5 * 60_000;
server.headersTimeout = 60_000;

server.on('error', (err) => {
  const code = /** @type {NodeJS.ErrnoException} */ (err).code;
  if (code === 'EADDRINUSE') fail(`Port ${config.port} is already in use. Set PORT in .env to use another port.`);
  if (code === 'EACCES') fail(`No permission to listen on ${config.host}:${config.port}.`);
  fail(`Server error: ${err.message}`);
});

server.listen(config.port, config.host, () => {
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : config.port;
  console.log(`[emerald-server] Listening on http://${config.host}:${port}`);

  if (config.host === '0.0.0.0' || config.host === '::') {
    const lanUrls = Object.values(os.networkInterfaces())
      .flat()
      .filter((info) => info && info.family === 'IPv4' && !info.internal)
      .map((info) => `http://${info?.address}:${port}`);
    if (lanUrls.length > 0) {
      console.log('[emerald-server] Enter one of these as the server URL in the app:');
      for (const url of lanUrls) console.log(`  ${url}`);
    }
  }

  const order = (config.providerOrder ?? []).filter((id) => configuredProviders.includes(id));
  console.log(`[emerald-server] Providers (preference order): ${order.length ? order.join(', ') : 'none'}`);
  if (config.dailyTokenBudget) {
    console.log(`[emerald-server] Daily token budget for cloud providers: ${config.dailyTokenBudget}`);
  }
});

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('[emerald-server] Shutting down...');
  app.close();
  server.close(() => process.exit(0));
  server.closeIdleConnections();
  setTimeout(() => {
    server.closeAllConnections();
    process.exit(0);
  }, 5000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
