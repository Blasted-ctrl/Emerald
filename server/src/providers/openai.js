// OpenAI adapter: the Responses API (POST /responses) with SSE streaming and
// strict JSON-schema structured output. Requests are sent with store: false.

import {
  ProviderError,
  checkVectors,
  firstString,
  httpError,
  modelList,
  parseSSE,
  positiveInt,
  postJson,
  readJson,
  readTierModels,
  tap,
  trimBase,
} from './shared.js';

/**
 * @typedef {import('./shared.js').ChatMessage} ChatMessage
 * @typedef {import('./shared.js').ReasoningEffort} ReasoningEffort
 * @typedef {import('./shared.js').Usage} Usage
 * @typedef {import('./shared.js').StreamEvent} StreamEvent
 * @typedef {import('./shared.js').Provider} Provider
 * @typedef {{ apiKey: string, baseUrl: string, tiers: { standard: string, fast: string, best: string }, extra?: string[], maxContext?: number, embeddingModel?: string }} OpenAISettings
 */

export const ID = 'openai';
export const LABEL = 'OpenAI';
export const DEFAULT_BASE_URL = 'https://api.openai.com/v1';
export const DEFAULT_MODELS = Object.freeze({
  standard: 'gpt-6.2-sol',
  fast: 'gpt-6-luna',
  best: 'gpt-6.2-astra',
});
/** Embedding model for source search; OPENAI_EMBEDDING_MODEL overrides it. */
export const DEFAULT_EMBEDDING_MODEL = 'text-embedding-3-small';

/**
 * @param {Record<string, string | undefined>} env
 * @returns {OpenAISettings}
 */
export function readSettings(env) {
  /** @param {string} key */
  const read = (key) => (env[key] ?? '').trim();
  const { tiers, extra } = readTierModels(read, 'OPENAI', DEFAULT_MODELS);
  return {
    apiKey: read('OPENAI_API_KEY'),
    baseUrl: trimBase(read('OPENAI_BASE_URL') || DEFAULT_BASE_URL),
    tiers,
    extra,
    maxContext: positiveInt(read('OPENAI_MAX_CONTEXT'), 400_000),
    embeddingModel: read('OPENAI_EMBEDDING_MODEL') || DEFAULT_EMBEDDING_MODEL,
  };
}

/** @param {Record<string, string | undefined>} env */
export function configured(env) {
  return Boolean(readSettings(env).apiKey);
}

/**
 * Maps the app's messages to Responses API input items.
 * @param {ChatMessage[]} messages
 */
export function toResponsesInput(messages) {
  return messages.map((message) => ({
    role: message.role,
    content: message.content.map((part) => {
      if (part.type === 'image') {
        return { type: 'input_image', image_url: part.dataUrl, detail: 'auto' };
      }
      return message.role === 'assistant'
        ? { type: 'output_text', text: part.text }
        : { type: 'input_text', text: part.text };
    }),
  }));
}

/**
 * Builds the JSON body for POST /responses.
 * @param {{
 *   model: string,
 *   instructions?: string,
 *   messages: ChatMessage[],
 *   reasoning?: ReasoningEffort,
 *   stream: boolean,
 *   jsonSchema?: { name: string, schema: Record<string, unknown> },
 * }} options
 */
export function buildResponsesBody({ model, instructions, messages, reasoning, stream, jsonSchema }) {
  /** @type {Record<string, unknown>} */
  const body = {
    model,
    input: toResponsesInput(messages),
    stream,
    store: false,
  };
  if (instructions) body.instructions = instructions;
  if (reasoning) body.reasoning = { effort: reasoning };
  if (jsonSchema) {
    body.text = {
      format: { type: 'json_schema', name: jsonSchema.name, schema: jsonSchema.schema, strict: true },
    };
  }
  return body;
}

/** @param {unknown} usage @returns {Usage} */
export function normalizeUsage(usage) {
  const u = /** @type {any} */ (usage);
  return {
    inputTokens: typeof u?.input_tokens === 'number' ? u.input_tokens : null,
    outputTokens: typeof u?.output_tokens === 'number' ? u.output_tokens : null,
  };
}

/**
 * Turns the Responses API SSE stream into a small set of events. Stops after
 * the first terminal event (completed or error).
 * @param {AsyncIterable<Uint8Array>} source
 * @returns {AsyncGenerator<StreamEvent>}
 */
export async function* parseResponsesStream(source) {
  for await (const { event, data } of parseSSE(source)) {
    if (data === '[DONE]') return;
    /** @type {any} */
    let json;
    try {
      json = JSON.parse(data);
    } catch {
      continue; // ignore malformed events
    }
    const type = typeof json?.type === 'string' ? json.type : event;

    switch (type) {
      case 'response.output_text.delta':
        if (typeof json.delta === 'string' && json.delta.length > 0) {
          yield { type: 'delta', text: json.delta };
        }
        break;
      case 'response.completed':
        yield {
          type: 'completed',
          usage: normalizeUsage(json.response?.usage),
          model: typeof json.response?.model === 'string' ? json.response.model : null,
        };
        return;
      case 'error':
        yield { type: 'error', message: firstString(json.message, json.error?.message) ?? 'OpenAI reported an error.' };
        return;
      case 'response.failed':
        yield { type: 'error', message: firstString(json.response?.error?.message) ?? 'The model response failed.' };
        return;
      case 'response.incomplete': {
        const reason = firstString(json.response?.incomplete_details?.reason);
        yield { type: 'error', message: reason ? `The response is incomplete (${reason}).` : 'The response is incomplete.' };
        return;
      }
      default:
        break;
    }
  }
}

