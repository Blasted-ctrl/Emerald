// OpenRouter adapter: OpenRouter's OpenAI-compatible Chat Completions API
// (POST /chat/completions) with SSE streaming and json_schema response
// format. Every request asks OpenRouter to route only to upstream providers
// that do not collect data (provider.data_collection = "deny").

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
  tap,
  trimBase,
  truthy,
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
 *   vision?: boolean,
 * }} OpenRouterSettings
 */

export const ID = 'openrouter';
export const LABEL = 'OpenRouter';
export const DEFAULT_BASE_URL = 'https://openrouter.ai/api/v1';
export const DEFAULT_MODELS = Object.freeze({
  standard: 'openrouter/auto',
  fast: 'openrouter/auto',
  best: 'openrouter/auto',
});

/**
 * @param {Record<string, string | undefined>} env
 * @returns {OpenRouterSettings}
 */
export function readSettings(env) {
  /** @param {string} key */
  const read = (key) => (env[key] ?? '').trim();
  const { tiers, extra } = readTierModels(read, 'OPENROUTER', DEFAULT_MODELS);
  return {
    apiKey: read('OPENROUTER_API_KEY'),
    baseUrl: trimBase(read('OPENROUTER_BASE_URL') || DEFAULT_BASE_URL),
    tiers,
    extra,
    maxContext: positiveInt(read('OPENROUTER_MAX_CONTEXT'), 128_000),
    vision: read('OPENROUTER_VISION') === '' ? true : truthy(read('OPENROUTER_VISION')),
  };
}

/** @param {Record<string, string | undefined>} env */
export function configured(env) {
  return Boolean(readSettings(env).apiKey);
}

/**
 * Maps the app's messages to Chat Completions messages (with the instructions
 * as a leading system message).
 * @param {ChatMessage[]} messages
 * @param {string | undefined} instructions
 */
export function toChatMessages(messages, instructions) {
  /** @type {any[]} */
  const out = instructions ? [{ role: 'system', content: instructions }] : [];
  for (const message of messages) {
    if (message.role === 'assistant') {
      out.push({ role: 'assistant', content: message.content.map((p) => (p.type === 'text' ? p.text : '')).join('') });
      continue;
    }
    out.push({
      role: 'user',
      content: message.content.map((part) =>
        part.type === 'image' ? { type: 'image_url', image_url: { url: part.dataUrl } } : { type: 'text', text: part.text },
      ),
    });
  }
  return out;
}

/**
 * @param {ProviderRequest} req
 * @param {boolean} stream
 */
export function buildChatBody(req, stream) {
  /** @type {Record<string, unknown>} */
  const body = {
    model: req.model,
    messages: toChatMessages(req.messages, req.instructions),
    stream,
    usage: { include: true },
    provider: req.schema ? { data_collection: 'deny', require_parameters: true } : { data_collection: 'deny' },
  };
  if (req.reasoning) body.reasoning = { effort: req.reasoning };
  if (req.schema) {
    body.response_format = {
      type: 'json_schema',
      json_schema: { name: req.schema.name, strict: true, schema: req.schema.schema },
    };
  }
  return body;
}

/** @param {unknown} usage @returns {Usage} */
export function normalizeChatUsage(usage) {
  const u = /** @type {any} */ (usage);
  return {
    inputTokens: typeof u?.prompt_tokens === 'number' ? u.prompt_tokens : null,
    outputTokens: typeof u?.completion_tokens === 'number' ? u.completion_tokens : null,
  };
}

/** @param {string | null} reason */
function finishProblem(reason) {
  if (!reason || reason === 'stop' || reason === 'tool_calls') return null;
  if (reason === 'length') return 'The response is incomplete (length).';
  if (reason === 'content_filter') return 'The response was blocked by a content filter.';
  return `The response ended unexpectedly (${reason}).`;
}

/**
 * Turns the Chat Completions SSE stream into the server's stream events.
 * Usage arrives in a final chunk after the finish_reason, so completion is
 * reported when the stream ends.
 * @param {AsyncIterable<Uint8Array>} source
 * @returns {AsyncGenerator<StreamEvent>}
 */
export async function* parseChatStream(source) {
  /** @type {string | null} */
  let finishReason = null;
  /** @type {Usage} */
  let usage = { inputTokens: null, outputTokens: null };
  /** @type {string | null} */
  let model = null;

  for await (const { json } of parseSSEJson(source)) {
    if (json?.error) {
      yield { type: 'error', message: firstString(json.error.message) ?? 'OpenRouter reported an error.' };
      return;
    }
    if (typeof json?.model === 'string') model = json.model;
    if (json?.usage) usage = normalizeChatUsage(json.usage);
    const choice = Array.isArray(json?.choices) ? json.choices[0] : undefined;
    const text = choice?.delta?.content;
    if (typeof text === 'string' && text.length > 0) yield { type: 'delta', text };
    if (typeof choice?.finish_reason === 'string') finishReason = choice.finish_reason;
  }

  if (!finishReason) return;
  const problem = finishProblem(finishReason);
  yield problem ? { type: 'error', message: problem } : { type: 'completed', usage, model };
}

/**
 * @param {OpenRouterSettings} settings
 * @param {{ fetch?: typeof fetch }} [deps]
 * @returns {Provider}
 */
export function createOpenRouterProvider(settings, deps = {}) {
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const baseUrl = trimBase(settings.baseUrl || DEFAULT_BASE_URL);
  const headers = { Authorization: `Bearer ${settings.apiKey}`, 'X-Title': 'Emerald' };
  /** @param {unknown} body @param {AbortSignal} signal @param {boolean} stream */
  const post = (body, signal, stream) => postJson({ url: `${baseUrl}/chat/completions`, headers, body, signal, fetchImpl, stream });

  return {
    id: ID,
    label: LABEL,
    configured: Boolean(settings.apiKey),
    tiers: { ...settings.tiers },
    models: modelList(settings.tiers, settings.extra),
    capabilities: {
      vision: settings.vision ?? true,
      structuredOutput: true,
      maxContext: settings.maxContext ?? 128_000,
      local: false,
      streaming: true,
      reasoningControl: true,
      cost: 'paid',
    },

    async streamText(req, signal, options = {}) {
      const res = await post(buildChatBody(req, true), signal, true);
      if (!res.ok) throw await httpError(res, LABEL);
      if (!res.body) throw new ProviderError('OpenRouter returned an empty response', { upstreamStatus: res.status });
      return parseChatStream(tap(res.body, options.onActivity));
    },

    async json(req, signal) {
      const res = await post(buildChatBody(req, false), signal, false);
      if (!res.ok) throw await httpError(res, LABEL);
      const json = await readJson(res, LABEL);
      if (json?.error) throw new ProviderError(firstString(json.error.message) ?? 'OpenRouter reported an error.');
      const choice = Array.isArray(json?.choices) ? json.choices[0] : undefined;
      const refusal = firstString(choice?.message?.refusal);
      const text = typeof choice?.message?.content === 'string' ? choice.message.content : '';
      if (!text && refusal) throw new ProviderError(`The model refused to answer: ${refusal}`);
      const problem = finishProblem(typeof choice?.finish_reason === 'string' ? choice.finish_reason : null);
      if (problem) throw new ProviderError(problem);
      return { text, usage: normalizeChatUsage(json?.usage), model: typeof json?.model === 'string' ? json.model : null };
    },
  };
}
