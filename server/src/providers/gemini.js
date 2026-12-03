// Google Gemini adapter: the Gemini API (generativelanguage.googleapis.com)
// generateContent / streamGenerateContent?alt=sse, with JSON-schema output via
// generationConfig.responseJsonSchema. Uses an API key from Google AI Studio;
// a Gemini app subscription is not API access.

import {
  ProviderError,
  checkVectors,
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
 * @typedef {{ apiKey: string, baseUrl: string, tiers: { standard: string, fast: string, best: string }, extra?: string[], maxContext?: number, embeddingModel?: string }} GeminiSettings
 */

export const ID = 'gemini';
export const LABEL = 'Google Gemini';
export const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
export const DEFAULT_MODELS = Object.freeze({
  standard: 'gemini-2.5-flash',
  fast: 'gemini-2.5-flash-lite',
  best: 'gemini-2.5-pro',
});
/** Embedding model for source search; GEMINI_EMBEDDING_MODEL overrides it. */
export const DEFAULT_EMBEDDING_MODEL = 'gemini-embedding-001';

/**
 * @param {Record<string, string | undefined>} env
 * @returns {GeminiSettings}
 */
export function readSettings(env) {
  /** @param {string} key */
  const read = (key) => (env[key] ?? '').trim();
  const { tiers, extra } = readTierModels(read, 'GEMINI', DEFAULT_MODELS);
  return {
    apiKey: read('GEMINI_API_KEY'),
    baseUrl: trimBase(read('GEMINI_BASE_URL') || DEFAULT_BASE_URL),
    tiers,
    extra,
    maxContext: positiveInt(read('GEMINI_MAX_CONTEXT'), 1_000_000),
    embeddingModel: read('GEMINI_EMBEDDING_MODEL') || DEFAULT_EMBEDDING_MODEL,
  };
}

/** @param {Record<string, string | undefined>} env */
export function configured(env) {
  return Boolean(readSettings(env).apiKey);
}

/** @param {ChatMessage[]} messages */
export function toGeminiContents(messages) {
  return messages.map((message) => ({
    role: message.role === 'assistant' ? 'model' : 'user',
    parts: message.content.map((part) => {
      if (part.type === 'image') {
        const { mediaType, data } = splitDataUrl(part.dataUrl);
        return { inlineData: { mimeType: mediaType, data } };
      }
      return { text: part.text };
    }),
  }));
}

/** @param {ProviderRequest} req */
export function buildGeminiBody(req) {
  /** @type {Record<string, unknown>} */
  const body = { contents: toGeminiContents(req.messages) };
  if (req.instructions) body.systemInstruction = { parts: [{ text: req.instructions }] };
  if (req.schema) {
    body.generationConfig = { responseMimeType: 'application/json', responseJsonSchema: req.schema.schema };
  }
  return body;
}

/** @param {unknown} meta @returns {Usage} */
export function normalizeGeminiUsage(meta) {
  const m = /** @type {any} */ (meta);
  const candidates = typeof m?.candidatesTokenCount === 'number' ? m.candidatesTokenCount : null;
  const thoughts = typeof m?.thoughtsTokenCount === 'number' ? m.thoughtsTokenCount : 0;
  return {
    inputTokens: typeof m?.promptTokenCount === 'number' ? m.promptTokenCount : null,
    // Thinking tokens are billed as output.
    outputTokens: candidates === null && thoughts === 0 ? null : (candidates ?? 0) + thoughts,
  };
}

/** @param {string | null} reason */
function finishProblem(reason) {
  if (!reason || reason === 'STOP') return null;
  if (reason === 'MAX_TOKENS') return 'The response is incomplete (MAX_TOKENS).';
  return `Gemini stopped the response (${reason}).`;
}

/** @param {any} candidate */
function textOfCandidate(candidate) {
  const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
  return parts
    .filter((/** @type {any} */ p) => typeof p?.text === 'string' && !p.thought)
    .map((/** @type {any} */ p) => p.text)
    .join('');
}

/**
 * Turns streamGenerateContent SSE chunks into the server's stream events. The
 * stream has no explicit end event: it is complete when it ends after a
 * finishReason.
 * @param {AsyncIterable<Uint8Array>} source
 * @returns {AsyncGenerator<StreamEvent>}
 */
export async function* parseGeminiStream(source) {
  /** @type {string | null} */
  let finishReason = null;
  /** @type {Usage} */
  let usage = { inputTokens: null, outputTokens: null };
  /** @type {string | null} */
  let model = null;

  for await (const { json } of parseSSEJson(source)) {
    if (json?.error) {
      yield { type: 'error', message: firstString(json.error.message) ?? 'Gemini reported an error.' };
      return;
    }
    const blocked = firstString(json?.promptFeedback?.blockReason);
    if (blocked) {
      yield { type: 'error', message: `Gemini blocked the request (${blocked}).` };
      return;
    }
    if (typeof json?.modelVersion === 'string') model = json.modelVersion;
    if (json?.usageMetadata) usage = normalizeGeminiUsage(json.usageMetadata);
    const candidate = Array.isArray(json?.candidates) ? json.candidates[0] : undefined;
    const text = textOfCandidate(candidate);
    if (text) yield { type: 'delta', text };
    if (typeof candidate?.finishReason === 'string') finishReason = candidate.finishReason;
  }

  if (!finishReason) return; // ended early: the caller reports an incomplete stream
  const problem = finishProblem(finishReason);
  yield problem ? { type: 'error', message: problem } : { type: 'completed', usage, model };
}

/**
 * @param {GeminiSettings} settings
 * @param {{ fetch?: typeof fetch }} [deps]
 * @returns {Provider}
 */
export function createGeminiProvider(settings, deps = {}) {
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const baseUrl = trimBase(settings.baseUrl || DEFAULT_BASE_URL);
  const headers = { 'x-goog-api-key': settings.apiKey };
  /** @param {string} model @param {string} method */
  const url = (model, method) => `${baseUrl}/models/${encodeURIComponent(model)}:${method}`;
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
      maxContext: settings.maxContext ?? 1_000_000,
      local: false,
      streaming: true,
      reasoningControl: false,
      cost: 'paid',
      embeddings: true,
    },
    embeddingModel,

    async streamText(req, signal, options = {}) {
      const res = await postJson({
        url: `${url(req.model, 'streamGenerateContent')}?alt=sse`,
        headers,
        body: buildGeminiBody(req),
        signal,
        fetchImpl,
        stream: true,
      });
      if (!res.ok) throw await httpError(res, LABEL);
      if (!res.body) throw new ProviderError('Gemini returned an empty response', { upstreamStatus: res.status });
      return parseGeminiStream(tap(res.body, options.onActivity));
    },

    async json(req, signal) {
      const res = await postJson({
        url: url(req.model, 'generateContent'),
        headers,
        body: buildGeminiBody(req),
        signal,
        fetchImpl,
        stream: false,
      });
      if (!res.ok) throw await httpError(res, LABEL);
      const json = await readJson(res, LABEL);
      const blocked = firstString(json?.promptFeedback?.blockReason);
      if (blocked) throw new ProviderError(`Gemini blocked the request (${blocked}).`);
      const candidate = Array.isArray(json?.candidates) ? json.candidates[0] : undefined;
      const problem = finishProblem(typeof candidate?.finishReason === 'string' ? candidate.finishReason : null);
      if (problem) throw new ProviderError(problem);
      return {
        text: textOfCandidate(candidate),
        usage: normalizeGeminiUsage(json?.usageMetadata),
        model: typeof json?.modelVersion === 'string' ? json.modelVersion : null,
      };
    },

    async embed(texts, signal) {
      const res = await postJson({
        url: url(embeddingModel, 'batchEmbedContents'),
        headers,
        body: { requests: texts.map((text) => ({ model: `models/${embeddingModel}`, content: { parts: [{ text }] } })) },
        signal,
        fetchImpl,
        stream: false,
      });
      if (!res.ok) throw await httpError(res, LABEL);
      const json = await readJson(res, LABEL);
      const list = Array.isArray(json?.embeddings) ? json.embeddings.map((e) => e?.values) : null;
      // The batch endpoint reports no token usage.
      return { vectors: checkVectors(list, texts.length, LABEL), usage: { inputTokens: null, outputTokens: 0 } };
    },
  };
}
