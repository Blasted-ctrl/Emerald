// End-to-end through the HTTP app with a stubbed fetch: routing decisions,
// the active model reported to the app, budgets and the retry rules.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TOKEN, chatBody, post, readAppSse, startApp } from './helpers.js';
import { PNG, jsonResponse, sseData, streamResponse, stubFetch } from './stub.js';

const OLLAMA = { baseUrl: 'http://ollama.test:11434', tiers: { standard: 'llama', fast: 'llama', best: 'llama' }, maxContext: 8192, vision: false };
const ANTHROPIC = {
  apiKey: 'sk-ant-secret',
  baseUrl: 'https://anthropic.test/v1',
  tiers: { standard: 'claude-s', fast: 'claude-f', best: 'claude-b' },
  extra: ['claude-extra'],
};
const schema = { name: 'cards', schema: { type: 'object' } };

const openaiStream = (text = 'ok', usage = { input_tokens: 5, output_tokens: 6 }) =>
  streamResponse([
    sseData({ type: 'response.output_text.delta', delta: text }, { type: 'response.completed', response: { usage } }),
  ]);
const ollamaStream = () =>
  streamResponse(['{"message":{"content":"local"},"done":false}\n{"done":true,"prompt_eval_count":1,"eval_count":2}\n']);
const anthropicJson = () =>
  jsonResponse(200, { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"cards":[]}' }], usage: { input_tokens: 1, output_tokens: 1 } });

/** Routes stub calls by host. */
function byHost(/** @type {Record<string, (call: any, i: number) => Response | Promise<Response>>} */ handlers) {
  return stubFetch((call, i) => {
    const host = new URL(call.url).hostname;
    const handler = handlers[host] ?? handlers['*'];
    if (!handler) throw new Error(`unexpected call to ${host}`);
    return handler(call, i);
  });
}

/** @param {any} stub @param {Record<string, unknown>} [overrides] */
function appWith(stub, overrides = {}) {
  return startApp({ fetch: stub.fetch, providers: { ollama: OLLAMA, anthropic: ANTHROPIC }, ...overrides });
}

describe('routing through the app', () => {
  test('auto: the first configured provider answers and the start event names it', async () => {
    const stub = byHost({ '127.0.0.1': () => openaiStream() });
    const app = await appWith(stub);
    try {
      const { start, events } = await readAppSse(await post(`${app.url}/v1/chat`, chatBody()));
      assert.deepEqual(start, { type: 'start', provider: 'openai', providerLabel: 'OpenAI', model: 'model-standard', routing: 'auto' });
      assert.deepEqual(events.at(-1), { type: 'done', provider: 'openai', model: 'model-standard', usage: { inputTokens: 5, outputTokens: 6 } });
    } finally {
      await app.close();
    }
  });

  test('local-only goes to Ollama and never calls a cloud provider', async () => {
    const stub = byHost({ 'ollama.test': () => ollamaStream() });
    const app = await appWith(stub);
    try {
      const res = await post(`${app.url}/v1/chat`, chatBody({ route: { provider: 'openai', privacy: 'local-only' } }));
      const { start, events } = await readAppSse(res);
      assert.equal(start.provider, 'ollama');
      assert.equal(start.model, 'llama');
      assert.match(start.note, /Local only is on/);
      assert.deepEqual(events.map((e) => e.type), ['delta', 'done']);
      assert.deepEqual(stub.calls.map((c) => new URL(c.url).hostname), ['ollama.test']);
    } finally {
      await app.close();
    }
  });

  test('local-only without a local provider -> 503 local_only_unavailable, nothing sent', async () => {
    const stub = byHost({});
    const app = await startApp({ fetch: stub.fetch });
    try {
      const res = await post(`${app.url}/v1/chat`, chatBody({ route: { privacy: 'local-only' } }));
      assert.equal(res.status, 503);
      const body = await res.json();
      assert.equal(body.error.code, 'local_only_unavailable');
      assert.equal(stub.calls.length, 0);
    } finally {
      await app.close();
    }
  });

  test('local-only with an image and a text-only local model -> 422, nothing sent', async () => {
    const stub = byHost({});
    const app = await appWith(stub);
    try {
      const res = await post(
        `${app.url}/v1/chat`,
        chatBody({
          route: { privacy: 'local-only' },
          messages: [{ role: 'user', content: [{ type: 'image', dataUrl: PNG }] }],
        }),
      );
      assert.equal(res.status, 422);
      assert.equal((await res.json()).error.code, 'no_capable_provider');
      assert.equal(stub.calls.length, 0);
    } finally {
      await app.close();
    }
  });

  test('an image request picked for Ollama falls back to a vision provider (privacy any)', async () => {
    const stub = byHost({ '127.0.0.1': () => openaiStream() });
    const app = await appWith(stub);
    try {
      const res = await post(
        `${app.url}/v1/chat`,
        chatBody({ route: { provider: 'ollama' }, messages: [{ role: 'user', content: [{ type: 'image', dataUrl: PNG }] }] }),
      );
      const { start } = await readAppSse(res);
      assert.equal(start.provider, 'openai');
      assert.equal(start.routing, 'fallback');
      assert.match(start.note, /cannot read images/);
    } finally {
      await app.close();
    }
  });

  test('manual provider + model override on /v1/json reports provider and model', async () => {
    const stub = byHost({ 'anthropic.test': () => anthropicJson() });
    const app = await appWith(stub);
    try {
      const res = await post(
        `${app.url}/v1/json`,
        chatBody({ schema, task: 'grading', route: { provider: 'anthropic', model: 'claude-extra', privacy: 'any' } }),
      );
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), {
        data: { cards: [] },
        provider: 'anthropic',
        model: 'claude-extra',
        usage: { inputTokens: 1, outputTokens: 1 },
        routing: 'manual',
      });
      assert.equal(stub.calls[0].body.model, 'claude-extra');
      assert.equal(stub.calls[0].headers['x-api-key'], 'sk-ant-secret');
    } finally {
      await app.close();
    }
  });

  test('per-kind order routes grading elsewhere', async () => {
    const stub = byHost({ 'anthropic.test': () => anthropicJson() });
    const app = await appWith(stub, { routeOrders: { grading: ['anthropic'] } });
    try {
      const res = await post(`${app.url}/v1/json`, chatBody({ schema, task: 'grading' }));
      assert.equal((await res.json()).provider, 'anthropic');
    } finally {
      await app.close();
    }
  });

  test('bad routing fields -> 400', async () => {
    const app = await appWith(byHost({}));
    try {
      for (const extra of [{ route: { provider: 'chatgpt-plus' } }, { route: { privacy: 'offline' } }, { task: 'chat' }, { route: 'auto' }]) {
        const res = await post(`${app.url}/v1/chat`, chatBody(extra));
        assert.equal(res.status, 400, JSON.stringify(extra));
        await res.arrayBuffer();
      }
    } finally {
      await app.close();
    }
  });

  test('/health lists configured providers and capabilities but never keys or URLs', async () => {
    const app = await appWith(byHost({}));
    try {
      const res = await fetch(`${app.url}/health`, { headers: { Authorization: `Bearer ${TOKEN}` } });
      const body = await res.json();
      assert.deepEqual(body.providers.map((/** @type {any} */ p) => p.id), ['openai', 'anthropic', 'ollama']);
      const ollama = body.providers.find((/** @type {any} */ p) => p.id === 'ollama');
      assert.equal(ollama.capabilities.local, true);
      assert.equal(ollama.capabilities.vision, false);
      const text = JSON.stringify(body);
      for (const secret of ['sk-ant-secret', 'sk-test-key', 'ollama.test', 'anthropic.test']) assert.ok(!text.includes(secret), secret);
    } finally {
      await app.close();
    }
  });
});

