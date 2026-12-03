// Provider adapters against a stubbed fetch: request mapping, stream parsing,
// JSON mode, errors and cancellation. No real provider is ever called.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ProviderError, parseNdjson, readUpstreamError } from '../src/providers/shared.js';
import { createOpenAIProvider } from '../src/providers/openai.js';
import { createAnthropicProvider, readSettings as readAnthropic } from '../src/providers/anthropic.js';
import { createGeminiProvider, readSettings as readGemini } from '../src/providers/gemini.js';
import { createOpenRouterProvider, readSettings as readOpenRouter } from '../src/providers/openrouter.js';
import { createOllamaProvider, readSettings as readOllama } from '../src/providers/ollama.js';
import { PROVIDER_IDS, createProviders, parseOrder, readProviderSettings } from '../src/providers/index.js';
import { PNG, collect, jsonResponse, richRequest, sseData, streamResponse, stubFetch } from './stub.js';
import { chunksOf } from './helpers.js';

const TIERS = { standard: 's', fast: 'f', best: 'b' };
const schema = { name: 'cards', schema: { type: 'object', properties: { cards: { type: 'array' } }, required: ['cards'] } };

/** Expects `promise` to reject with a ProviderError matching `message`. */
async function rejectsWith(promise, message, extra = {}) {
  await assert.rejects(promise, (err) => {
    assert.ok(err instanceof ProviderError, `expected ProviderError, got ${err}`);
    assert.match(err.message, message);
    for (const [k, v] of Object.entries(extra)) assert.equal(/** @type {any} */ (err)[k], v, k);
    return true;
  });
}

/**
 * Shared checks every adapter must pass: HTTP errors become ProviderErrors
 * (5xx transient, 4xx not), and aborting mid-stream stops the iteration.
 * @param {string} name
 * @param {(fetchImpl: typeof fetch) => import('../src/providers/shared.js').Provider} make
 * @param {string[]} firstChunk a stream prefix that yields one delta "Hi"
 */
function commonBehaviour(name, make, firstChunk) {
  describe(`${name}: common behaviour`, () => {
    test('HTTP 4xx -> non-transient ProviderError with the upstream message', async () => {
      const { fetch } = stubFetch(() => jsonResponse(400, { error: { message: 'bad model' } }));
      await rejectsWith(make(fetch).streamText(richRequest(), new AbortController().signal), /bad model/, {
        upstreamStatus: 400,
        transient: false,
      });
      await rejectsWith(make(fetch).json({ ...richRequest(), schema }, new AbortController().signal), /bad model/);
    });

    test('HTTP 5xx -> transient ProviderError', async () => {
      const { fetch } = stubFetch(() => new Response('overloaded', { status: 503 }));
      await rejectsWith(make(fetch).streamText(richRequest(), new AbortController().signal), /HTTP 503: overloaded/, {
        transient: true,
      });
    });

    test('aborting mid-stream ends the iteration with an abort', async () => {
      const controller = new AbortController();
      const { fetch } = stubFetch((call) => streamResponse(firstChunk, { signal: call.signal, hang: true }));
      const events = await make(fetch).streamText(richRequest(), controller.signal);
      const iterator = events[Symbol.asyncIterator]();
      const first = await iterator.next();
      assert.deepEqual(first.value, { type: 'delta', text: 'Hi' });
      const pending = iterator.next();
      controller.abort();
      await assert.rejects(pending, (err) => /** @type {any} */ (err).name === 'AbortError');
    });

    test('network failure propagates as the fetch error (mapped by the app)', async () => {
      const fetch = /** @type {typeof globalThis.fetch} */ (async () => {
        throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } });
      });
      await assert.rejects(make(fetch).streamText(richRequest(), new AbortController().signal), /fetch failed/);
    });
  });
}

