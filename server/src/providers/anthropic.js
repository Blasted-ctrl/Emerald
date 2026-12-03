// Anthropic adapter: the Messages API (POST /v1/messages) with SSE streaming
// and JSON-schema structured output (output_config.format). Uses an API key
// from the Anthropic Console; a Claude.ai subscription is not API access.

import {
  ProviderError,
  firstString,
  httpError,
  modelList,
  parseSSEJson,
  positiveInt,
  postJson,
  readJson,
  readTierModels,
  splitDataUrl,
  tap,
  trimBase,
} from './shared.js';

/**
 * @typedef {import('./shared.js').ChatMessage} ChatMessage
 * @typedef {import('./shared.js').ProviderRequest} ProviderRequest
 * @typedef {import('./shared.js').Usage} Usage
 * @typedef {import('./shared.js').StreamEvent} StreamEvent
 * @typedef {import('./shared.js').Provider} Provider
 * @typedef {{
 *   apiKey: string,
 *   baseUrl: string,
 *   tiers: { standard: string, fast: string, best: string },
 *   extra?: string[],
 *   maxContext?: number,
 *   maxTokens?: number,
 *   apiVersion?: string,
 * }} AnthropicSettings
 */

export const ID = 'anthropic';
export const LABEL = 'Anthropic';
export const DEFAULT_BASE_URL = 'https://api.anthropic.com/v1';
export const DEFAULT_API_VERSION = '2026-10-21';
export const DEFAULT_MODELS = Object.freeze({
  standard: 'claude-sonnet-5-5',
  fast: 'claude-haiku-5-5',
  best: 'claude-opus-5-5',
});
const STREAM_MAX_TOKENS = 32_000;
const JSON_MAX_TOKENS = 16_000;

/**
 * @param {Record<string, string | undefined>} env
 * @returns {AnthropicSettings}
 */
export function readSettings(env) {
  /** @param {string} key */
  const read = (key) => (env[key] ?? '').trim();
  const { tiers, extra } = readTierModels(read, 'ANTHROPIC', DEFAULT_MODELS);
  return {
    apiKey: read('ANTHROPIC_API_KEY'),
    baseUrl: trimBase(read('ANTHROPIC_BASE_URL') || DEFAULT_BASE_URL),
    tiers,
    extra,
    maxContext: positiveInt(read('ANTHROPIC_MAX_CONTEXT'), 1_000_000),
    maxTokens: positiveInt(read('ANTHROPIC_MAX_TOKENS'), 0) || undefined,
    apiVersion: read('ANTHROPIC_VERSION') || DEFAULT_API_VERSION,
  };
}

/** @param {Record<string, string | undefined>} env */
export function configured(env) {
  return Boolean(readSettings(env).apiKey);
}

/** @param {ChatMessage[]} messages */
export function toAnthropicMessages(messages) {
  return messages.map((message) => ({
    role: message.role,
    content: message.content.map((part) => {
      if (part.type === 'image') {
        const { mediaType, data } = splitDataUrl(part.dataUrl);
        return { type: 'image', source: { type: 'base64', media_type: mediaType, data } };
      }
      return { type: 'text', text: part.text };
    }),
  }));
}

/**
 * @param {ProviderRequest} req
 * @param {{ stream: boolean, maxTokens?: number }} options
 */
export function buildMessagesBody(req, { stream, maxTokens }) {
  /** @type {Record<string, unknown>} */
  const body = {
    model: req.model,
    max_tokens: maxTokens ?? (stream ? STREAM_MAX_TOKENS : JSON_MAX_TOKENS),
    messages: toAnthropicMessages(req.messages),
  };
  if (stream) body.stream = true;
  if (req.instructions) body.system = req.instructions;
  /** @type {Record<string, unknown>} */
  const outputConfig = {};
  if (req.reasoning) outputConfig.effort = req.reasoning;
  if (req.schema) outputConfig.format = { type: 'json_schema', schema: req.schema.schema };
  if (Object.keys(outputConfig).length > 0) body.output_config = outputConfig;
  return body;
}

/** @param {any} u */
function inputTokensOf(u) {
  if (typeof u?.input_tokens !== 'number') return null;
  const cached = (typeof u.cache_creation_input_tokens === 'number' ? u.cache_creation_input_tokens : 0) +
    (typeof u.cache_read_input_tokens === 'number' ? u.cache_read_input_tokens : 0);
  return u.input_tokens + cached;
}

/** @param {unknown} usage @returns {Usage} */
export function normalizeAnthropicUsage(usage) {
  const u = /** @type {any} */ (usage);
  return {
    inputTokens: inputTokensOf(u),
    outputTokens: typeof u?.output_tokens === 'number' ? u.output_tokens : null,
  };
}

