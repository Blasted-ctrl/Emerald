// Ollama adapter: a local model server's /api/chat endpoint (newline-delimited
// JSON streaming, JSON-schema output via "format"). No key. It is only used
// when OLLAMA_BASE_URL is set, and it is the only provider that counts as
// local for the "Local only" privacy setting.

import {
  ProviderError,
  checkVectors,
  firstString,
  httpError,
  modelList,
  parseNdjson,
  positiveInt,
  postJson,
  readJson,
  readTierModels,
  splitDataUrl,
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
 *   baseUrl: string,
 *   tiers: { standard: string, fast: string, best: string },
 *   extra?: string[],
 *   maxContext?: number,
 *   vision?: boolean,
 *   embeddingModel?: string,
 * }} OllamaSettings
 */

export const ID = 'ollama';
export const LABEL = 'Ollama (local)';
export const DEFAULT_MODEL = 'llama3.2';
export const DEFAULT_CONTEXT = 8192;

/**
 * @param {Record<string, string | undefined>} env
 * @returns {OllamaSettings}
 */
export function readSettings(env) {
  /** @param {string} key */
  const read = (key) => (env[key] ?? '').trim();
  const model = read('OLLAMA_MODEL') || DEFAULT_MODEL;
  const { tiers, extra } = readTierModels(read, 'OLLAMA', { standard: model, fast: model, best: model });
  return {
    baseUrl: trimBase(read('OLLAMA_BASE_URL')).replace(/\/api$/, ''),
    tiers,
    extra,
    maxContext: positiveInt(read('OLLAMA_CONTEXT'), DEFAULT_CONTEXT),
    vision: truthy(read('OLLAMA_VISION')),
    // Only when set: chat models make poor embeddings, and the model must be pulled first.
    embeddingModel: read('OLLAMA_EMBEDDING_MODEL'),
  };
}

/** @param {Record<string, string | undefined>} env */
export function configured(env) {
  return Boolean(readSettings(env).baseUrl);
}

/**
 * @param {ChatMessage[]} messages
 * @param {string | undefined} instructions
 */
export function toOllamaMessages(messages, instructions) {
  /** @type {any[]} */
  const out = instructions ? [{ role: 'system', content: instructions }] : [];
  for (const message of messages) {
    const text = message.content
      .filter((p) => p.type === 'text')
      .map((p) => /** @type {{ text: string }} */ (p).text)
      .join('\n\n');
    const images = message.content.filter((p) => p.type === 'image').map((p) => splitDataUrl(/** @type {any} */ (p).dataUrl).data);
    out.push(images.length > 0 ? { role: message.role, content: text, images } : { role: message.role, content: text });
  }
  return out;
}

/**
 * @param {ProviderRequest} req
 * @param {{ stream: boolean, numCtx: number }} options
 */
export function buildOllamaBody(req, { stream, numCtx }) {
  /** @type {Record<string, unknown>} */
  const body = {
    model: req.model,
    messages: toOllamaMessages(req.messages, req.instructions),
    stream,
    options: { num_ctx: numCtx },
  };
  if (req.schema) body.format = req.schema.schema;
  return body;
}

/** @param {any} json @returns {Usage} */
function usageOf(json) {
  return {
    inputTokens: typeof json?.prompt_eval_count === 'number' ? json.prompt_eval_count : null,
    outputTokens: typeof json?.eval_count === 'number' ? json.eval_count : null,
  };
}

/** @param {unknown} reason */
function doneProblem(reason) {
  return reason === 'length' ? 'The response is incomplete (length).' : null;
}

/**
 * Turns Ollama's NDJSON stream into the server's stream events.
 * @param {AsyncIterable<Uint8Array>} source
 * @returns {AsyncGenerator<StreamEvent>}
 */
export async function* parseOllamaStream(source) {
  for await (const json of parseNdjson(source)) {
    if (json?.error) {
      yield { type: 'error', message: firstString(json.error, json.error?.message) ?? 'Ollama reported an error.' };
      return;
    }
    const text = json?.message?.content;
    if (typeof text === 'string' && text.length > 0) yield { type: 'delta', text };
    if (json?.done === true) {
      const problem = doneProblem(json.done_reason);
      yield problem
        ? { type: 'error', message: problem }
        : { type: 'completed', usage: usageOf(json), model: typeof json.model === 'string' ? json.model : null };
      return;
    }
  }
}

/**
 * @param {OllamaSettings} settings
 * @param {{ fetch?: typeof fetch }} [deps]
 * @returns {Provider}
 */
export function createOllamaProvider(settings, deps = {}) {
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const baseUrl = trimBase(settings.baseUrl ?? '');
  const numCtx = settings.maxContext ?? DEFAULT_CONTEXT;
  /** @param {unknown} body @param {AbortSignal} signal @param {boolean} stream */
  const post = (body, signal, stream) =>
    postJson({ url: `${baseUrl}/api/chat`, headers: {}, body, signal, fetchImpl, stream });

  return {
    id: ID,
    label: LABEL,
    configured: Boolean(baseUrl),
    tiers: { ...settings.tiers },
    models: modelList(settings.tiers, settings.extra),
    capabilities: {
      vision: settings.vision ?? false,
      structuredOutput: true,
      maxContext: numCtx,
      local: true,
      streaming: true,
      reasoningControl: false,
      cost: 'free',
      embeddings: Boolean(settings.embeddingModel),
    },
    embeddingModel: settings.embeddingModel || null,

    async streamText(req, signal, options = {}) {
      const res = await post(buildOllamaBody(req, { stream: true, numCtx }), signal, true);
      if (!res.ok) throw await httpError(res, LABEL);
      if (!res.body) throw new ProviderError('Ollama returned an empty response', { upstreamStatus: res.status });
      return parseOllamaStream(tap(res.body, options.onActivity));
    },

    async json(req, signal) {
      const res = await post(buildOllamaBody(req, { stream: false, numCtx }), signal, false);
      if (!res.ok) throw await httpError(res, LABEL);
      const json = await readJson(res, LABEL);
      if (json?.error) throw new ProviderError(firstString(json.error, json.error?.message) ?? 'Ollama reported an error.');
      const problem = doneProblem(json?.done_reason);
      if (problem) throw new ProviderError(problem);
      const text = typeof json?.message?.content === 'string' ? json.message.content : '';
      return { text, usage: usageOf(json), model: typeof json?.model === 'string' ? json.model : null };
    },

    async embed(texts, signal) {
      if (!settings.embeddingModel) throw new ProviderError('Set OLLAMA_EMBEDDING_MODEL to use Ollama for embeddings');
      const res = await postJson({
        url: `${baseUrl}/api/embed`,
        headers: {},
        body: { model: settings.embeddingModel, input: texts },
        signal,
        fetchImpl,
        stream: false,
      });
      if (!res.ok) throw await httpError(res, LABEL);
      const json = await readJson(res, LABEL);
      if (json?.error) throw new ProviderError(firstString(json.error, json.error?.message) ?? 'Ollama reported an error.');
      const tokens = json?.prompt_eval_count;
      return {
        vectors: checkVectors(json?.embeddings, texts.length, LABEL),
        usage: { inputTokens: typeof tokens === 'number' ? tokens : null, outputTokens: 0 },
      };
    },
  };
}