describe('shared helpers', () => {
  test('readUpstreamError understands every provider error shape', async () => {
    assert.equal(await readUpstreamError(jsonResponse(400, { error: { message: 'a' } }), 'X'), 'a');
    assert.equal(await readUpstreamError(jsonResponse(400, { type: 'error', error: { type: 'x', message: 'b' } }), 'X'), 'b');
    assert.equal(await readUpstreamError(jsonResponse(404, { error: "model 'q' not found" }), 'X'), "model 'q' not found");
    assert.equal(await readUpstreamError(jsonResponse(400, [{ error: { message: 'c' } }]), 'X'), 'c');
    assert.equal(await readUpstreamError(new Response('<html/>', { status: 500 }), 'Gemini'), 'Gemini returned HTTP 500');
  });

  test('parseNdjson handles split lines and skips junk', async () => {
    const out = await collect(parseNdjson(chunksOf(['{"a":', '1}\n\nnot json\n{"b":2}'])));
    assert.deepEqual(out, [{ a: 1 }, { b: 2 }]);
  });
});

// ---------------------------------------------------------------- OpenAI

const openai = (/** @type {typeof fetch} */ fetch) =>
  createOpenAIProvider({ apiKey: 'sk-o', baseUrl: 'https://o.test/v1/', tiers: TIERS }, { fetch });

commonBehaviour('openai', openai, [sseData({ type: 'response.output_text.delta', delta: 'Hi' })]);

describe('openai adapter', () => {
  test('streams via /responses with the key in the Authorization header', async () => {
    const { fetch, calls } = stubFetch(() =>
      streamResponse([
        sseData(
          { type: 'response.output_text.delta', delta: 'Hel' },
          { type: 'response.output_text.delta', delta: 'lo' },
          { type: 'response.completed', response: { model: 'gpt-x', usage: { input_tokens: 3, output_tokens: 2 } } },
        ),
      ]),
    );
    const events = await collect(await openai(fetch).streamText(richRequest(), new AbortController().signal));
    assert.deepEqual(events, [
      { type: 'delta', text: 'Hel' },
      { type: 'delta', text: 'lo' },
      { type: 'completed', usage: { inputTokens: 3, outputTokens: 2 }, model: 'gpt-x' },
    ]);
    assert.equal(calls[0].url, 'https://o.test/v1/responses');
    assert.equal(calls[0].headers.Authorization, 'Bearer sk-o');
    assert.equal(calls[0].body.store, false);
  });
});

// ---------------------------------------------------------------- Anthropic

const anthropic = (/** @type {typeof fetch} */ fetch) =>
  createAnthropicProvider({ apiKey: 'sk-ant', baseUrl: 'https://a.test/v1', tiers: TIERS, apiVersion: '2026-10-21' }, { fetch });