/**
 * Extracts the output text from a non-streaming Responses API result.
 * @param {any} json
 * @returns {{ text: string, refusal: string | null }}
 */
export function extractOutputText(json) {
  let refusal = null;
  const parts = [];
  if (Array.isArray(json?.output)) {
    for (const item of json.output) {
      if (!Array.isArray(item?.content)) continue;
      for (const content of item.content) {
        if (content?.type === 'output_text' && typeof content.text === 'string') parts.push(content.text);
        if (content?.type === 'refusal' && typeof content.refusal === 'string') refusal = content.refusal;
      }
    }
  }
  const text =
    typeof json?.output_text === 'string' && json.output_text.length > 0 ? json.output_text : parts.join('');
  return { text, refusal };
}

/**
 * POSTs to {baseUrl}/responses.
 * @param {{ baseUrl: string, apiKey: string, body: unknown, signal: AbortSignal, fetchImpl?: typeof fetch }} options
 */
export function postResponses({ baseUrl, apiKey, body, signal, fetchImpl = fetch }) {
  return postJson({
    url: `${baseUrl}/responses`,
    headers: { Authorization: `Bearer ${apiKey}` },
    body,
    signal,
    fetchImpl,
    stream: Boolean(/** @type {any} */ (body).stream),
  });
}

/**
 * @param {OpenAISettings} settings
 * @param {{ fetch?: typeof fetch }} [deps]
 * @returns {Provider}
 */
export function createOpenAIProvider(settings, deps = {}) {
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const baseUrl = trimBase(settings.baseUrl || DEFAULT_BASE_URL);
  const embeddingModel = settings.embeddingModel || DEFAULT_EMBEDDING_MODEL;
  return {
    id: ID,
    label: LABEL,
    configured: Boolean(settings.apiKey),
    tiers: { ...settings.tiers },
    models: modelList(settings.tiers, settings.extra),
    capabilities: {
      vision: true,
      structuredOutput: true,
      maxContext: settings.maxContext ?? 400_000,
      local: false,
      streaming: true,
      reasoningControl: true,
      cost: 'paid',
      embeddings: true,
    },
    embeddingModel,

    async streamText(req, signal, options = {}) {
      const body = buildResponsesBody({ ...req, stream: true });
      const res = await postResponses({ baseUrl, apiKey: settings.apiKey, body, signal, fetchImpl });
      if (!res.ok) throw await httpError(res, LABEL);
      if (!res.body) throw new ProviderError('OpenAI returned an empty response', { upstreamStatus: res.status });
      return parseResponsesStream(tap(res.body, options.onActivity));
    },

    async json(req, signal) {
      const body = buildResponsesBody({ ...req, stream: false, jsonSchema: req.schema });
      const res = await postResponses({ baseUrl, apiKey: settings.apiKey, body, signal, fetchImpl });
      if (!res.ok) throw await httpError(res, LABEL);
      const json = await readJson(res, LABEL);
      const usage = normalizeUsage(json?.usage);
      if (json?.status === 'failed') {
        throw new ProviderError(json?.error?.message || 'The model response failed');
      }
      if (json?.status === 'incomplete') {
        const reason = json?.incomplete_details?.reason;
        throw new ProviderError(reason ? `The model response is incomplete (${reason})` : 'The model response is incomplete');
      }
      const { text, refusal } = extractOutputText(json);
      if (!text && refusal) throw new ProviderError(`The model refused to answer: ${refusal}`);
      return { text, usage, model: typeof json?.model === 'string' ? json.model : null };
    },

    async embed(texts, signal) {
      const res = await postJson({
        url: `${baseUrl}/embeddings`,
        headers: { Authorization: `Bearer ${settings.apiKey}` },
        body: { model: embeddingModel, input: texts, encoding_format: 'float' },
        signal,
        fetchImpl,
        stream: false,
      });
      if (!res.ok) throw await httpError(res, LABEL);
      const json = await readJson(res, LABEL);
      const data = Array.isArray(json?.data) ? [...json.data].sort((a, b) => (a?.index ?? 0) - (b?.index ?? 0)) : null;
      const vectors = checkVectors(data?.map((d) => d?.embedding), texts.length, LABEL);
      const tokens = json?.usage?.prompt_tokens;
      return { vectors, usage: { inputTokens: typeof tokens === 'number' ? tokens : null, outputTokens: 0 } };
    },
  };
}
