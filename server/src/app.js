// HTTP request handler for the Emerald AI proxy. `createApp(config)` returns a
// plain `(req, res)` handler so tests can mount it on their own server.

import { createHash, timingSafeEqual } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { ValidationError, validateChatRequest, validateJsonRequest } from './validate.js';
import {
  buildResponsesBody,
  extractOutputText,
  normalizeUsage,
  parseResponsesStream,
  postResponses,
  readUpstreamError,
} from './openai.js';

/**
 * @typedef {import('node:http').IncomingMessage} IncomingMessage
 * @typedef {import('node:http').ServerResponse} ServerResponse
 * @typedef {import('./openai.js').Usage} Usage
 * @typedef {import('./validate.js').ModelKey} ModelKey
 *
 * @typedef {{
 *   openaiApiKey: string,
 *   accessToken: string,
 *   models: Record<ModelKey, string>,
 *   openaiBaseUrl: string,
 *   port?: number,
 *   host?: string,
 *   maxBodyBytes?: number,
 *   rateLimit?: { max: number, windowMs: number },
 *   upstreamTimeoutMs?: number,
 *   pingIntervalMs?: number,
 *   log?: (line: string) => void,
 *   fetch?: typeof fetch,
 * }} AppConfig
 */

export const DEFAULT_MODELS = Object.freeze({
  standard: 'gpt-6.2-sol',
  fast: 'gpt-6-luna',
  best: 'gpt-6.2-astra',
});
export const DEFAULT_PORT = 8787;
export const DEFAULT_HOST = '0.0.0.0';
export const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';
export const MAX_BODY_BYTES = 25 * 1024 * 1024;
export const UPSTREAM_TIMEOUT_MS = 120_000;
export const PING_INTERVAL_MS = 15_000;
export const RATE_LIMIT = Object.freeze({ max: 60, windowMs: 60_000 });

/**
 * Reads configuration from environment variables.
 * @param {Record<string, string | undefined>} env
 * @returns {AppConfig & { port: number, host: string }}
 */