commonBehaviour('anthropic', anthropic, [
  sseData({ __event: 'content_block_delta', type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hi' } }),
]);

describe('anthropic adapter', () => {
  test('maps messages, images, system and effort; streams text and usage', async () => {
    const { fetch, calls } = stubFetch(() =>
      streamResponse([
        sseData(
          { __event: 'message_start', type: 'message_start', message: { model: 'claude-x', usage: { input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 1 } } },
          { __event: 'content_block_start', type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
          { __event: 'ping', type: 'ping' },
          { __event: 'content_block_delta', type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'hmm' } },
          { __event: 'content_block_delta', type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'A ' } },
          { __event: 'content_block_delta', type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'graph 🌿' } },
          { __event: 'content_block_stop', type: 'content_block_stop', index: 0 },
          { __event: 'message_delta', type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 12 } },
          { __event: 'message_stop', type: 'message_stop' },
        ),
      ]),
    );
    const events = await collect(
      await anthropic(fetch).streamText(richRequest({ reasoning: 'high' }), new AbortController().signal),
    );
    assert.deepEqual(events, [
      { type: 'delta', text: 'A ' },
      { type: 'delta', text: 'graph 🌿' },
      { type: 'completed', usage: { inputTokens: 15, outputTokens: 12 }, model: 'claude-x' },
    ]);
    const call = calls[0];
    assert.equal(call.url, 'https://a.test/v1/messages');
    assert.equal(call.headers['x-api-key'], 'sk-ant');
    assert.equal(call.headers['anthropic-version'], '2026-10-21');
    assert.equal(call.body.stream, true);
    assert.equal(call.body.system, 'Be a tutor.');
    assert.deepEqual(call.body.output_config, { effort: 'high' });
    assert.equal(typeof call.body.max_tokens, 'number');
    assert.deepEqual(call.body.messages[0].content[1], {
      type: 'image',
      source: { type: 'base64', media_type: 'image/png', data: PNG.split(',')[1] },
    });
    assert.deepEqual(call.body.messages[1], { role: 'assistant', content: [{ type: 'text', text: 'A graph.' }] });
  });

  test('stream error event, refusal and max_tokens become errors', async () => {
    const cases = [
      [[{ __event: 'error', type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }], 'Overloaded'],
      [[{ type: 'message_delta', delta: { stop_reason: 'refusal' } }, { type: 'message_stop' }], /declined/],
      [[{ type: 'message_delta', delta: { stop_reason: 'max_tokens' } }, { type: 'message_stop' }], /incomplete \(max_tokens\)/],
    ];
    for (const [events, message] of cases) {
      const { fetch } = stubFetch(() => streamResponse([sseData(...events)]));
      const out = await collect(await anthropic(fetch).streamText(richRequest(), new AbortController().signal));
      assert.equal(out.at(-1).type, 'error');
      assert.match(out.at(-1).message, message instanceof RegExp ? message : new RegExp(message));
    }
  });

  test('a stream without message_stop yields no completion', async () => {
    const { fetch } = stubFetch(() =>
      streamResponse([sseData({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'cut' } })]),
    );
    const out = await collect(await anthropic(fetch).streamText(richRequest(), new AbortController().signal));
    assert.deepEqual(out, [{ type: 'delta', text: 'cut' }]);
  });

  test('JSON mode sends output_config.format and reads text blocks', async () => {
    const { fetch, calls } = stubFetch(() =>
      jsonResponse(200, {
        model: 'claude-x',
        stop_reason: 'end_turn',
        content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"cards":' }, { type: 'text', text: '[]}' }],
        usage: { input_tokens: 7, output_tokens: 3 },
      }),
    );
    const result = await anthropic(fetch).json({ ...richRequest(), schema }, new AbortController().signal);
    assert.deepEqual(result, { text: '{"cards":[]}', usage: { inputTokens: 7, outputTokens: 3 }, model: 'claude-x' });
    assert.deepEqual(calls[0].body.output_config, { format: { type: 'json_schema', schema: schema.schema } });
    assert.equal('stream' in calls[0].body, false);
    assert.equal('tool_choice' in calls[0].body, false);
  });

  test('JSON refusal -> ProviderError', async () => {
    const { fetch } = stubFetch(() => jsonResponse(200, { stop_reason: 'refusal', content: [] }));
    await rejectsWith(anthropic(fetch).json({ ...richRequest(), schema }, new AbortController().signal), /declined/);
  });

  test('settings come from env with defaults', () => {
    const s = readAnthropic({ ANTHROPIC_API_KEY: ' k ', ANTHROPIC_MODEL_FAST: 'h', ANTHROPIC_MODELS: 'x, y' });
    assert.equal(s.apiKey, 'k');
    assert.equal(s.tiers.fast, 'h');
    assert.equal(s.tiers.standard, 'claude-sonnet-5-5');
    assert.deepEqual(s.extra, ['x', 'y']);
  });
});

// ---------------------------------------------------------------- Gemini

const gemini = (/** @type {typeof fetch} */ fetch) =>
  createGeminiProvider({ apiKey: 'g-key', baseUrl: 'https://g.test/v1beta', tiers: TIERS }, { fetch });

commonBehaviour('gemini', gemini, [sseData({ candidates: [{ content: { parts: [{ text: 'Hi' }] } }] })]);