/** @param {string | null | undefined} stopReason */
function stopProblem(stopReason) {
  if (stopReason === 'refusal') return 'The model declined to answer this request.';
  if (stopReason === 'max_tokens') return 'The response is incomplete (max_tokens).';
  return null;
}

/**
 * Turns the Messages API SSE stream into the server's stream events.
 * @param {AsyncIterable<Uint8Array>} source
 * @returns {AsyncGenerator<StreamEvent>}
 */
export async function* parseAnthropicStream(source) {
  /** @type {string | null} */
  let model = null;
  /** @type {number | null} */
  let inputTokens = null;
  /** @type {number | null} */
  let outputTokens = null;
  /** @type {string | null} */
  let stopReason = null;

  for await (const { event, json } of parseSSEJson(source)) {
    const type = typeof json?.type === 'string' ? json.type : event;
    switch (type) {
      case 'message_start':
        if (typeof json.message?.model === 'string') model = json.message.model;
        inputTokens = inputTokensOf(json.message?.usage) ?? inputTokens;
        if (typeof json.message?.usage?.output_tokens === 'number') outputTokens = json.message.usage.output_tokens;
        break;
      case 'content_block_delta':
        if (json.delta?.type === 'text_delta' && typeof json.delta.text === 'string' && json.delta.text.length > 0) {
          yield { type: 'delta', text: json.delta.text };
        }
        break;
      case 'message_delta':
        if (typeof json.delta?.stop_reason === 'string') stopReason = json.delta.stop_reason;
        inputTokens = inputTokensOf(json.usage) ?? inputTokens;
        if (typeof json.usage?.output_tokens === 'number') outputTokens = json.usage.output_tokens;
        break;
      case 'message_stop': {
        const problem = stopProblem(stopReason);
        if (problem) {
          yield { type: 'error', message: problem };
        } else {
          yield { type: 'completed', usage: { inputTokens, outputTokens }, model };
        }
        return;
      }
      case 'error':
        yield { type: 'error', message: firstString(json.error?.message, json.message) ?? 'Anthropic reported an error.' };
        return;
      default:
        break; // ping, content_block_start/stop, thinking deltas
    }
  }
}

/**
 * Extracts the answer text from a non-streaming Messages API result.
 * @param {any} json
 */
export function extractAnthropicText(json) {
  const parts = [];
  if (Array.isArray(json?.content)) {
    for (const block of json.content) {
      if (block?.type === 'text' && typeof block.text === 'string') parts.push(block.text);
    }
  }
  return parts.join('');
}

/**
 * @param {AnthropicSettings} settings
 * @param {{ fetch?: typeof fetch }} [deps]
 * @returns {Provider}
 */
export function createAnthropicProvider(settings, deps = {}) {
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const baseUrl = trimBase(settings.baseUrl || DEFAULT_BASE_URL);
  const headers = {
    'x-api-key': settings.apiKey,
    'anthropic-version': settings.apiVersion || DEFAULT_API_VERSION,
  };
  /** @param {unknown} body @param {AbortSignal} signal @param {boolean} stream */
  const post = (body, signal, stream) => postJson({ url: `${baseUrl}/messages`, headers, body, signal, fetchImpl, stream });

  return {
    id: ID,
    label: LABEL,
    configured: Boolean(settings.apiKey),
    tiers: { ...settings.tiers },
    models: modelList(settings.tiers, settings.extra),
    capabilities: {
      vision: true,
      structuredOutput: true,
      maxContext: settings.maxContext ?? 1_000_000,
      local: false,
      streaming: true,
      reasoningControl: true,
      cost: 'paid',
    },

    async streamText(req, signal, options = {}) {
      const res = await post(buildMessagesBody(req, { stream: true, maxTokens: settings.maxTokens }), signal, true);
      if (!res.ok) throw await httpError(res, LABEL);
      if (!res.body) throw new ProviderError('Anthropic returned an empty response', { upstreamStatus: res.status });
      return parseAnthropicStream(tap(res.body, options.onActivity));
    },

    async json(req, signal) {
      const res = await post(buildMessagesBody(req, { stream: false, maxTokens: settings.maxTokens }), signal, false);
      if (!res.ok) throw await httpError(res, LABEL);
      const json = await readJson(res, LABEL);
      if (json?.type === 'error') throw new ProviderError(firstString(json.error?.message) ?? 'Anthropic reported an error.');
      const problem = stopProblem(json?.stop_reason);
      if (problem) throw new ProviderError(problem);
      return {
        text: extractAnthropicText(json),
        usage: normalizeAnthropicUsage(json?.usage),
        model: typeof json?.model === 'string' ? json.model : null,
      };
    },
  };
}