export function loadConfig(env = process.env) {
  /** @param {string} key */
  const read = (key) => (env[key] ?? '').trim();

  const portText = read('PORT');
  const port = portText === '' ? DEFAULT_PORT : Number(portText);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT must be an integer between 0 and 65535 (got "${portText}")`);
  }

  const baseUrl = (read('OPENAI_BASE_URL') || DEFAULT_OPENAI_BASE_URL).replace(/\/+$/, '');
  try {
    new URL(baseUrl);
  } catch {
    throw new Error('OPENAI_BASE_URL must be an absolute URL, e.g. https://api.openai.com/v1');
  }

  return {
    openaiApiKey: read('OPENAI_API_KEY'),
    accessToken: read('EMERALD_ACCESS_TOKEN'),
    models: {
      standard: read('OPENAI_MODEL_STANDARD') || DEFAULT_MODELS.standard,
      fast: read('OPENAI_MODEL_FAST') || DEFAULT_MODELS.fast,
      best: read('OPENAI_MODEL_BEST') || DEFAULT_MODELS.best,
    },
    openaiBaseUrl: baseUrl,
    port,
    host: read('HOST') || DEFAULT_HOST,
  };
}

class HttpError extends Error {
  /**
   * @param {number} status
   * @param {string} message
   * @param {{ headers?: Record<string, string>, extra?: Record<string, unknown> }} [options]
   */
  constructor(status, message, options = {}) {
    super(message);
    this.status = status;
    this.headers = options.headers ?? {};
    this.extra = options.extra ?? {};
  }
}

/** Thrown when the client goes away mid-request; nothing more to send. */
class ClientGoneError extends Error {}

/**
 * Fixed-window, in-memory rate limiter keyed by client IP.
 * @param {{ max: number, windowMs: number }} options
 */
function createRateLimiter({ max, windowMs }) {
  /** @type {Map<string, { start: number, count: number }>} */
  const windows = new Map();
  const sweeper = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of windows) {
      if (now - entry.start >= windowMs) windows.delete(key);
    }
  }, Math.max(windowMs, 1000));
  sweeper.unref();

  return {
    /** @param {string} key @returns {{ allowed: true } | { allowed: false, retryAfterSec: number }} */
    hit(key) {
      const now = Date.now();
      let entry = windows.get(key);
      if (!entry || now - entry.start >= windowMs) {
        entry = { start: now, count: 0 };
        windows.set(key, entry);
      }
      entry.count += 1;
      if (entry.count > max) {
        return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.start + windowMs - now) / 1000)) };
      }
      return { allowed: true };
    },
    close() {
      clearInterval(sweeper);
      windows.clear();
    },
  };
}

/** @param {IncomingMessage} req */
function clientIp(req) {
  const address = req.socket.remoteAddress ?? 'unknown';
  return address.startsWith('::ffff:') ? address.slice(7) : address;
}

/**
 * @param {ServerResponse} res
 * @param {number} status
 * @param {unknown} payload
 * @param {Record<string, string>} [headers]
 */
function sendJson(res, status, payload, headers = {}) {
  if (res.headersSent) {
    if (!res.writableEnded) res.end();
    return;
  }
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(body);
}

/**
 * @param {ServerResponse} res
 * @param {number} status
 * @param {string} message
 * @param {{ headers?: Record<string, string>, extra?: Record<string, unknown> }} [options]
 */
function sendError(res, status, message, options = {}) {
  sendJson(res, status, { error: { message, ...options.extra } }, options.headers);
}

/**
 * Keeps reading (and discarding) the rest of a request body we refused, so the
 * client can read our response, but gives up after a few seconds.
 * @param {IncomingMessage} req
 */
function discardBody(req) {
  if (req.readableEnded || req.destroyed) return;
  const timer = setTimeout(() => req.socket.destroy(), 10_000);
  timer.unref();
  req.once('end', () => clearTimeout(timer));
  req.once('close', () => clearTimeout(timer));
  req.resume();
}

/**
 * Reads and parses a JSON request body with a size limit.
 * @param {IncomingMessage} req
 * @param {number} maxBytes
 * @returns {Promise<unknown>}
 */
function readJsonBody(req, maxBytes) {
  const tooLarge = () =>
    new HttpError(413, `Request body is too large (limit ${Math.floor(maxBytes / (1024 * 1024))} MB)`);

  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > maxBytes) {
    discardBody(req);
    return Promise.reject(tooLarge());
  }

  return new Promise((resolve, reject) => {
    /** @type {Buffer[]} */
    let chunks = [];
    let size = 0;
    let settled = false;

    /** @param {Buffer} chunk */
    const onData = (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        settled = true;
        chunks = [];
        cleanup();
        discardBody(req);
        reject(tooLarge());
        return;
      }
      chunks.push(chunk);
    };
    const onEnd = () => {
      if (settled) return;
      settled = true;
      cleanup();
      const text = Buffer.concat(chunks, size).toString('utf8');
      chunks = [];
      if (text.trim() === '') {
        reject(new HttpError(400, 'Request body must be a JSON object'));
        return;
      }
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new HttpError(400, 'Request body is not valid JSON'));
      }
    };
    const onClose = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new ClientGoneError('client disconnected while sending the body'));
    };
    /** @param {Error} err */
    const onError = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new ClientGoneError(err.message));
    };
    const cleanup = () => {
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('close', onClose);
      req.off('error', onError);
    };

    req.on('data', onData);
    req.on('end', onEnd);
    req.on('close', onClose);
    req.on('error', onError);
  });
}

/**
 * Wires up an AbortController for one upstream call: it fires when the client
 * disconnects or when the upstream timeout elapses.
 * @param {ServerResponse} res
 * @param {number} timeoutMs
 */
function createUpstreamGuard(res, timeoutMs) {
  const controller = new AbortController();
  const state = { clientGone: false, timedOut: false, finished: false };

  /** @type {NodeJS.Timeout | undefined} */
  let timer;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.timedOut = true;
      controller.abort(new Error('upstream timeout'));
    }, timeoutMs);
    timer.unref();
  };
  arm();

  const onClose = () => {
    if (!res.writableEnded && !state.finished) {
      state.clientGone = true;
      controller.abort(new Error('client disconnected'));
    }
  };
  res.on('close', onClose);

  return {
    signal: controller.signal,
    state,
    /** Restarts the timeout (used as an idle timeout while streaming). */
    touch: arm,
    /** Stops timers and aborts any upstream work that is still running. */
    finish() {
      state.finished = true;
      clearTimeout(timer);
      res.off('close', onClose);
      if (!controller.signal.aborted) controller.abort(new Error('request finished'));
    },
  };
}

/**
 * Builds the request handler.
 * @param {AppConfig} config
 */
export function createApp(config) {
  if (!config.accessToken) {
    throw new Error('EMERALD_ACCESS_TOKEN is required. Generate one with: npm run token');
  }

  const maxBodyBytes = config.maxBodyBytes ?? MAX_BODY_BYTES;
  const upstreamTimeoutMs = config.upstreamTimeoutMs ?? UPSTREAM_TIMEOUT_MS;
  const pingIntervalMs = config.pingIntervalMs ?? PING_INTERVAL_MS;
  const log = config.log ?? ((line) => console.log(line));
  const fetchImpl = config.fetch ?? globalThis.fetch;
  const baseUrl = config.openaiBaseUrl.replace(/\/+$/, '');
  const rateLimiter = createRateLimiter(config.rateLimit ?? RATE_LIMIT);
  const tokenDigest = createHash('sha256').update(config.accessToken).digest();

  /** @param {string | undefined} header */
  function checkToken(header) {
    if (typeof header !== 'string') return 'missing';
    const match = /^Bearer[ \t]+(\S+)[ \t]*$/i.exec(header);
    if (!match) return 'missing';
    // Hash both sides so timingSafeEqual always compares equal-length buffers.
    const given = createHash('sha256').update(match[1]).digest();
    return timingSafeEqual(given, tokenDigest) ? 'ok' : 'invalid';
  }

  /**
   * @param {IncomingMessage} req
   * @param {ServerResponse} res
   */
  function handleHealth(req, res) {
    /** @type {Record<string, unknown>} */
    const payload = { ok: true, configured: Boolean(config.openaiApiKey) };
    if (checkToken(req.headers.authorization) === 'ok') {
      payload.models = { ...config.models };
    }
    sendJson(res, 200, payload);
  }

  /**
   * Maps a fetch() failure to an HTTP error.
   * @param {{ clientGone: boolean, timedOut: boolean }} state
   * @param {unknown} err
   */
  function upstreamFailure(state, err) {
    if (state.clientGone) return new ClientGoneError('client disconnected');
    if (state.timedOut) {
      return new HttpError(504, `OpenAI did not respond within ${Math.round(upstreamTimeoutMs / 1000)} seconds`);
    }
    const cause = /** @type {any} */ (err)?.cause;
    const detail = cause?.code ?? cause?.message ?? /** @type {any} */ (err)?.message ?? 'unknown error';
    return new HttpError(502, `Could not reach OpenAI (${detail})`);
  }

  /**
   * @param {ServerResponse} res
   * @param {import('./validate.js').ChatRequest} input
   * @param {{ modelKey: string | null, usage: Usage | null }} ctx
   */
  async function handleChat(res, input, ctx) {
    const modelId = config.models[input.model];
    const body = buildResponsesBody({ ...input, model: modelId, stream: true });
    const guard = createUpstreamGuard(res, upstreamTimeoutMs);

    /** @type {Response} */
    let upstream;
    try {
      upstream = await postResponses({ baseUrl, apiKey: config.openaiApiKey, body, signal: guard.signal, fetchImpl });
    } catch (err) {
      const failure = upstreamFailure(guard.state, err);
      guard.finish();
      throw failure;
    }

    if (!upstream.ok || !upstream.body) {
      const message = upstream.ok ? 'OpenAI returned an empty response' : await readUpstreamError(upstream);
      guard.finish();
      if (guard.state.clientGone) throw new ClientGoneError('client disconnected');
      throw new HttpError(502, message, { extra: { upstreamStatus: upstream.status } });
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
    });
    res.flushHeaders();
    res.socket?.setNoDelay(true);

    /** @param {string} chunk */
    const write = (chunk) => {
      if (!res.writableEnded && !res.destroyed) res.write(chunk);
    };
    /** @param {unknown} event */
    const send = (event) => write(`data: ${JSON.stringify(event)}\n\n`);

    const ping = setInterval(() => write(': ping\n\n'), pingIntervalMs);
    ping.unref();

    const responseBody = /** @type {AsyncIterable<Uint8Array>} */ (/** @type {unknown} */ (upstream.body));
    async function* touched() {
      for await (const chunk of responseBody) {
        guard.touch();
        yield chunk;
      }
    }

    let terminal = false;
    try {
      for await (const event of parseResponsesStream(touched())) {
        if (event.type === 'delta') {
          send({ type: 'delta', text: event.text });
        } else if (event.type === 'completed') {
          ctx.usage = event.usage;
          send({ type: 'done', model: modelId, usage: event.usage });
          terminal = true;
          break;
        } else {
          send({ type: 'error', message: event.message });
          terminal = true;
          break;
        }
      }
      if (!terminal) {
        send({ type: 'error', message: 'The OpenAI stream ended before the response was complete.' });
      }
    } catch {
      if (!guard.state.clientGone) {
        send({
          type: 'error',
          message: guard.state.timedOut
            ? `OpenAI stopped sending data for ${Math.round(upstreamTimeoutMs / 1000)} seconds.`
            : 'The connection to OpenAI was interrupted.',
        });
      }
    } finally {
      clearInterval(ping);
      guard.finish();
      if (!res.writableEnded) res.end();
    }
  }

  /**
   * @param {ServerResponse} res
   * @param {import('./validate.js').JsonRequest} input
   * @param {{ modelKey: string | null, usage: Usage | null }} ctx
   */
  async function handleJson(res, input, ctx) {
    const modelId = config.models[input.model];
    const body = buildResponsesBody({ ...input, model: modelId, stream: false, jsonSchema: input.schema });
    const guard = createUpstreamGuard(res, upstreamTimeoutMs);

    /** @type {any} */
    let json;
    /** @type {Response} */
    let upstream;
    try {
      upstream = await postResponses({ baseUrl, apiKey: config.openaiApiKey, body, signal: guard.signal, fetchImpl });
      if (!upstream.ok) {
        const message = await readUpstreamError(upstream);
        if (guard.state.clientGone) throw new ClientGoneError('client disconnected');
        throw new HttpError(502, message, { extra: { upstreamStatus: upstream.status } });
      }
      const text = await upstream.text();
      try {
        json = JSON.parse(text);
      } catch {
        throw new HttpError(502, 'OpenAI returned a response that is not valid JSON');
      }
    } catch (err) {
      if (err instanceof HttpError || err instanceof ClientGoneError) throw err;
      throw upstreamFailure(guard.state, err);
    } finally {
      guard.finish();
    }

    ctx.usage = normalizeUsage(json?.usage);

    if (json?.status === 'failed') {
      throw new HttpError(502, json?.error?.message || 'The model response failed');
    }
    if (json?.status === 'incomplete') {
      const reason = json?.incomplete_details?.reason;
      throw new HttpError(502, reason ? `The model response is incomplete (${reason})` : 'The model response is incomplete');
    }

    const { text, refusal } = extractOutputText(json);
    if (!text && refusal) {
      throw new HttpError(502, `The model refused to answer: ${refusal}`);
    }

    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new HttpError(502, 'The model did not return valid JSON');
    }

    sendJson(res, 200, { data, model: modelId, usage: ctx.usage });
  }

  /**
   * @param {IncomingMessage} req
   * @param {ServerResponse} res
   * @param {'chat' | 'json'} kind
   * @param {{ modelKey: string | null, usage: Usage | null }} ctx
   */
  async function handleAi(req, res, kind, ctx) {
    const auth = checkToken(req.headers.authorization);
    if (auth !== 'ok') {
      discardBody(req);
      throw new HttpError(401, auth === 'missing' ? 'Missing access token' : 'Invalid access token', {
        headers: { 'WWW-Authenticate': 'Bearer' },
      });
    }
    if (!config.openaiApiKey) {
      discardBody(req);
      throw new HttpError(503, 'The server has no OPENAI_API_KEY configured');
    }

    const raw = await readJsonBody(req, maxBodyBytes);
    if (kind === 'chat') {
      const input = validateChatRequest(raw);
      ctx.modelKey = input.model;
      await handleChat(res, input, ctx);
    } else {
      const input = validateJsonRequest(raw);
      ctx.modelKey = input.model;
      await handleJson(res, input, ctx);
    }
  }

  /**
   * @param {IncomingMessage} req
   * @param {ServerResponse} res
   */
  async function handler(req, res) {
    const started = performance.now();
    const method = req.method ?? 'GET';
    const path = (req.url ?? '/').split('?')[0];
    /** @type {{ modelKey: string | null, usage: Usage | null }} */
    const ctx = { modelKey: null, usage: null };

    res.once('close', () => {
      const ms = Math.round(performance.now() - started);
      const safePath = path.replace(/[^\x21-\x7e]/g, '?').slice(0, 100);
      const fmt = (/** @type {number | null | undefined} */ n) => (typeof n === 'number' ? String(n) : '-');
      const aborted = res.writableFinished ? '' : ' aborted';
      try {
        log(
          `${new Date().toISOString()} ${method} ${safePath} ${res.statusCode} ${ms}ms` +
            ` model=${ctx.modelKey ?? '-'} in=${fmt(ctx.usage?.inputTokens)} out=${fmt(ctx.usage?.outputTokens)}${aborted}`,
        );
      } catch {
        // never let logging break a request
      }
    });

    try {
      const limit = rateLimiter.hit(clientIp(req));
      if (!limit.allowed) {
        discardBody(req);
        throw new HttpError(429, 'Too many requests, please slow down', {
          headers: { 'Retry-After': String(limit.retryAfterSec) },
        });
      }

      if (method === 'GET' && path === '/health') {
        handleHealth(req, res);
        return;
      }
      if (method === 'POST' && path === '/v1/chat') {
        await handleAi(req, res, 'chat', ctx);
        return;
      }
      if (method === 'POST' && path === '/v1/json') {
        await handleAi(req, res, 'json', ctx);
        return;
      }
      discardBody(req);
      throw new HttpError(404, 'Not found');
    } catch (err) {
      if (err instanceof ClientGoneError) {
        if (!res.writableEnded) res.destroy();
        return;
      }
      if (err instanceof ValidationError) {
        sendError(res, 400, err.message);
        return;
      }
      if (err instanceof HttpError) {
        sendError(res, err.status, err.message, { headers: err.headers, extra: err.extra });
        return;
      }
      try {
        log(`${new Date().toISOString()} internal error: ${/** @type {any} */ (err)?.name ?? 'Error'}`);
      } catch {
        // ignore
      }
      sendError(res, 500, 'Internal server error');
    }
  }

  handler.close = () => rateLimiter.close();
  return handler;
}
