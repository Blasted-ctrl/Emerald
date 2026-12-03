// POST /v1/embed: embeddings for source search, through the HTTP app with a
// stubbed fetch, plus the pure routing rule and the per-provider adapters.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { TOKEN, post, startApp } from './helpers.js';
import { jsonResponse, stubFetch } from './stub.js';
import { routeEmbedding } from '../src/routing.js';
import { createGeminiProvider } from '../src/providers/gemini.js';
import { createOllamaProvider } from '../src/providers/ollama.js';
import { createOpenAIProvider } from '../src/providers/openai.js';

const OLLAMA = {
  baseUrl: 'http://ollama.test:11434',
  tiers: { standard: 'llama', fast: 'llama', best: 'llama' },
  maxContext: 8192,
  vision: false,
  embeddingModel: 'nomic-embed-text',
};

/** Routes stub calls by host. */
function byHost(/** @type {Record<string, (call: any) => Response>} */ handlers) {
  return stubFetch((call) => {
    const host = new URL(call.url).hostname;
    const handler = handlers[host];
    if (!handler) throw new Error(`unexpected call to ${host}`);
    return handler(call);
  });
}

const openaiEmbeddings = (/** @type {any} */ call) =>
  jsonResponse(200, {
    model: 'text-embedding-3-small',
    // Deliberately out of order: the adapter sorts by index.
    data: call.body.input.map((/** @type {string} */ _t, /** @type {number} */ i) => ({ index: i, embedding: [i, 1, 0] })).reverse(),
    usage: { prompt_tokens: 7, total_tokens: 7 },
  });

describe('POST /v1/embed', () => {
  test('returns one vector per text with the provider and model', async () => {
    const stub = byHost({ '127.0.0.1': openaiEmbeddings });
    const app = await startApp({ fetch: stub.fetch });
    try {
      const res = await post(`${app.url}/v1/embed`, { texts: ['alpha', 'beta'] });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.deepEqual(body.vectors, [
        [0, 1, 0],
        [1, 1, 0],
      ]);
      assert.equal(body.dims, 3);
      assert.equal(body.provider, 'openai');
      assert.equal(body.model, 'text-embedding-3-small');
      assert.deepEqual(body.usage, { inputTokens: 7, outputTokens: 0 });
      assert.equal(stub.calls[0].url.endsWith('/embeddings'), true);
      assert.deepEqual(stub.calls[0].body.input, ['alpha', 'beta']);
    } finally {
      await app.close();
    }
  });

  test('needs the access token', async () => {
    const app = await startApp({ fetch: byHost({}).fetch });
    try {
      const res = await post(`${app.url}/v1/embed`, { texts: ['x'] }, { token: null });
      assert.equal(res.status, 401);
      await res.arrayBuffer();
    } finally {
      await app.close();
    }
  });

  test('local-only uses only the local embedding model', async () => {
    const stub = byHost({ 'ollama.test': (call) => jsonResponse(200, { embeddings: call.body.input.map(() => [0.5, 0.5]), prompt_eval_count: 3 }) });
    const app = await startApp({ fetch: stub.fetch, providers: { ollama: OLLAMA } });
    try {
      const res = await post(`${app.url}/v1/embed`, { texts: ['private note'], route: { provider: 'openai', privacy: 'local-only' } });
      const body = await res.json();
      assert.equal(body.provider, 'ollama');
      assert.equal(body.model, 'nomic-embed-text');
      assert.deepEqual(stub.calls.map((c) => new URL(c.url).hostname), ['ollama.test']);
      assert.equal(stub.calls[0].url, 'http://ollama.test:11434/api/embed');
    } finally {
      await app.close();
    }
  });

  test('local-only without a local embedding model -> 503, nothing sent', async () => {
    const stub = byHost({});
    const app = await startApp({ fetch: stub.fetch, providers: { ollama: { ...OLLAMA, embeddingModel: '' } } });
    try {
      const res = await post(`${app.url}/v1/embed`, { texts: ['x'], route: { privacy: 'local-only' } });
      assert.equal(res.status, 503);
      assert.equal((await res.json()).error.code, 'local_only_unavailable');
      assert.equal(stub.calls.length, 0);
    } finally {
      await app.close();
    }
  });

  test('rejects bad bodies with 400', async () => {
    const app = await startApp({ fetch: byHost({}).fetch });
    try {
      for (const body of [{}, { texts: [] }, { texts: [''] }, { texts: [42] }, { texts: ['x'.repeat(8001)] }, { texts: Array(97).fill('x') }]) {
        const res = await post(`${app.url}/v1/embed`, body);
        assert.equal(res.status, 400, JSON.stringify(body).slice(0, 60));
        await res.arrayBuffer();
      }
    } finally {
      await app.close();
    }
  });

  test('counts cloud usage against the daily budget', async () => {
    const stub = byHost({ '127.0.0.1': openaiEmbeddings });
    const app = await startApp({ fetch: stub.fetch, dailyTokenBudget: 5, budgetFile: null });
    try {
      const first = await post(`${app.url}/v1/embed`, { texts: ['a'] });
      assert.equal(first.status, 200);
      await first.arrayBuffer();
      const second = await post(`${app.url}/v1/embed`, { texts: ['b'] });
      assert.equal(second.status, 429);
      assert.equal((await second.json()).error.code, 'budget_exceeded');
    } finally {
      await app.close();
    }
  });

  test('a provider returning the wrong number of vectors is a 502', async () => {
    const stub = byHost({ '127.0.0.1': () => jsonResponse(200, { data: [{ index: 0, embedding: [1] }] }) });
    const app = await startApp({ fetch: stub.fetch });
    try {
      const res = await post(`${app.url}/v1/embed`, { texts: ['a', 'b'] });
      assert.equal(res.status, 502);
      assert.match((await res.json()).error.message, /1 embeddings for 2 texts/);
    } finally {
      await app.close();
    }
  });
});