describe('gemini adapter', () => {
  test('streams via streamGenerateContent?alt=sse, skips thoughts, completes on finishReason', async () => {
    const { fetch, calls } = stubFetch(() =>
      streamResponse([
        sseData(
          { candidates: [{ content: { role: 'model', parts: [{ text: 'plan', thought: true }] } }] },
          { candidates: [{ content: { role: 'model', parts: [{ text: 'Hel' }] } }], modelVersion: 'gemini-x' },
          {
            candidates: [{ content: { parts: [{ text: 'lo' }] }, finishReason: 'STOP' }],
            usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 4, thoughtsTokenCount: 2 },
          },
        ),
      ]),
    );
    const out = await collect(await gemini(fetch).streamText(richRequest({ model: 'gemini-x' }), new AbortController().signal));
    assert.deepEqual(out, [
      { type: 'delta', text: 'Hel' },
      { type: 'delta', text: 'lo' },
      { type: 'completed', usage: { inputTokens: 9, outputTokens: 6 }, model: 'gemini-x' },
    ]);
    const call = calls[0];
    assert.equal(call.url, 'https://g.test/v1beta/models/gemini-x:streamGenerateContent?alt=sse');
    assert.equal(call.headers['x-goog-api-key'], 'g-key');
    assert.ok(!call.url.includes('g-key'), 'the key never goes in the URL');
    assert.deepEqual(call.body.systemInstruction, { parts: [{ text: 'Be a tutor.' }] });
    assert.deepEqual(call.body.contents[0].parts[1], { inlineData: { mimeType: 'image/png', data: PNG.split(',')[1] } });
    assert.equal(call.body.contents[1].role, 'model');
  });

  test('safety stop, blocked prompt, error chunk and missing finishReason', async () => {
    const run = async (/** @type {any[]} */ chunks) => {
      const { fetch } = stubFetch(() => streamResponse([sseData(...chunks)]));
      return collect(await gemini(fetch).streamText(richRequest(), new AbortController().signal));
    };
    assert.match((await run([{ candidates: [{ finishReason: 'SAFETY' }] }])).at(-1).message, /SAFETY/);
    assert.match((await run([{ promptFeedback: { blockReason: 'OTHER' } }])).at(-1).message, /blocked the request \(OTHER\)/);
    assert.match((await run([{ error: { code: 500, message: 'Internal' } }])).at(-1).message, /Internal/);
    assert.deepEqual(await run([{ candidates: [{ content: { parts: [{ text: 'x' }] } }] }]), [{ type: 'delta', text: 'x' }]);
  });

  test('JSON mode uses generateContent with responseJsonSchema', async () => {
    const { fetch, calls } = stubFetch(() =>
      jsonResponse(200, {
        candidates: [{ content: { parts: [{ text: '{"cards":[1]}' }] }, finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2 },
      }),
    );
    const result = await gemini(fetch).json({ ...richRequest({ model: 'gm' }), schema }, new AbortController().signal);
    assert.deepEqual(result, { text: '{"cards":[1]}', usage: { inputTokens: 5, outputTokens: 2 }, model: null });
    assert.equal(calls[0].url, 'https://g.test/v1beta/models/gm:generateContent');
    assert.deepEqual(calls[0].body.generationConfig, { responseMimeType: 'application/json', responseJsonSchema: schema.schema });
  });

  test('JSON MAX_TOKENS -> ProviderError', async () => {
    const { fetch } = stubFetch(() => jsonResponse(200, { candidates: [{ finishReason: 'MAX_TOKENS' }] }));
    await rejectsWith(gemini(fetch).json({ ...richRequest(), schema }, new AbortController().signal), /MAX_TOKENS/);
  });

  test('settings', () => {
    assert.equal(readGemini({}).apiKey, '');
    assert.equal(readGemini({ GEMINI_API_KEY: 'k' }).apiKey, 'k');
  });
});

// ---------------------------------------------------------------- OpenRouter

const openrouter = (/** @type {typeof fetch} */ fetch) =>
  createOpenRouterProvider({ apiKey: 'or-key', baseUrl: 'https://r.test/api/v1', tiers: TIERS, vision: true }, { fetch });

commonBehaviour('openrouter', openrouter, [sseData({ choices: [{ delta: { content: 'Hi' } }] })]);

