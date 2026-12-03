import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { buildResponsesBody, parseResponsesStream, parseSSE } from '../src/openai.js';
import { chatBody, chunksOf, post, readAppSse, sse, startApp, startFakeUpstream, startSse } from './helpers.js';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

/** @param {AsyncIterable<any>} iterable */
async function collect(iterable) {
  const out = [];
  for await (const item of iterable) out.push(item);
  return out;
}

describe('parseSSE', () => {
  test('parses events split at arbitrary byte boundaries', async () => {
    const raw = 'event: a\ndata: {"x":1}\n\n: comment\n\ndata: line1\ndata: line2\n\n';
    const bytes = new TextEncoder().encode(raw);
    for (let size = 1; size <= bytes.length; size++) {
      const chunks = [];
      for (let i = 0; i < bytes.length; i += size) chunks.push(bytes.slice(i, i + size));
      assert.deepEqual(await collect(parseSSE(chunksOf(chunks))), [
        { event: 'a', data: '{"x":1}' },
        { event: 'message', data: 'line1\nline2' },
      ]);
    }
  });

  test('handles CRLF split across chunks, CR-only line endings and a BOM', async () => {
    assert.deepEqual(await collect(parseSSE(chunksOf(['﻿data: a\r', '\n\r', '\ndata: b\r\r']))), [
      { event: 'message', data: 'a' },
      { event: 'message', data: 'b' },
    ]);
  });

  test('handles multi-byte UTF-8 characters split across chunks', async () => {
    const bytes = new TextEncoder().encode('data: héllo 🌿\n\n');
    const chunks = Array.from(bytes, (b) => new Uint8Array([b]));
    assert.deepEqual(await collect(parseSSE(chunksOf(chunks))), [{ event: 'message', data: 'héllo 🌿' }]);
  });

  test('dispatches a final event without a trailing blank line', async () => {
    assert.deepEqual(await collect(parseSSE(chunksOf(['data: last']))), [{ event: 'message', data: 'last' }]);
  });

  test('field without a space after the colon', async () => {
    assert.deepEqual(await collect(parseSSE(chunksOf(['data:x\n\n']))), [{ event: 'message', data: 'x' }]);
  });
});

describe('parseResponsesStream', () => {
  test('maps deltas, completion and usage; ignores unrelated and malformed events', async () => {
    const raw = sse([
      { type: 'response.created', response: {} },
      { type: 'response.output_text.delta', delta: 'Hel' },
      'data: {not json\n\n',
      { type: 'response.output_text.delta', delta: 'lo' },
      { type: 'response.completed', response: { model: 'm', usage: { input_tokens: 3, output_tokens: 2 } } },
      { type: 'response.output_text.delta', delta: 'after' },
    ]);
    assert.deepEqual(await collect(parseResponsesStream(chunksOf([raw]))), [
      { type: 'delta', text: 'Hel' },
      { type: 'delta', text: 'lo' },
      { type: 'completed', usage: { inputTokens: 3, outputTokens: 2 }, model: 'm' },
    ]);
  });

  test('missing usage becomes nulls', async () => {
    const raw = sse([{ type: 'response.completed', response: {} }]);
    assert.deepEqual(await collect(parseResponsesStream(chunksOf([raw]))), [
      { type: 'completed', usage: { inputTokens: null, outputTokens: null }, model: null },
    ]);
  });

  test('error, response.failed and response.incomplete become errors', async () => {
    const cases = [
      [{ type: 'error', message: 'boom' }, 'boom'],
      [{ type: 'response.failed', response: { error: { message: 'failed hard' } } }, 'failed hard'],
      [{ type: 'response.failed', response: {} }, 'The model response failed.'],
      [
        { type: 'response.incomplete', response: { incomplete_details: { reason: 'max_output_tokens' } } },
        'The response is incomplete (max_output_tokens).',
      ],
    ];
    for (const [event, message] of cases) {
      assert.deepEqual(await collect(parseResponsesStream(chunksOf([sse([event])]))), [{ type: 'error', message }]);
    }
  });
});