describe('daily token budget', () => {
  test('requests over the budget get 429 budget_exceeded; local requests still work', async () => {
    const stub = byHost({
      '127.0.0.1': () => openaiStream('ok', { input_tokens: 60, output_tokens: 50 }),
      'ollama.test': () => ollamaStream(),
    });
    const app = await appWith(stub, { dailyTokenBudget: 100 });
    try {
      const first = await post(`${app.url}/v1/chat`, chatBody());
      assert.equal(first.status, 200);
      await readAppSse(first);

      const second = await post(`${app.url}/v1/chat`, chatBody());
      assert.equal(second.status, 429);
      const retryAfter = Number(second.headers.get('retry-after'));
      assert.ok(retryAfter >= 1 && retryAfter <= 86_400);
      const body = await second.json();
      assert.equal(body.error.code, 'budget_exceeded');
      assert.match(body.error.message, /110 of 100 tokens/);
      assert.equal(stub.calls.length, 1);

      const local = await post(`${app.url}/v1/chat`, chatBody({ route: { privacy: 'local-only' } }));
      assert.equal(local.status, 200);
      await readAppSse(local);

      const health = await (await fetch(`${app.url}/health`, { headers: { Authorization: `Bearer ${TOKEN}` } })).json();
      assert.equal(health.budget.dailyTokens, 100);
      assert.equal(health.budget.usedToday, 110);
    } finally {
      await app.close();
    }
  });

  test('the total persists to a file without content and resets the next day', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'emerald-budget-'));
    const file = join(dir, 'usage-budget.json');
    let now = new Date(2026, 11, 3, 10, 0, 0).getTime();
    const stub = byHost({ '127.0.0.1': () => openaiStream('SECRET-ANSWER', { input_tokens: 70, output_tokens: 40 }) });
    try {
      const app = await appWith(stub, { dailyTokenBudget: 100, budgetFile: file, now: () => now });
      const res = await post(`${app.url}/v1/chat`, chatBody({ instructions: 'SECRET-PROMPT' }));
      await readAppSse(res);
      await new Promise((r) => setTimeout(r, 20));
      await app.close();

      const saved = await readFile(file, 'utf8');
      assert.deepEqual(JSON.parse(saved), { day: '2026-12-03', tokens: 110, requests: 1 });
      assert.ok(!saved.includes('SECRET'));

      // A restarted server remembers today's total...
      const again = await appWith(stub, { dailyTokenBudget: 100, budgetFile: file, now: () => now });
      try {
        const blocked = await post(`${again.url}/v1/chat`, chatBody());
        assert.equal(blocked.status, 429);
        await blocked.arrayBuffer();
        // ...and starts over the next day.
        now += 24 * 60 * 60 * 1000;
        const allowed = await post(`${again.url}/v1/chat`, chatBody());
        assert.equal(allowed.status, 200);
        await readAppSse(allowed);
      } finally {
        await again.close();
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('loadConfig rejects a bad budget', async () => {
    const { loadConfig } = await import('../src/app.js');
    assert.throws(() => loadConfig({ EMERALD_DAILY_TOKEN_BUDGET: 'lots' }), /EMERALD_DAILY_TOKEN_BUDGET/);
    assert.equal(loadConfig({ EMERALD_DAILY_TOKEN_BUDGET: '50000' }).dailyTokenBudget, 50000);
  });
});

describe('retries', () => {
  test('one retry on a 5xx before streaming, then success', async () => {
    const stub = byHost({ '127.0.0.1': (_c, i) => (i === 0 ? jsonResponse(503, { error: { message: 'busy' } }) : openaiStream()) });
    const app = await appWith(stub);
    try {
      const res = await post(`${app.url}/v1/chat`, chatBody());
      assert.equal(res.status, 200);
      const { events } = await readAppSse(res);
      assert.equal(events.at(-1).type, 'done');
      assert.equal(stub.calls.length, 2);
    } finally {
      await app.close();
    }
  });

  test('at most one retry: two 5xx -> 502', async () => {
    const stub = byHost({ '127.0.0.1': () => jsonResponse(500, { error: { message: 'down' } }) });
    const app = await appWith(stub);
    try {
      const res = await post(`${app.url}/v1/json`, chatBody({ schema }));
      assert.equal(res.status, 502);
      assert.deepEqual(await res.json(), { error: { message: 'down', upstreamStatus: 500 } });
      assert.equal(stub.calls.length, 2);
    } finally {
      await app.close();
    }
  });

  test('client errors are not retried', async () => {
    const stub = byHost({ '127.0.0.1': () => jsonResponse(400, { error: { message: 'bad' } }) });
    const app = await appWith(stub);
    try {
      const res = await post(`${app.url}/v1/chat`, chatBody());
      assert.equal(res.status, 502);
      await res.arrayBuffer();
      assert.equal(stub.calls.length, 1);
    } finally {
      await app.close();
    }
  });

  test('a timeout is retried once, then 504', async () => {
    const stub = byHost({
      '127.0.0.1': (call) =>
        new Promise((_resolve, reject) => call.signal.addEventListener('abort', () => reject(call.signal.reason))),
    });
    const app = await appWith(stub, { upstreamTimeoutMs: 80 });
    try {
      const res = await post(`${app.url}/v1/chat`, chatBody());
      assert.equal(res.status, 504);
      await res.arrayBuffer();
      assert.equal(stub.calls.length, 2);
    } finally {
      await app.close();
    }
  });

  test('never retried after streaming began', async () => {
    const stub = byHost({
      '127.0.0.1': (call) => streamResponse([sseData({ type: 'response.output_text.delta', delta: 'partial' })], { signal: call.signal, hang: true }),
    });
    const app = await appWith(stub, { upstreamTimeoutMs: 80 });
    try {
      const { events } = await readAppSse(await post(`${app.url}/v1/chat`, chatBody()));
      assert.deepEqual(events[0], { type: 'delta', text: 'partial' });
      assert.match(events.at(-1).message, /stopped sending data/);
      assert.equal(stub.calls.length, 1);
    } finally {
      await app.close();
    }
  });

  test('an error event at the start of a stream is reported, not retried', async () => {
    const stub = byHost({
      '127.0.0.1': () => streamResponse([sseData({ type: 'response.failed', response: { error: { message: 'server_error' } } })]),
    });
    const app = await appWith(stub);
    try {
      const { events } = await readAppSse(await post(`${app.url}/v1/chat`, chatBody()));
      assert.deepEqual(events, [{ type: 'error', message: 'server_error' }]);
      assert.equal(stub.calls.length, 1);
    } finally {
      await app.close();
    }
  });
});