describe('openrouter adapter', () => {
  test('chat completions stream with [DONE], comments and trailing usage', async () => {
    const { fetch, calls } = stubFetch(() =>
      streamResponse([
        ': OPENROUTER PROCESSING\n\n',
        sseData(
          { model: 'vendor/model', choices: [{ delta: { role: 'assistant', content: 'Hel' } }] },
          { choices: [{ delta: { content: 'lo' }, finish_reason: 'stop' }] },
          { choices: [], usage: { prompt_tokens: 8, completion_tokens: 2 } },
        ),
        'data: [DONE]\n\n',
      ]),
    );
    const out = await collect(await openrouter(fetch).streamText(richRequest({ reasoning: 'low' }), new AbortController().signal));
    assert.deepEqual(out, [
      { type: 'delta', text: 'Hel' },
      { type: 'delta', text: 'lo' },
      { type: 'completed', usage: { inputTokens: 8, outputTokens: 2 }, model: 'vendor/model' },
    ]);
    const call = calls[0];
    assert.equal(call.url, 'https://r.test/api/v1/chat/completions');
    assert.equal(call.headers.Authorization, 'Bearer or-key');
    assert.deepEqual(call.body.provider, { data_collection: 'deny' });
    assert.deepEqual(call.body.reasoning, { effort: 'low' });
    assert.deepEqual(call.body.messages[0], { role: 'system', content: 'Be a tutor.' });
    assert.deepEqual(call.body.messages[1].content[1], { type: 'image_url', image_url: { url: PNG } });
    assert.deepEqual(call.body.messages[2], { role: 'assistant', content: 'A graph.' });
  });

  test('mid-stream error and length finish', async () => {
    const run = async (/** @type {any[]} */ chunks) => {
      const { fetch } = stubFetch(() => streamResponse([sseData(...chunks)]));
      return collect(await openrouter(fetch).streamText(richRequest(), new AbortController().signal));
    };
    assert.match((await run([{ error: { code: 502, message: 'Provider down' }, choices: [{ finish_reason: 'error' }] }])).at(-1).message, /Provider down/);
    assert.match((await run([{ choices: [{ delta: { content: 'x' }, finish_reason: 'length' }] }])).at(-1).message, /incomplete/);
  });

  test('JSON mode sends a strict json_schema response format and requires the parameter', async () => {
    const { fetch, calls } = stubFetch(() =>
      jsonResponse(200, {
        model: 'vendor/model',
        choices: [{ message: { content: '{"cards":[]}' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 4, completion_tokens: 3 },
      }),
    );
    const result = await openrouter(fetch).json({ ...richRequest(), schema }, new AbortController().signal);
    assert.deepEqual(result, { text: '{"cards":[]}', usage: { inputTokens: 4, outputTokens: 3 }, model: 'vendor/model' });
    assert.deepEqual(calls[0].body.response_format, {
      type: 'json_schema',
      json_schema: { name: 'cards', strict: true, schema: schema.schema },
    });
    assert.deepEqual(calls[0].body.provider, { data_collection: 'deny', require_parameters: true });
  });

  test('JSON refusal and error body', async () => {
    let { fetch } = stubFetch(() => jsonResponse(200, { choices: [{ message: { content: null, refusal: 'No.' } }] }));
    await rejectsWith(openrouter(fetch).json({ ...richRequest(), schema }, new AbortController().signal), /refused to answer: No\./);
    ({ fetch } = stubFetch(() => jsonResponse(200, { error: { message: 'No endpoints found' } })));
    await rejectsWith(openrouter(fetch).json({ ...richRequest(), schema }, new AbortController().signal), /No endpoints found/);
  });

  test('settings: vision can be turned off', () => {
    assert.equal(readOpenRouter({}).vision, true);
    assert.equal(readOpenRouter({ OPENROUTER_VISION: 'false' }).vision, false);
  });
});

// ---------------------------------------------------------------- Ollama

const ollama = (/** @type {typeof fetch} */ fetch, vision = true) =>
  createOllamaProvider({ baseUrl: 'http://127.0.0.1:11434', tiers: TIERS, maxContext: 16384, vision }, { fetch });

commonBehaviour('ollama', (f) => ollama(f), [JSON.stringify({ message: { role: 'assistant', content: 'Hi' }, done: false }) + '\n']);

describe('ollama adapter', () => {
  test('streams NDJSON from /api/chat with images and num_ctx, no auth header', async () => {
    const { fetch, calls } = stubFetch(() =>
      streamResponse(
        [
          '{"model":"llama","message":{"role":"assistant","content":"Hel"},"done":false}\n{"model":"llama","mess',
          'age":{"role":"assistant","content":"lo"},"done":false}\n',
          '{"model":"llama","message":{"role":"assistant","content":""},"done":true,"done_reason":"stop","prompt_eval_count":20,"eval_count":5}\n',
        ],
        { contentType: 'application/x-ndjson' },
      ),
    );
    const out = await collect(await ollama(fetch).streamText(richRequest(), new AbortController().signal));
    assert.deepEqual(out, [
      { type: 'delta', text: 'Hel' },
      { type: 'delta', text: 'lo' },
      { type: 'completed', usage: { inputTokens: 20, outputTokens: 5 }, model: 'llama' },
    ]);
    const call = calls[0];
    assert.equal(call.url, 'http://127.0.0.1:11434/api/chat');
    assert.equal(call.headers.Authorization, undefined);
    assert.deepEqual(call.body.options, { num_ctx: 16384 });
    assert.deepEqual(call.body.messages[0], { role: 'system', content: 'Be a tutor.' });
    assert.deepEqual(call.body.messages[1], { role: 'user', content: 'What is this?', images: [PNG.split(',')[1]] });
  });

  test('error lines and length stop', async () => {
    const run = async (/** @type {string} */ text) => {
      const { fetch } = stubFetch(() => streamResponse([text]));
      return collect(await ollama(fetch).streamText(richRequest(), new AbortController().signal));
    };
    assert.match((await run('{"error":"model requires more system memory"}\n')).at(-1).message, /more system memory/);
    assert.match((await run('{"done":true,"done_reason":"length"}\n')).at(-1).message, /incomplete/);
  });

  test('JSON mode passes the schema as format', async () => {
    const { fetch, calls } = stubFetch(() =>
      jsonResponse(200, { model: 'llama', message: { content: '{"cards":[]}' }, done: true, prompt_eval_count: 3, eval_count: 4 }),
    );
    const result = await ollama(fetch).json({ ...richRequest(), schema }, new AbortController().signal);
    assert.deepEqual(result, { text: '{"cards":[]}', usage: { inputTokens: 3, outputTokens: 4 }, model: 'llama' });
    assert.deepEqual(calls[0].body.format, schema.schema);
    assert.equal(calls[0].body.stream, false);
  });

  test('a missing model -> ProviderError with Ollama’s message', async () => {
    const { fetch } = stubFetch(() => jsonResponse(404, { error: "model 'llama9' not found" }));
    await rejectsWith(ollama(fetch).json({ ...richRequest(), schema }, new AbortController().signal), /llama9/);
  });

  test('settings: only configured with OLLAMA_BASE_URL; local, no vision by default', () => {
    assert.equal(readOllama({}).baseUrl, '');
    const s = readOllama({ OLLAMA_BASE_URL: 'http://pc:11434/api/', OLLAMA_MODEL: 'qwen' });
    assert.equal(s.baseUrl, 'http://pc:11434');
    assert.deepEqual(s.tiers, { standard: 'qwen', fast: 'qwen', best: 'qwen' });
    assert.equal(s.vision, false);
    const p = createOllamaProvider(s);
    assert.equal(p.capabilities.local, true);
    assert.equal(p.capabilities.vision, false);
  });
});

// ---------------------------------------------------------------- registry

describe('provider registry', () => {
  test('only providers with credentials (or an Ollama URL) are configured', () => {
    const settings = readProviderSettings({ ANTHROPIC_API_KEY: 'a', OLLAMA_BASE_URL: 'http://x:11434' });
    const all = createProviders({ openai: { apiKey: '', baseUrl: 'http://o', tiers: TIERS }, settings, order: PROVIDER_IDS });
    assert.deepEqual(all.map((p) => p.id), [...PROVIDER_IDS]);
    assert.deepEqual(all.filter((p) => p.configured).map((p) => p.id), ['anthropic', 'ollama']);
  });

  test('parseOrder validates ids and appends the rest', () => {
    assert.deepEqual(parseOrder('ollama, anthropic', 'X'), ['ollama', 'anthropic', 'openai', 'gemini', 'openrouter']);
    assert.equal(parseOrder('', 'X'), undefined);
    assert.throws(() => parseOrder('openai,claude.ai', 'EMERALD_PROVIDER_ORDER'), /EMERALD_PROVIDER_ORDER contains "claude.ai"/);
  });
});
