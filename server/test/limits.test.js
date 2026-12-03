import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Readable } from 'node:stream';
import { TOKEN, chatBody, post, readAppSse, sse, startApp, startFakeUpstream, startSse } from './helpers.js';

/**
 * Sends a raw request with node:http so we control chunking and can observe
 * the response even if the server stops reading early.
 * @param {string} url
 * @param {{ headers?: Record<string, string | number>, chunks: Buffer[] }} options
 * @returns {Promise<{ status: number, body: string }>}
 */
function rawPost(url, { headers = {}, chunks }) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', ...headers },
    });
    req.on('response', async (res) => {
      let body = '';
      res.setEncoding('utf8');
      for await (const chunk of res) body += chunk;
      resolve({ status: res.statusCode ?? 0, body });
    });
    req.on('error', (err) => {
      // EPIPE/ECONNRESET after the response arrived are fine; anything else is not.
      if (!['EPIPE', 'ECONNRESET'].includes(/** @type {any} */ (err).code)) reject(err);
    });
    Readable.from(chunks).pipe(req);
  });
}

describe('body limit', () => {
  test('a declared Content-Length over 25 MB -> 413', async () => {
    const upstream = await startFakeUpstream();
    const app = await startApp({ openaiBaseUrl: upstream.baseUrl });
    try {
      const size = 25 * 1024 * 1024 + 1;
      const chunk = Buffer.alloc(1024 * 1024, 0x20);
      const chunks = [];
      for (let sent = 0; sent < size; sent += chunk.length) chunks.push(chunk.subarray(0, Math.min(chunk.length, size - sent)));
      const res = await rawPost(`${app.url}/v1/chat`, { headers: { 'Content-Length': size }, chunks });
      assert.equal(res.status, 413);
      assert.match(JSON.parse(res.body).error.message, /too large/);
      assert.equal(upstream.requests.length, 0);
    } finally {
      await app.close();
      await upstream.close();
    }
  });

  test('a chunked body that grows past the limit -> 413', async () => {
    const upstream = await startFakeUpstream();
    const app = await startApp({ openaiBaseUrl: upstream.baseUrl });
    try {
      const chunk = Buffer.alloc(1024 * 1024, 0x20);
      const chunks = Array.from({ length: 27 }, () => chunk);
      const res = await rawPost(`${app.url}/v1/chat`, { headers: { 'Transfer-Encoding': 'chunked' }, chunks });
      assert.equal(res.status, 413);
      assert.equal(upstream.requests.length, 0);
    } finally {
      await app.close();
      await upstream.close();
    }
  });

  test('a large body under the limit is accepted', async () => {
    const upstream = await startFakeUpstream((req, res) => {
      startSse(res);
      res.end(sse([{ type: 'response.completed', response: {} }]));
    });
    const app = await startApp({ openaiBaseUrl: upstream.baseUrl });
    try {
      const big = 'A'.repeat(20 * 1024 * 1024);
      const body = chatBody({
        messages: [{ role: 'user', content: [{ type: 'image', dataUrl: `data:image/jpeg;base64,${big}` }] }],
      });
      const res = await post(`${app.url}/v1/chat`, body);
      assert.equal(res.status, 200);
      const { events } = await readAppSse(res);
      assert.equal(events.at(-1).type, 'done');
      assert.equal(upstream.requests[0].body.input[0].content[0].image_url.length, big.length + 23);
    } finally {
      await app.close();
      await upstream.close();
    }
  });
});

describe('rate limit', () => {
  test('60 requests per minute per IP, then 429 with Retry-After', async () => {
    const app = await startApp();
    try {
      for (let i = 0; i < 60; i++) {
        const res = await fetch(`${app.url}/health`);
        assert.equal(res.status, 200, `request ${i + 1}`);
        await res.arrayBuffer();
      }
      const limited = await fetch(`${app.url}/health`);
      assert.equal(limited.status, 429);
      const retryAfter = Number(limited.headers.get('retry-after'));
      assert.ok(retryAfter >= 1 && retryAfter <= 60);
      assert.match((await limited.json()).error.message, /Too many requests/);

      const chat = await post(`${app.url}/v1/chat`, chatBody());
      assert.equal(chat.status, 429);
      await chat.arrayBuffer();
    } finally {
      await app.close();
    }
  });

  test('the window resets', async () => {
    const app = await startApp({ rateLimit: { max: 2, windowMs: 200 } });
    try {
      const statuses = [];
      for (let i = 0; i < 3; i++) {
        const res = await fetch(`${app.url}/health`);
        statuses.push(res.status);
        await res.arrayBuffer();
      }
      assert.deepEqual(statuses, [200, 200, 429]);
      await new Promise((r) => setTimeout(r, 250));
      const res = await fetch(`${app.url}/health`);
      assert.equal(res.status, 200);
      await res.arrayBuffer();
    } finally {
      await app.close();
    }
  });
});

