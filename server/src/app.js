// HTTP request handler for the Emerald AI proxy. `createApp(config)` returns a
// plain `(req, res)` handler so tests can mount it on their own server.

import { createHash, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { createBudget } from './budget.js';
import { DEFAULT_MODELS as OPENAI_DEFAULT_MODELS } from './providers/openai.js';
import { PROVIDER_IDS, createProviders, parseOrder, readProviderSettings } from './providers/index.js';
import { ProviderError } from './providers/shared.js';
import { TASK_KINDS, estimateTokens, orderFor, route, routeEmbedding } from './routing.js';
import { ValidationError, validateChatRequest, validateEmbedRequest, validateJsonRequest } from './validate.js';

/**
 * @typedef {import('node:http').IncomingMessage} IncomingMessage
 * @typedef {import('node:http').ServerResponse} ServerResponse
 * @typedef {import('./providers/shared.js').Usage} Usage
 * @typedef {import('./providers/shared.js').Provider} Provider
 * @typedef {import('./providers/shared.js').ProviderRequest} ProviderRequest
 * @typedef {import('./validate.js').ModelKey} ModelKey
 * @typedef {import('./routing.js').TaskKind} TaskKind
 *
 * @typedef {{
 *   openaiApiKey: string,
 *   accessToken: string,
 *   models: Record<ModelKey, string>,
 *   openaiBaseUrl: string,
 *   providers?: import('./providers/index.js').ProviderSettings,
 *   providerOrder?: readonly string[],
 *   routeOrders?: Partial<Record<TaskKind, readonly string[]>>,
 *   dailyTokenBudget?: number,
 *   budgetFile?: string | null,
 *   retryDelayMs?: number,
 *   now?: () => number,
 *   port?: number,
 *   host?: string,
 *   maxBodyBytes?: number,
 *   rateLimit?: { max: number, windowMs: number },
 *   upstreamTimeoutMs?: number,
 *   pingIntervalMs?: number,
 *   log?: (line: string) => void,
 *   fetch?: typeof fetch,
 * }} AppConfig
 *
 * @typedef {{
 *   modelKey: string | null,
 *   provider: string | null,
 *   usage: Usage | null,
 *   closed: boolean,
 * }} RequestContext
 */

export const DEFAULT_MODELS = OPENAI_DEFAULT_MODELS;
export const DEFAULT_BUDGET_FILE = fileURLToPath(new URL('../usage-budget.json', import.meta.url));
export const RETRY_DELAY_MS = 400;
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

  const budgetText = read('EMERALD_DAILY_TOKEN_BUDGET');
  const dailyTokenBudget = budgetText === '' ? 0 : Number(budgetText);
  if (!Number.isInteger(dailyTokenBudget) || dailyTokenBudget < 0) {
    throw new Error(`EMERALD_DAILY_TOKEN_BUDGET must be a whole number of tokens, or empty for no budget (got "${budgetText}")`);
  }

  /** @type {Partial<Record<TaskKind, readonly string[]>>} */
  const routeOrders = {};
  for (const kind of TASK_KINDS) {
    const name = `EMERALD_ROUTE_${kind.toUpperCase()}`;
    const order = parseOrder(read(name), name);
    if (order) routeOrders[kind] = order;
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
    providers: readProviderSettings(env),
    providerOrder: parseOrder(read('EMERALD_PROVIDER_ORDER'), 'EMERALD_PROVIDER_ORDER') ?? [...PROVIDER_IDS],
    routeOrders,
    dailyTokenBudget,
    budgetFile: read('EMERALD_BUDGET_FILE') || DEFAULT_BUDGET_FILE,
    port,
    host: read('HOST') || DEFAULT_HOST,
  };
}

