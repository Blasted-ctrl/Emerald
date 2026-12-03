// Shared helpers for the tests: a fake OpenAI Responses API and an app server.

import http from 'node:http';
import { once } from 'node:events';
import { createApp } from '../src/app.js';

export const TOKEN = 'test-token-0123456789abcdefghijklmnop';
export const MODELS = { standard: 'model-standard', fast: 'model-fast', best: 'model-best' };

/**
 * @typedef {{ method: string, path: string, headers: http.IncomingHttpHeaders, body: any }} RecordedRequest
 * @typedef {(req: http.IncomingMessage, res: http.ServerResponse, body: any) => void | Promise<void>} UpstreamHandler
 */

/**
 * Starts a fake upstream that records requests and delegates to `handler`.
 * @param {UpstreamHandler} [handler]
 */
export async function startFakeUpstream(handler = () => {}) {
  /** @type {RecordedRequest[]} */
  const requests = [];
  let current = handler;
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const text = Buffer.concat(chunks).toString('utf8');
    let body = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
    requests.push({ method: req.method ?? '', path: req.url ?? '', headers: req.headers, body });
    try {
      await current(req, res, body);
    } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    requests,
    /** @param {UpstreamHandler} next */
    setHandler(next) {
      current = next;
    },
    async close() {
      server.closeAllConnections();
      server.close();
      await once(server, 'close');
    },
  };
}

/**
 * Starts the app on a random local port.
 * @param {Partial<import('../src/app.js').AppConfig>} overrides
 */
export async function startApp(overrides = {}) {
  /** @type {string[]} */
  const logs = [];
  const app = createApp({
    openaiApiKey: 'sk-test-key',
    accessToken: TOKEN,
    models: { ...MODELS },
    openaiBaseUrl: 'http://127.0.0.1:9/v1',
    retryDelayMs: 0,
    log: (line) => logs.push(line),
    ...overrides,
  });
  const server = http.createServer(app);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  return {
    url: `http://127.0.0.1:${port}`,
    port,
    logs,
    async close() {
      app.close();
      server.closeAllConnections();
      server.close();
      await once(server, 'close');
    },
  };
}

/** Writes SSE events (objects are JSON-encoded) to a response. */
export function sse(events) {
  return events.map((e) => (typeof e === 'string' ? e : `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)).join('');
}

/** @param {http.ServerResponse} res */
export function startSse(res) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
  // Like OpenAI, send the headers right away instead of with the first event.
  res.flushHeaders();
}

/** A minimal valid chat request body. */
export function chatBody(overrides = {}) {
  return {
    model: 'standard',
    instructions: 'You are a helpful tutor.',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
    ...overrides,
  };
}

/**
 * POSTs JSON to the app.
 * @param {string} url
 * @param {unknown} body
 * @param {{ token?: string | null, signal?: AbortSignal }} [options]
 */
export function post(url, body, { token = TOKEN, signal } = {}) {
  /** @type {Record<string, string>} */
  const headers = { 'Content-Type': 'application/json' };
  if (token !== null) headers.Authorization = `Bearer ${token}`;
  return fetch(url, {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
    signal,
  });
}

/**
 * Reads an SSE response from the app into parsed `data:` events and raw
 * comments. The `start` event (provider and model, always first) is returned
 * separately so `events` holds the answer itself.
 * @param {Response} response
 */
export async function readAppSse(response) {
  const text = await response.text();
  const all = [];
  const comments = [];
  for (const block of text.split('\n\n')) {
    if (block === '') continue;
    if (block.startsWith(':')) {
      comments.push(block);
      continue;
    }
    if (block.startsWith('data: ')) all.push(JSON.parse(block.slice(6)));
  }
  const start = all[0]?.type === 'start' ? all[0] : null;
  if (all.slice(1).some((e) => e.type === 'start')) throw new Error('start event must come first and only once');
  return { text, events: start ? all.slice(1) : all, start, comments };
}

/**
 * Turns strings/byte arrays into an async iterable of Uint8Array chunks.
 * @param {(string | Uint8Array)[]} chunks
 */
export async function* chunksOf(chunks) {
  const encoder = new TextEncoder();
  for (const chunk of chunks) yield typeof chunk === 'string' ? encoder.encode(chunk) : chunk;
}