describe('routeEmbedding', () => {
  const p = (/** @type {string} */ id, /** @type {{ local?: boolean, embeddings?: boolean }} */ caps, embeddingModel = `${id}-embed`) => ({
    id,
    label: id,
    tiers: { standard: 's', fast: 'f', best: 'b' },
    models: [],
    embeddingModel,
    capabilities: {
      vision: true,
      structuredOutput: true,
      maxContext: 1000,
      local: !!caps.local,
      streaming: true,
      reasoningControl: false,
      cost: /** @type {'paid'} */ ('paid'),
      embeddings: !!caps.embeddings,
    },
  });

  test('skips providers without embeddings and honours a capable manual choice', () => {
    const list = [p('anthropic', {}), p('openai', { embeddings: true }), p('gemini', { embeddings: true })];
    const auto = routeEmbedding({ provider: 'auto', privacy: 'any' }, list);
    assert.equal(auto.ok && auto.provider, 'openai');
    const manual = routeEmbedding({ provider: 'gemini', privacy: 'any' }, list);
    assert.equal(manual.ok && manual.provider, 'gemini');
    const fallback = routeEmbedding({ provider: 'anthropic', privacy: 'any' }, list);
    assert.ok(fallback.ok);
    assert.equal(fallback.how, 'fallback');
  });

  test('never falls back to the cloud with local-only', () => {
    const r = routeEmbedding({ provider: 'auto', privacy: 'local-only' }, [p('openai', { embeddings: true }), p('ollama', { local: true })]);
    assert.equal(r.ok, false);
    assert.equal(!r.ok && r.code, 'local_only_unavailable');
  });
});

describe('embedding adapters', () => {
  const signal = new AbortController().signal;

  test('Gemini uses batchEmbedContents with the key header', async () => {
    const stub = stubFetch(() => jsonResponse(200, { embeddings: [{ values: [1, 2] }, { values: [3, 4] }] }));
    const g = createGeminiProvider({ apiKey: 'g-key', baseUrl: 'https://gemini.test/v1beta', tiers: { standard: 's', fast: 'f', best: 'b' } }, { fetch: stub.fetch });
    const out = await /** @type {any} */ (g).embed(['a', 'b'], signal);
    assert.deepEqual(out.vectors, [
      [1, 2],
      [3, 4],
    ]);
    assert.equal(stub.calls[0].url, 'https://gemini.test/v1beta/models/gemini-embedding-001:batchEmbedContents');
    assert.equal(stub.calls[0].headers['x-goog-api-key'], 'g-key');
    assert.deepEqual(stub.calls[0].body.requests[1], { model: 'models/gemini-embedding-001', content: { parts: [{ text: 'b' }] } });
  });

  test('Ollama reports no embeddings without OLLAMA_EMBEDDING_MODEL', () => {
    const o = createOllamaProvider({ ...OLLAMA, embeddingModel: '' });
    assert.equal(o.capabilities.embeddings, false);
  });

  test('OpenAI rejects malformed vectors', async () => {
    const stub = stubFetch(() => jsonResponse(200, { data: [{ index: 0, embedding: ['x'] }] }));
    const o = createOpenAIProvider({ apiKey: 'k', baseUrl: 'https://openai.test/v1', tiers: { standard: 's', fast: 'f', best: 'b' } }, { fetch: stub.fetch });
    await assert.rejects(/** @type {any} */ (o).embed(['a'], signal), /malformed/);
  });
});

void TOKEN;
