import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, loadConfig, DEFAULT_MODELS } from '../src/app.js';
import { MODELS, TOKEN, chatBody, post, readAppSse, sse, startApp, startFakeUpstream, startSse } from './helpers.js';

describe('GET /health', () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let app;
  before(async () => {
    app = await startApp();
  });
  after(() => app.close());

  test('works without a token and hides models', async () => {
    const res = await fetch(`${app.url}/health`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true, configured: true });
  });

  test('includes models, providers and budget with a valid token', async () => {
    const res = await fetch(`${app.url}/health`, { headers: { Authorization: `Bearer ${TOKEN}` } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body, {
      ok: true,
      configured: true,
      models: MODELS,
      providers: [
        {
          id: 'openai',
          label: 'OpenAI',
          tiers: MODELS,
          models: ['model-fast', 'model-standard', 'model-best'],
          capabilities: {
            vision: true,
            structuredOutput: true,
            maxContext: 400_000,
            local: false,
            streaming: true,
            reasoningControl: true,
            cost: 'paid',
            embeddings: true,
          },
        },
      ],
      budget: null,
    });
    assert.ok(!JSON.stringify(body).includes('sk-test-key'));
  });

  test('a wrong token is not an error but hides models', async () => {
    const res = await fetch(`${app.url}/health`, { headers: { Authorization: 'Bearer nope' } });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true, configured: true });
  });

  test('ignores a query string', async () => {
    const res = await fetch(`${app.url}/health?x=1`);
    assert.equal(res.status, 200);
  });

  test('reports configured: false when OPENAI_API_KEY is missing', async () => {
    const unconfigured = await startApp({ openaiApiKey: '' });
    try {
      const res = await fetch(`${unconfigured.url}/health`);
      assert.deepEqual(await res.json(), { ok: true, configured: false });
    } finally {
      await unconfigured.close();
    }
  });
});

describe('routing', () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let app;
  before(async () => {
    app = await startApp();
  });
  after(() => app.close());

  for (const [method, path] of [
    ['GET', '/'],
    ['GET', '/v1/chat'],
    ['POST', '/health'],
    ['POST', '/v1/other'],
    ['DELETE', '/v1/json'],
  ]) {
    test(`${method} ${path} -> 404`, async () => {
      const res = await fetch(`${app.url}${path}`, { method });
      assert.equal(res.status, 404);
      assert.deepEqual(await res.json(), { error: { message: 'Not found' } });
    });
  }
});

describe('authentication', () => {
  /** @type {Awaited<ReturnType<typeof startFakeUpstream>>} */
  let upstream;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let app;
  before(async () => {
    upstream = await startFakeUpstream((req, res) => {
      startSse(res);
      res.end(sse([{ type: 'response.completed', response: { usage: { input_tokens: 1, output_tokens: 1 } } }]));
    });
    app = await startApp({ openaiBaseUrl: upstream.baseUrl });
  });
  after(async () => {
    await app.close();
    await upstream.close();
  });

  for (const path of ['/v1/chat', '/v1/json']) {
    test(`${path}: missing token -> 401`, async () => {
      const res = await post(`${app.url}${path}`, chatBody(), { token: null });
      assert.equal(res.status, 401);
      assert.equal(res.headers.get('www-authenticate'), 'Bearer');
      assert.deepEqual(await res.json(), { error: { message: 'Missing access token' } });
    });

    test(`${path}: wrong token -> 401`, async () => {
      const res = await post(`${app.url}${path}`, chatBody(), { token: 'wrong-token' });
      assert.equal(res.status, 401);
      assert.deepEqual(await res.json(), { error: { message: 'Invalid access token' } });
    });

    test(`${path}: token with a different length but same prefix -> 401`, async () => {
      const res = await post(`${app.url}${path}`, chatBody(), { token: `${TOKEN}x` });
      assert.equal(res.status, 401);
    });
  }

  test('non-Bearer scheme -> 401', async () => {
    const res = await fetch(`${app.url}/v1/chat`, {
      method: 'POST',
      headers: { Authorization: `Basic ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(chatBody()),
    });
    assert.equal(res.status, 401);
  });

  test('correct token -> 200 and the key never reaches the client', async () => {
    const before = upstream.requests.length;
    const res = await post(`${app.url}/v1/chat`, chatBody());
    assert.equal(res.status, 200);
    const { text, events } = await readAppSse(res);
    assert.equal(events.at(-1).type, 'done');
    assert.ok(!text.includes('sk-test-key'));
    assert.equal(upstream.requests.length, before + 1);
    assert.equal(upstream.requests.at(-1)?.headers.authorization, 'Bearer sk-test-key');
  });

  test('scheme is case-insensitive', async () => {
    const res = await fetch(`${app.url}/v1/chat`, {
      method: 'POST',
      headers: { Authorization: `bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(chatBody()),
    });
    assert.equal(res.status, 200);
    await res.text();
  });

  test('unauthenticated requests never reach OpenAI', async () => {
    const before = upstream.requests.length;
    await (await post(`${app.url}/v1/chat`, chatBody(), { token: 'bad' })).text();
    assert.equal(upstream.requests.length, before);
  });
});

describe('missing OPENAI_API_KEY', () => {
  test('authenticated AI requests -> 503', async () => {
    const app = await startApp({ openaiApiKey: '' });
    try {
      for (const path of ['/v1/chat', '/v1/json']) {
        const res = await post(`${app.url}${path}`, chatBody());
        assert.equal(res.status, 503);
        assert.match((await res.json()).error.message, /OPENAI_API_KEY/);
      }
      // auth is still checked first
      const res = await post(`${app.url}/v1/chat`, chatBody(), { token: null });
      assert.equal(res.status, 401);
    } finally {
      await app.close();
    }
  });
});

describe('config', () => {
  test('loadConfig applies defaults', () => {
    const config = loadConfig({ EMERALD_ACCESS_TOKEN: ' abc ' });
    assert.equal(config.accessToken, 'abc');
    assert.equal(config.openaiApiKey, '');
    assert.deepEqual(config.models, DEFAULT_MODELS);
    assert.deepEqual(DEFAULT_MODELS, { standard: 'gpt-6.2-sol', fast: 'gpt-6-luna', best: 'gpt-6.2-astra' });
    assert.equal(config.port, 8787);
    assert.equal(config.host, '0.0.0.0');
    assert.equal(config.openaiBaseUrl, 'https://api.openai.com/v1');
  });

  test('loadConfig reads overrides', () => {
    const config = loadConfig({
      OPENAI_API_KEY: 'k',
      EMERALD_ACCESS_TOKEN: 't',
      OPENAI_MODEL_STANDARD: 's',
      OPENAI_MODEL_FAST: 'f',
      OPENAI_MODEL_BEST: 'b',
      PORT: '9000',
      HOST: '127.0.0.1',
      OPENAI_BASE_URL: 'http://localhost:1234/v1/',
    });
    assert.deepEqual(config.models, { standard: 's', fast: 'f', best: 'b' });
    assert.equal(config.port, 9000);
    assert.equal(config.host, '127.0.0.1');
    assert.equal(config.openaiBaseUrl, 'http://localhost:1234/v1');
  });

  test('loadConfig rejects a bad PORT', () => {
    assert.throws(() => loadConfig({ PORT: 'abc' }), /PORT/);
  });

  test('createApp requires an access token', () => {
    assert.throws(
      () => createApp({ openaiApiKey: 'k', accessToken: '', models: MODELS, openaiBaseUrl: 'http://x/v1' }),
      /EMERALD_ACCESS_TOKEN/,
    );
  });
});
