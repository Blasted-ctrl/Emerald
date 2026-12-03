// Helpers shared by every provider adapter: the error type adapters throw,
// SSE and NDJSON parsing, upstream error extraction and image data URLs.
// Nothing in here logs anything.

/**
 * @typedef {import('../validate.js').ChatMessage} ChatMessage
 * @typedef {import('../validate.js').ReasoningEffort} ReasoningEffort
 * @typedef {{ inputTokens: number | null, outputTokens: number | null }} Usage
 * @typedef {{ type: 'delta', text: string }
 *   | { type: 'completed', usage: Usage, model: string | null }
 *   | { type: 'error', message: string }} StreamEvent
 *
 * The request every adapter receives, with the model already resolved to a
 * provider model id.
 * @typedef {{
 *   model: string,
 *   instructions?: string,
 *   messages: ChatMessage[],
 *   reasoning?: ReasoningEffort,
 *   schema?: { name: string, schema: Record<string, unknown> },
 * }} ProviderRequest
 *
 * @typedef {{
 *   vision: boolean,
 *   structuredOutput: boolean,
 *   maxContext: number,
 *   local: boolean,
 *   streaming: boolean,
 *   reasoningControl: boolean,
 *   cost: 'paid' | 'free',
 *   embeddings?: boolean,
 * }} Capabilities
 *
 * @typedef {{ onActivity?: () => void }} StreamOptions
 *
 * @typedef {{
 *   id: string,
 *   label: string,
 *   configured: boolean,
 *   tiers: { standard: string, fast: string, best: string },
 *   models: string[],
 *   capabilities: Capabilities,
 *   streamText: (req: ProviderRequest, signal: AbortSignal, options?: StreamOptions) => Promise<AsyncIterable<StreamEvent>>,
 *   json: (req: ProviderRequest, signal: AbortSignal) => Promise<{ text: string, usage: Usage, model: string | null }>,
 *   embeddingModel?: string | null,
 *   embed?: (texts: string[], signal: AbortSignal) => Promise<{ vectors: number[][], usage: Usage }>,
 * }} Provider
 */

/**
 * An upstream failure the adapter understood (an HTTP error, an error payload,
 * an unusable answer). The message is safe to show to the app user: it never
 * contains prompt text or keys.
 */
export class ProviderError extends Error {
  /**
   * @param {string} message
   * @param {{ upstreamStatus?: number, transient?: boolean }} [options]
   */
  constructor(message, options = {}) {
    super(message);
    this.name = 'ProviderError';
    this.upstreamStatus = options.upstreamStatus;
    this.transient = options.transient ?? false;
  }
}

/** Upstream statuses worth one retry: server errors and gateway timeouts. */
export function isTransientStatus(status) {
  return status >= 500 || status === 408;
}

/** @param {...unknown} values */
export function firstString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return undefined;
}

/**
 * Reads an error message out of a failed upstream response.
 * @param {Response} response
 * @param {string} label provider name for the fallback message
 */
export async function readUpstreamError(response, label) {
  const fallback = `${label} returned HTTP ${response.status}`;
  let text;
  try {
    text = await response.text();
  } catch {
    return fallback;
  }
  try {
    let json = JSON.parse(text);
    // Gemini sometimes wraps errors in an array.
    if (Array.isArray(json)) json = json[0];
    const message = firstString(json?.error?.message, json?.message, typeof json?.error === 'string' ? json.error : undefined);
    if (message) return message;
  } catch {
    // Not JSON; fall through.
  }
  const trimmed = text.trim();
  if (trimmed.length > 0 && trimmed.length <= 500 && !trimmed.startsWith('<')) {
    return `${fallback}: ${trimmed}`;
  }
  return fallback;
}

/**
 * Turns a non-OK upstream response into a ProviderError.
 * @param {Response} response
 * @param {string} label
 */