describe('streaming lifecycle', () => {
  test('client disconnect aborts the upstream request', async () => {
    /** @type {(value?: unknown) => void} */
    let upstreamClosed = () => {};
    const closed = new Promise((resolve) => (upstreamClosed = resolve));
    const upstream = await startFakeUpstream((req, res) => {
      startSse(res);
      res.write(sse([{ type: 'response.output_text.delta', delta: 'first' }]));
      // Keep the stream open, as a slow model would.
      const timer = setInterval(() => res.write(': still thinking\n\n'), 50);
      res.on('close', () => {
        clearInterval(timer);
        upstreamClosed(res.writableEnded ? 'ended' : 'aborted');
      });
    });
    const app = await startApp({ openaiBaseUrl: upstream.baseUrl });
    try {
      const controller = new AbortController();
      const res = await post(`${app.url}/v1/chat`, chatBody(), { signal: controller.signal });
      assert.equal(res.status, 200);
      const reader = /** @type {ReadableStreamDefaultReader<Uint8Array>} */ (res.body?.getReader());
      const { value } = await reader.read();
      assert.match(new TextDecoder().decode(value), /"first"/);
      controller.abort();

      const outcome = await Promise.race([
        closed,
        new Promise((resolve) => setTimeout(() => resolve('timeout'), 3000)),
      ]);
      assert.equal(outcome, 'aborted');

      await new Promise((r) => setTimeout(r, 20));
      assert.match(app.logs.at(-1) ?? '', /POST \/v1\/chat 200 \d+ms model=standard provider=openai in=- out=- aborted$/);
    } finally {
      await app.close();
      await upstream.close();
    }
  });

  test('sends ": ping" comments while waiting', async () => {
    const upstream = await startFakeUpstream((req, res) => {
      startSse(res);
      setTimeout(() => {
        res.end(sse([{ type: 'response.output_text.delta', delta: 'ok' }, { type: 'response.completed', response: {} }]));
      }, 180);
    });
    const app = await startApp({ openaiBaseUrl: upstream.baseUrl, pingIntervalMs: 40 });
    try {
      const { comments, events } = await readAppSse(await post(`${app.url}/v1/chat`, chatBody()));
      assert.ok(comments.length >= 2, `expected pings, got ${comments.length}`);
      assert.ok(comments.every((c) => c === ': ping'));
      assert.deepEqual(events.map((e) => e.type), ['delta', 'done']);
    } finally {
      await app.close();
      await upstream.close();
    }
  });

  test('upstream that never answers -> 504 after the timeout', async () => {
    const upstream = await startFakeUpstream(() => {
      /* never respond */
    });
    const app = await startApp({ openaiBaseUrl: upstream.baseUrl, upstreamTimeoutMs: 150 });
    try {
      for (const [path, body] of [
        ['/v1/chat', chatBody()],
        ['/v1/json', chatBody({ schema: { name: 'x', schema: { type: 'object' } } })],
      ]) {
        const res = await post(`${app.url}${path}`, body);
        assert.equal(res.status, 504, path);
        assert.match((await res.json()).error.message, /did not respond/);
      }
    } finally {
      await app.close();
      await upstream.close();
    }
  });

  test('a stream that goes silent -> SSE error after the idle timeout', async () => {
    const upstream = await startFakeUpstream((req, res) => {
      startSse(res);
      res.write(sse([{ type: 'response.output_text.delta', delta: 'hi' }]));
    });
    const app = await startApp({ openaiBaseUrl: upstream.baseUrl, upstreamTimeoutMs: 150 });
    try {
      const { events } = await readAppSse(await post(`${app.url}/v1/chat`, chatBody()));
      assert.deepEqual(events[0], { type: 'delta', text: 'hi' });
      assert.equal(events[1].type, 'error');
      assert.match(events[1].message, /stopped sending data/);
    } finally {
      await app.close();
      await upstream.close();
    }
  });
});