describe('buildResponsesBody', () => {
  test('maps messages, instructions and reasoning', () => {
    const body = buildResponsesBody({
      model: 'gpt-x',
      instructions: 'sys',
      reasoning: 'low',
      stream: true,
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'q' }, { type: 'image', dataUrl: PNG }] },
        { role: 'assistant', content: [{ type: 'text', text: 'a' }] },
        { role: 'user', content: [{ type: 'text', text: 'q2' }] },
      ],
    });
    assert.deepEqual(body, {
      model: 'gpt-x',
      instructions: 'sys',
      reasoning: { effort: 'low' },
      stream: true,
      store: false,
      input: [
        {
          role: 'user',
          content: [
            { type: 'input_text', text: 'q' },
            { type: 'input_image', image_url: PNG, detail: 'auto' },
          ],
        },
        { role: 'assistant', content: [{ type: 'output_text', text: 'a' }] },
        { role: 'user', content: [{ type: 'input_text', text: 'q2' }] },
      ],
    });
  });

  test('omits reasoning, instructions and text when not given', () => {
    const body = buildResponsesBody({
      model: 'gpt-x',
      stream: false,
      messages: [{ role: 'user', content: [{ type: 'text', text: 'q' }] }],
    });
    assert.deepEqual(Object.keys(body).sort(), ['input', 'model', 'store', 'stream']);
  });
});