export async function httpError(response, label) {
  const message = await readUpstreamError(response, label);
  return new ProviderError(message, { upstreamStatus: response.status, transient: isTransientStatus(response.status) });
}

/**
 * POSTs JSON. Network failures and aborts reject as fetch does; the caller
 * maps them (it knows whether the client left or the timeout fired).
 * @param {{ url: string, headers: Record<string, string>, body: unknown, signal: AbortSignal, fetchImpl: typeof fetch, stream: boolean }} options
 */
export function postJson({ url, headers, body, signal, fetchImpl, stream }) {
  return fetchImpl(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: stream ? 'text/event-stream' : 'application/json',
      ...headers,
    },
    body: JSON.stringify(body),
    signal,
  });
}

/**
 * Wraps a response body so `onActivity` runs for every chunk (used to restart
 * the idle timeout while a stream is flowing).
 * @param {ReadableStream<Uint8Array> | null} body
 * @param {(() => void) | undefined} onActivity
 * @returns {AsyncIterable<Uint8Array>}
 */
export async function* tap(body, onActivity) {
  if (!body) return;
  for await (const chunk of /** @type {AsyncIterable<Uint8Array>} */ (/** @type {unknown} */ (body))) {
    onActivity?.();
    yield chunk;
  }
}

/**
 * Splits a validated image data URL into its media type and base64 data.
 * @param {string} dataUrl
 */
export function splitDataUrl(dataUrl) {
  const match = /^data:([^;]+);base64,(.*)$/s.exec(dataUrl);
  if (!match) return { mediaType: 'image/png', data: '' };
  return { mediaType: match[1], data: match[2] };
}

/** Rough token count of a message list, for context-window checks. */
export function textOf(messages) {
  return messages.flatMap((m) => m.content.filter((p) => p.type === 'text').map((p) => /** @type {any} */ (p).text)).join('\n');
}

const LINE_BREAK = /\r\n|\r|\n/g;

/**
 * Splits buffered text into complete lines. A trailing lone "\r" is held back
 * (unless `final`), because its "\n" may arrive in the next chunk.
 * @param {string} buffer
 * @param {boolean} final
 */
function splitLines(buffer, final) {
  /** @type {string[]} */
  const lines = [];
  let start = 0;
  LINE_BREAK.lastIndex = 0;
  /** @type {RegExpExecArray | null} */
  let match;
  while ((match = LINE_BREAK.exec(buffer)) !== null) {
    if (!final && match[0] === '\r' && match.index === buffer.length - 1) break;
    lines.push(buffer.slice(start, match.index));
    start = match.index + match[0].length;
  }
  return { lines, rest: buffer.slice(start) };
}

/**
 * Decodes a byte stream into lines. Chunk boundaries may fall anywhere,
 * including inside a CRLF pair or a multi-byte UTF-8 character. A leading BOM
 * is dropped.
 * @param {AsyncIterable<Uint8Array>} source
 * @returns {AsyncGenerator<string>}
 */
export async function* readLines(source) {
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let first = true;
  for await (const chunk of source) {
    let text = decoder.decode(chunk, { stream: true });
    if (first && text.length > 0) {
      if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
      first = false;
    }
    buffer += text;
    const { lines, rest } = splitLines(buffer, false);
    buffer = rest;
    yield* lines;
  }
  buffer += decoder.decode();
  const { lines, rest } = splitLines(buffer, true);
  yield* lines;
  if (rest !== '') yield rest;
}

/**
 * Parses a Server-Sent Events byte stream (per the WHATWG spec) into
 * `{ event, data }` messages.
 * @param {AsyncIterable<Uint8Array>} source
 * @returns {AsyncGenerator<{ event: string, data: string }>}
 */