class HttpError extends Error {
  /**
   * @param {number} status
   * @param {string} message
   * @param {{ headers?: Record<string, string>, extra?: Record<string, unknown>, transient?: boolean }} [options]
   */
  constructor(status, message, options = {}) {
    super(message);
    this.status = status;
    this.headers = options.headers ?? {};
    this.extra = options.extra ?? {};
    /** Worth one retry: an upstream 5xx, a timeout or an unreachable upstream. */
    this.transient = options.transient ?? false;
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

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** HTTP status for each routing failure. */
const ROUTE_ERROR_STATUS = /** @type {const} */ ({
  not_configured: 503,
  local_only_unavailable: 503,
  no_capable_provider: 422,
});

/**
 * Public description of a provider for /health (never includes keys or URLs).
 * @param {Provider} p
 */
function describeProvider(p) {
  return { id: p.id, label: p.label, tiers: { ...p.tiers }, models: [...p.models], capabilities: { ...p.capabilities } };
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
  const retryDelayMs = config.retryDelayMs ?? RETRY_DELAY_MS;
  const log = config.log ?? ((line) => console.log(line));
  const fetchImpl = config.fetch ?? globalThis.fetch;
  const rateLimiter = createRateLimiter(config.rateLimit ?? RATE_LIMIT);
  const tokenDigest = createHash('sha256').update(config.accessToken).digest();

  const providers = createProviders({
    openai: { apiKey: config.openaiApiKey, baseUrl: config.openaiBaseUrl.replace(/\/+$/, ''), tiers: { ...config.models } },
    settings: config.providers ?? {},
    order: config.providerOrder ?? PROVIDER_IDS,
    fetch: fetchImpl,
  });
  const available = providers.filter((p) => p.configured);
  const budget = createBudget({
    dailyTokens: config.dailyTokenBudget,
    file: config.budgetFile ?? null,
    now: config.now,
    onError: (message) => {
      try {
        log(`${new Date().toISOString()} warning: ${message}`);
      } catch {
        // ignore
      }
    },
  });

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
    const payload = { ok: true, configured: available.length > 0 };
    if (checkToken(req.headers.authorization) === 'ok') {
      // `models` keeps its old meaning (the OpenAI tiers) for older app versions.
      const primary = available.find((p) => p.id === 'openai') ?? available[0];
      payload.models = primary ? { ...primary.tiers } : { ...config.models };
      payload.providers = available.map(describeProvider);
      payload.budget = budget.snapshot();
    }
    sendJson(res, 200, payload);
  }

  /**
   * Maps a failed upstream attempt to an HTTP error.
   * @param {{ clientGone: boolean, timedOut: boolean }} state
   * @param {unknown} err
   * @param {string} label
   */
  function upstreamFailure(state, err, label) {
    if (state.clientGone) return new ClientGoneError('client disconnected');
    if (err instanceof ProviderError) {
      return new HttpError(502, err.message, {
        extra: err.upstreamStatus !== undefined ? { upstreamStatus: err.upstreamStatus } : {},
        transient: err.transient,
      });
    }
    if (state.timedOut) {
      return new HttpError(504, `${label} did not respond within ${Math.round(upstreamTimeoutMs / 1000)} seconds`, {
        transient: true,
      });
    }
    const cause = /** @type {any} */ (err)?.cause;
    const detail = cause?.code ?? cause?.message ?? /** @type {any} */ (err)?.message ?? 'unknown error';
    return new HttpError(502, `Could not reach ${label} (${detail})`, { transient: true });
  }

  /**
   * Runs one upstream call with its own timeout/abort guard. A transient
   * failure (5xx, timeout, unreachable) is retried once; this only ever runs
   * before anything has been written to the client, so a stream that has
   * started is never retried.
   * @template T
   * @param {ServerResponse} res
   * @param {RequestContext} ctx
   * @param {Provider} provider
   * @param {(guard: ReturnType<typeof createUpstreamGuard>) => Promise<T>} attempt
   * @returns {Promise<{ value: T, guard: ReturnType<typeof createUpstreamGuard> }>}
   */
  async function callUpstream(res, ctx, provider, attempt) {
    for (let tries = 0; ; tries++) {
      const guard = createUpstreamGuard(res, upstreamTimeoutMs);
      try {
        const value = await attempt(guard);
        return { value, guard };
      } catch (err) {
        const failure = upstreamFailure(guard.state, err, provider.label);
        guard.finish();
        if (failure instanceof ClientGoneError) throw failure;
        if (tries === 0 && failure.transient && !res.headersSent) {
          await sleep(retryDelayMs);
          if (ctx.closed) throw new ClientGoneError('client disconnected');
          continue;
        }
        throw failure;
      }
    }
  }

  /** @param {Provider} provider @param {Usage | null} usage */
  function recordUsage(provider, usage) {
    if (!provider.capabilities.local) budget.record(usage);
  }

  /**
   * @param {ServerResponse} res
   * @param {Provider} provider
   * @param {ProviderRequest} request
   * @param {Extract<import('./routing.js').RouteResult, { ok: true }>} decision
   * @param {RequestContext} ctx
   */
  async function handleChat(res, provider, request, decision, ctx) {
    const { value: events, guard } = await callUpstream(res, ctx, provider, (g) =>
      provider.streamText(request, g.signal, { onActivity: g.touch }),
    );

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

    send({
      type: 'start',
      provider: provider.id,
      providerLabel: provider.label,
      model: decision.model,
      routing: decision.how,
      ...(decision.reason ? { note: decision.reason } : {}),
    });

    const ping = setInterval(() => write(': ping\n\n'), pingIntervalMs);
    ping.unref();

    let terminal = false;
    try {
      for await (const event of events) {
        if (event.type === 'delta') {
          send({ type: 'delta', text: event.text });
        } else if (event.type === 'completed') {
          ctx.usage = event.usage;
          recordUsage(provider, event.usage);
          send({ type: 'done', provider: provider.id, model: decision.model, usage: event.usage });
          terminal = true;
          break;
        } else {
          send({ type: 'error', message: event.message });
          terminal = true;
          break;
        }
      }
      if (!terminal) {
        send({ type: 'error', message: `The ${provider.label} stream ended before the response was complete.` });
      }
    } catch {
      if (!guard.state.clientGone) {
        send({
          type: 'error',
          message: guard.state.timedOut
            ? `${provider.label} stopped sending data for ${Math.round(upstreamTimeoutMs / 1000)} seconds.`
            : `The connection to ${provider.label} was interrupted.`,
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
   * @param {Provider} provider
   * @param {ProviderRequest} request
   * @param {Extract<import('./routing.js').RouteResult, { ok: true }>} decision
   * @param {RequestContext} ctx
   */
  async function handleJson(res, provider, request, decision, ctx) {
    const { value: result, guard } = await callUpstream(res, ctx, provider, (g) => provider.json(request, g.signal));
    guard.finish();

    ctx.usage = result.usage;
    recordUsage(provider, result.usage);

    let data;
    try {
      data = JSON.parse(result.text);
    } catch {
      throw new HttpError(502, 'The model did not return valid JSON');
    }

    sendJson(res, 200, {
      data,
      provider: provider.id,
      model: decision.model,
      usage: ctx.usage,
      routing: decision.how,
      ...(decision.reason ? { note: decision.reason } : {}),
    });
  }

  /**
   * Rejects requests without the access token or without any provider.
   * @param {IncomingMessage} req
   */
  function requireReady(req) {
    const auth = checkToken(req.headers.authorization);
    if (auth !== 'ok') {
      discardBody(req);
      throw new HttpError(401, auth === 'missing' ? 'Missing access token' : 'Invalid access token', {
        headers: { 'WWW-Authenticate': 'Bearer' },
      });
    }
    if (available.length === 0) {
      discardBody(req);
      throw new HttpError(
        503,
        'The server has no AI provider configured. Set OPENAI_API_KEY (or ANTHROPIC_API_KEY, GEMINI_API_KEY, OPENROUTER_API_KEY or OLLAMA_BASE_URL) in server/.env',
        { extra: { code: 'not_configured' } },
      );
    }
  }

  /**
   * POST /v1/embed: embedding vectors for source search. Same token, privacy
   * routing and daily budget as the other endpoints; never streams.
   * @param {IncomingMessage} req
   * @param {ServerResponse} res
   * @param {RequestContext} ctx
   */
  async function handleEmbed(req, res, ctx) {
    requireReady(req);
    const input = validateEmbedRequest(await readJsonBody(req, maxBodyBytes));
    const decision = routeEmbedding(input.route ?? { provider: 'auto', privacy: 'any' }, available);
    if (!decision.ok) {
      throw new HttpError(ROUTE_ERROR_STATUS[decision.code], decision.message, { extra: { code: decision.code } });
    }
    const provider = /** @type {Provider} */ (available.find((p) => p.id === decision.provider));
    ctx.provider = provider.id;
    if (!provider.capabilities.local) {
      const allowance = budget.check();
      if (!allowance.allowed) {
        throw new HttpError(
          429,
          `Today's AI budget is used up (${allowance.used} of ${allowance.limit} tokens). It resets at midnight on the server.`,
          { headers: { 'Retry-After': String(allowance.retryAfterSec) }, extra: { code: 'budget_exceeded' } },
        );
      }
    }
    const embed = /** @type {NonNullable<Provider['embed']>} */ (provider.embed);
    const { value: result, guard } = await callUpstream(res, ctx, provider, (g) => embed(input.texts, g.signal));
    guard.finish();
    ctx.usage = result.usage;
    recordUsage(provider, result.usage);
    sendJson(res, 200, {
      vectors: result.vectors,
      dims: result.vectors[0]?.length ?? 0,
      provider: provider.id,
      model: decision.model,
      usage: result.usage,
      ...(decision.reason ? { note: decision.reason } : {}),
    });
  }

  /**
   * @param {IncomingMessage} req
   * @param {ServerResponse} res
   * @param {'chat' | 'json'} kind
   * @param {RequestContext} ctx
   */
  async function handleAi(req, res, kind, ctx) {
    const auth = checkToken(req.headers.authorization);
    if (auth !== 'ok') {
      discardBody(req);
      throw new HttpError(401, auth === 'missing' ? 'Missing access token' : 'Invalid access token', {
        headers: { 'WWW-Authenticate': 'Bearer' },
      });
    }
    if (available.length === 0) {
      discardBody(req);
      throw new HttpError(
        503,
        'The server has no AI provider configured. Set OPENAI_API_KEY (or ANTHROPIC_API_KEY, GEMINI_API_KEY, OPENROUTER_API_KEY or OLLAMA_BASE_URL) in server/.env',
        { extra: { code: 'not_configured' } },
      );
    }

    const raw = await readJsonBody(req, maxBodyBytes);
    const input = kind === 'chat' ? validateChatRequest(raw) : validateJsonRequest(raw);
    ctx.modelKey = input.model;

    /** @type {TaskKind} */
    const taskKind = input.task ?? (kind === 'json' ? 'generation' : 'tutor');
    const decision = route(
      {
        needsVision: input.messages.some((m) => m.content.some((p) => p.type === 'image')),
        needsJson: kind === 'json',
        approxTokens: estimateTokens(input),
        kind: taskKind,
        tier: input.model,
      },
      input.route ?? { provider: 'auto', privacy: 'any' },
      orderFor(taskKind, available, config.routeOrders),
    );
    if (!decision.ok) {
      throw new HttpError(ROUTE_ERROR_STATUS[decision.code], decision.message, { extra: { code: decision.code } });
    }
    const provider = /** @type {Provider} */ (available.find((p) => p.id === decision.provider));
    ctx.provider = provider.id;

    if (!provider.capabilities.local) {
      const allowance = budget.check();
      if (!allowance.allowed) {
        throw new HttpError(
          429,
          `Today's AI budget is used up (${allowance.used} of ${allowance.limit} tokens). It resets at midnight on the server.`,
          { headers: { 'Retry-After': String(allowance.retryAfterSec) }, extra: { code: 'budget_exceeded' } },
        );
      }
    }

    /** @type {ProviderRequest} */
    const request = {
      model: decision.model,
      instructions: input.instructions,
      messages: input.messages,
      reasoning: input.reasoning,
    };
    if (kind === 'json') {
      request.schema = /** @type {import('./validate.js').JsonRequest} */ (input).schema;
      await handleJson(res, provider, request, decision, ctx);
    } else {
      await handleChat(res, provider, request, decision, ctx);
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
    /** @type {RequestContext} */
    const ctx = { modelKey: null, provider: null, usage: null, closed: false };

    res.once('close', () => {
      ctx.closed = true;
      const ms = Math.round(performance.now() - started);
      const safePath = path.replace(/[^\x21-\x7e]/g, '?').slice(0, 100);
      const fmt = (/** @type {number | null | undefined} */ n) => (typeof n === 'number' ? String(n) : '-');
      const aborted = res.writableFinished ? '' : ' aborted';
      try {
        log(
          `${new Date().toISOString()} ${method} ${safePath} ${res.statusCode} ${ms}ms` +
            ` model=${ctx.modelKey ?? '-'} provider=${ctx.provider ?? '-'}` +
            ` in=${fmt(ctx.usage?.inputTokens)} out=${fmt(ctx.usage?.outputTokens)}${aborted}`,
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
      if (method === 'POST' && path === '/v1/embed') {
        await handleEmbed(req, res, ctx);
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
  /** Resolves when pending budget writes are done (tests). */
  handler.flush = () => budget.flush();
  return handler;
}