describe('POST /v1/chat', () => {
  /** @type {Awaited<ReturnType<typeof startFakeUpstream>>} */
  let upstream;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let app;
  before(async () => {
    upstream = await startFakeUpstream();
    app = await startApp({ openaiBaseUrl: upstream.baseUrl });
  });
  after(async () => {
    await app.close();
    await upstream.close();
  });
  beforeEach(() => {
    upstream.requests.length = 0;
  });

  test('streams deltas and finishes with done + usage', async () => {
    upstream.setHandler(async (req, res) => {
      startSse(res);
      const raw = sse([
        { type: 'response.created', response: { id: 'r1' } },
        { type: 'response.output_text.delta', delta: 'Photo' },
        { type: 'response.output_text.delta', delta: 'synthesis ' },
        { type: 'response.output_text.delta', delta: 'makes sugar 🌱' },
        { type: 'response.output_text.done', text: 'Photosynthesis makes sugar 🌱' },
        { type: 'response.completed', response: { usage: { input_tokens: 42, output_tokens: 7, total_tokens: 49 } } },
      ]);
      // Send in awkward pieces to exercise chunk-boundary parsing end to end.
      const bytes = Buffer.from(raw);
      for (let i = 0; i < bytes.length; i += 7) {
        res.write(bytes.subarray(i, i + 7));
        await new Promise((r) => setImmediate(r));
      }
      res.end();
    });

    const res = await post(
      `${app.url}/v1/chat`,
      chatBody({
        model: 'best',
        reasoning: 'medium',
        messages: [
          { role: 'user', content: [{ type: 'text', text: 'Explain this' }, { type: 'image', dataUrl: PNG }] },
          { role: 'assistant', content: [{ type: 'text', text: 'Sure.' }] },
          { role: 'user', content: [{ type: 'text', text: 'Shorter please' }] },
        ],
      }),
    );
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /^text\/event-stream/);
    assert.equal(res.headers.get('cache-control'), 'no-cache');

    const { text, events, start } = await readAppSse(res);
    assert.ok(text.endsWith('\n\n'));
    assert.deepEqual(start, { type: 'start', provider: 'openai', providerLabel: 'OpenAI', model: 'model-best', routing: 'auto' });
    assert.deepEqual(events, [
      { type: 'delta', text: 'Photo' },
      { type: 'delta', text: 'synthesis ' },
      { type: 'delta', text: 'makes sugar 🌱' },
      { type: 'done', provider: 'openai', model: 'model-best', usage: { inputTokens: 42, outputTokens: 7 } },
    ]);

    assert.equal(upstream.requests.length, 1);
    const sent = upstream.requests[0];
    assert.equal(sent.method, 'POST');
    assert.equal(sent.path, '/v1/responses');
    assert.equal(sent.headers.authorization, 'Bearer sk-test-key');
    assert.deepEqual(sent.body, {
      model: 'model-best',
      instructions: 'You are a helpful tutor.',
      reasoning: { effort: 'medium' },
      stream: true,
      store: false,
      input: [
        {
          role: 'user',
          content: [
            { type: 'input_text', text: 'Explain this' },
            { type: 'input_image', image_url: PNG, detail: 'auto' },
          ],
        },
        { role: 'assistant', content: [{ type: 'output_text', text: 'Sure.' }] },
        { role: 'user', content: [{ type: 'input_text', text: 'Shorter please' }] },
      ],
    });
  });

  test('done has null usage when upstream omits it; reasoning not sent unless requested', async () => {
    upstream.setHandler((req, res) => {
      startSse(res);
      res.end(sse([{ type: 'response.output_text.delta', delta: 'ok' }, { type: 'response.completed', response: {} }]));
    });
    const res = await post(`${app.url}/v1/chat`, chatBody({ model: 'fast' }));
    const { events } = await readAppSse(res);
    assert.deepEqual(events.at(-1), { type: 'done', provider: 'openai', model: 'model-fast', usage: { inputTokens: null, outputTokens: null } });
    assert.equal('reasoning' in upstream.requests[0].body, false);
    assert.equal(upstream.requests[0].body.model, 'model-fast');
  });

  test('upstream HTTP error -> 502 JSON with OpenAI message passed through', async () => {
    upstream.setHandler((req, res) => {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: "Invalid value for 'model'.", type: 'invalid_request_error' } }));
    });
    const res = await post(`${app.url}/v1/chat`, chatBody());
    assert.equal(res.status, 502);
    assert.deepEqual(await res.json(), { error: { message: "Invalid value for 'model'.", upstreamStatus: 400 } });
  });

  test('upstream non-JSON error body still yields a message', async () => {
    upstream.setHandler((req, res) => {
      res.writeHead(503, { 'Content-Type': 'text/plain' });
      res.end('overloaded');
    });
    const res = await post(`${app.url}/v1/chat`, chatBody());
    assert.equal(res.status, 502);
    assert.deepEqual(await res.json(), { error: { message: 'OpenAI returned HTTP 503: overloaded', upstreamStatus: 503 } });
  });

  test('error event mid-stream -> SSE error event, then the stream ends', async () => {
    upstream.setHandler((req, res) => {
      startSse(res);
      res.end(
        sse([
          { type: 'response.output_text.delta', delta: 'partial' },
          { type: 'error', code: 'server_error', message: 'The server had an error' },
        ]),
      );
    });
    const res = await post(`${app.url}/v1/chat`, chatBody());
    assert.equal(res.status, 200);
    const { events } = await readAppSse(res);
    assert.deepEqual(events, [
      { type: 'delta', text: 'partial' },
      { type: 'error', message: 'The server had an error' },
    ]);
  });

  test('response.failed -> SSE error event', async () => {
    upstream.setHandler((req, res) => {
      startSse(res);
      res.end(sse([{ type: 'response.failed', response: { status: 'failed', error: { message: 'Rate limit reached' } } }]));
    });
    const { events } = await readAppSse(await post(`${app.url}/v1/chat`, chatBody()));
    assert.deepEqual(events, [{ type: 'error', message: 'Rate limit reached' }]);
  });

  test('upstream stream ending without completion -> SSE error event', async () => {
    upstream.setHandler((req, res) => {
      startSse(res);
      res.end(sse([{ type: 'response.output_text.delta', delta: 'cut' }]));
    });
    const { events } = await readAppSse(await post(`${app.url}/v1/chat`, chatBody()));
    assert.equal(events.length, 2);
    assert.equal(events[1].type, 'error');
    assert.match(events[1].message, /ended before the response was complete/);
  });

  test('upstream connection dropped mid-stream -> SSE error event', async () => {
    upstream.setHandler((req, res) => {
      startSse(res);
      res.write(sse([{ type: 'response.output_text.delta', delta: 'x' }]));
      setTimeout(() => res.socket?.destroy(), 20);
    });
    const { events } = await readAppSse(await post(`${app.url}/v1/chat`, chatBody()));
    assert.deepEqual(events[0], { type: 'delta', text: 'x' });
    assert.equal(events.at(-1).type, 'error');
  });

  test('unreachable upstream -> 502', async () => {
    const dead = await startApp({ openaiBaseUrl: 'http://127.0.0.1:1/v1' });
    try {
      const res = await post(`${dead.url}/v1/chat`, chatBody());
      assert.equal(res.status, 502);
      assert.match((await res.json()).error.message, /Could not reach OpenAI/);
    } finally {
      await dead.close();
    }
  });

  test('logs one line per request with model key and usage, never prompt content', async () => {
    upstream.setHandler((req, res) => {
      startSse(res);
      res.end(sse([{ type: 'response.completed', response: { usage: { input_tokens: 5, output_tokens: 6 } } }]));
    });
    const before = app.logs.length;
    const secret = 'TOP-SECRET-PROMPT-TEXT';
    await readAppSse(
      await post(`${app.url}/v1/chat`, chatBody({ instructions: secret, messages: [{ role: 'user', content: [{ type: 'text', text: secret }] }] })),
    );
    await new Promise((r) => setTimeout(r, 20));
    const lines = app.logs.slice(before);
    assert.equal(lines.length, 1);
    assert.match(lines[0], /POST \/v1\/chat 200 \d+ms model=standard provider=openai in=5 out=6$/);
    assert.ok(app.logs.every((line) => !line.includes(secret) && !line.includes('sk-test-key')));
  });
});