export async function* parseSSE(source) {
  let eventName = '';
  /** @type {string[]} */
  let dataLines = [];

  for await (const line of readLines(source)) {
    if (line === '') {
      if (dataLines.length > 0) yield { event: eventName || 'message', data: dataLines.join('\n') };
      eventName = '';
      dataLines = [];
      continue;
    }
    if (line.startsWith(':')) continue; // comment
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') dataLines.push(value);
    else if (field === 'event') eventName = value;
    // "id" and "retry" are irrelevant here.
  }
  // A final event without a trailing blank line is still dispatched.
  if (dataLines.length > 0) yield { event: eventName || 'message', data: dataLines.join('\n') };
}

/**
 * Parses SSE `data:` payloads as JSON, skipping malformed ones and stopping
 * at `[DONE]`.
 * @param {AsyncIterable<Uint8Array>} source
 * @returns {AsyncGenerator<{ event: string, json: any }>}
 */
export async function* parseSSEJson(source) {
  for await (const { event, data } of parseSSE(source)) {
    if (data === '[DONE]') return;
    try {
      yield { event, json: JSON.parse(data) };
    } catch {
      // ignore malformed events
    }
  }
}

/**
 * Parses newline-delimited JSON (Ollama's streaming format), skipping blank
 * and malformed lines.
 * @param {AsyncIterable<Uint8Array>} source
 * @returns {AsyncGenerator<any>}
 */
export async function* parseNdjson(source) {
  for await (const line of readLines(source)) {
    if (line.trim() === '') continue;
    try {
      yield JSON.parse(line);
    } catch {
      // ignore malformed lines
    }
  }
}

/**
 * Reads a JSON response body, or throws a ProviderError naming the provider.
 * @param {Response} response
 * @param {string} label
 */
export async function readJson(response, label) {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new ProviderError(`${label} returned a response that is not valid JSON`);
  }
}

/**
 * Parses a positive integer env value, or returns the fallback.
 * @param {string} text
 * @param {number} fallback
 */
export function positiveInt(text, fallback) {
  const n = Number(text);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/** @param {string} text */
export function truthy(text) {
  return /^(1|true|yes|on)$/i.test(text.trim());
}

/**
 * Reads the three tier models plus an optional comma-separated extra list.
 * @param {(key: string) => string} read
 * @param {string} prefix e.g. "ANTHROPIC"
 * @param {{ standard: string, fast: string, best: string }} defaults
 */
export function readTierModels(read, prefix, defaults) {
  const tiers = {
    standard: read(`${prefix}_MODEL_STANDARD`) || defaults.standard,
    fast: read(`${prefix}_MODEL_FAST`) || defaults.fast,
    best: read(`${prefix}_MODEL_BEST`) || defaults.best,
  };
  const extra = read(`${prefix}_MODELS`)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return { tiers, extra };
}

/**
 * Unique list of the tier models followed by any extras.
 * @param {{ standard: string, fast: string, best: string }} tiers
 * @param {string[]} [extra]
 */
export function modelList(tiers, extra = []) {
  return [...new Set([tiers.fast, tiers.standard, tiers.best, ...extra])];
}

/** @param {string} url */
export function trimBase(url) {
  return url.replace(/\/+$/, '');
}

/**
 * Checks an embedding response: one finite numeric vector per input text,
 * all of the same length.
 * @param {unknown} vectors
 * @param {number} count number of input texts
 * @param {string} label provider name for the error message
 * @returns {number[][]}
 */
export function checkVectors(vectors, count, label) {
  if (!Array.isArray(vectors) || vectors.length !== count) {
    throw new ProviderError(`${label} returned ${Array.isArray(vectors) ? vectors.length : 'no'} embeddings for ${count} texts`);
  }
  const dims = Array.isArray(vectors[0]) ? vectors[0].length : 0;
  if (dims === 0) throw new ProviderError(`${label} returned an empty embedding`);
  for (const v of vectors) {
    if (!Array.isArray(v) || v.length !== dims || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) {
      throw new ProviderError(`${label} returned a malformed embedding`);
    }
  }
  return /** @type {number[][]} */ (vectors);
}
