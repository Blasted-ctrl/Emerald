import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { extractOutputText } from '../src/openai.js';
import { chatBody, post, startApp, startFakeUpstream } from './helpers.js';

const schema = {
  name: 'flashcards',
  schema: {
    type: 'object',
    properties: { cards: { type: 'array', items: { type: 'string' } } },
    required: ['cards'],
    additionalProperties: false,
  },
};

/** @param {any} payload */
function respondJson(payload, status = 200) {
  return (/** @type {any} */ req, /** @type {any} */ res) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
  };
}

/** @param {string} text */
function completed(text, usage = { input_tokens: 11, output_tokens: 22 }) {
  return {
    id: 'resp_1',
    object: 'response',
    status: 'completed',
    model: 'model-standard-2026',
    output: [
      { type: 'reasoning', summary: [] },
      { type: 'message', role: 'assistant', content: [{ type: 'output_text', text, annotations: [] }] },
    ],
    usage,
  };
}

describe('extractOutputText', () => {
  test('prefers output_text, falls back to concatenating output_text parts', () => {
    assert.equal(extractOutputText({ output_text: '{"a":1}', output: [] }).text, '{"a":1}');
    assert.equal(
      extractOutputText({
        output: [
          { type: 'message', content: [{ type: 'output_text', text: '{"a":' }] },
          { type: 'message', content: [{ type: 'output_text', text: '1}' }, { type: 'other', text: 'x' }] },
        ],
      }).text,
      '{"a":1}',
    );
    assert.deepEqual(extractOutputText({}), { text: '', refusal: null });
  });
});

describe('POST /v1/json', () => {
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

  test('returns parsed data, model and usage', async () => {
    upstream.setHandler(respondJson(completed('{"cards":["a","b"]}')));
    const res = await post(`${app.url}/v1/json`, chatBody({ schema, reasoning: 'low' }));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      data: { cards: ['a', 'b'] },
      provider: 'openai',
      model: 'model-standard',
      usage: { inputTokens: 11, outputTokens: 22 },
      routing: 'auto',
    });

    const sent = upstream.requests[0];
    assert.equal(sent.path, '/v1/responses');
    assert.equal(sent.body.stream, false);
    assert.equal(sent.body.store, false);
    assert.equal(sent.body.model, 'model-standard');
    assert.deepEqual(sent.body.reasoning, { effort: 'low' });
    assert.deepEqual(sent.body.text, {
      format: { type: 'json_schema', name: 'flashcards', schema: schema.schema, strict: true },
    });
  });

  test('uses the output_text convenience field when present', async () => {
    upstream.setHandler(respondJson({ ...completed('ignored'), output_text: '{"cards":[]}' }));
    const res = await post(`${app.url}/v1/json`, chatBody({ schema }));
    assert.deepEqual((await res.json()).data, { cards: [] });
  });

  test('usage is null when missing', async () => {
    const body = completed('{"cards":[]}');
    delete (/** @type {any} */ (body)).usage;
    upstream.setHandler(respondJson(body));
    const res = await post(`${app.url}/v1/json`, chatBody({ schema }));
    assert.deepEqual((await res.json()).usage, { inputTokens: null, outputTokens: null });
  });

  test('model output that is not JSON -> 502', async () => {
    upstream.setHandler(respondJson(completed('Sure! Here are your cards: a, b')));
    const res = await post(`${app.url}/v1/json`, chatBody({ schema }));
    assert.equal(res.status, 502);
    assert.deepEqual(await res.json(), { error: { message: 'The model did not return valid JSON' } });
  });

  test('empty model output -> 502', async () => {
    upstream.setHandler(respondJson({ status: 'completed', output: [] }));
    const res = await post(`${app.url}/v1/json`, chatBody({ schema }));
    assert.equal(res.status, 502);
  });

  test('refusal -> 502 with the refusal text', async () => {
    upstream.setHandler(
      respondJson({ status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'I cannot help with that.' }] }] }),
    );
    const res = await post(`${app.url}/v1/json`, chatBody({ schema }));
    assert.equal(res.status, 502);
    assert.match((await res.json()).error.message, /I cannot help with that\./);
  });

  test('incomplete response -> 502 with the reason', async () => {
    upstream.setHandler(
      respondJson({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [] }),
    );
    const res = await post(`${app.url}/v1/json`, chatBody({ schema }));
    assert.equal(res.status, 502);
    assert.match((await res.json()).error.message, /max_output_tokens/);
  });

  test('upstream error -> 502 with OpenAI message passed through', async () => {
    upstream.setHandler(
      respondJson({ error: { message: "Invalid schema for response_format 'flashcards'", type: 'invalid_request_error' } }, 400),
    );
    const res = await post(`${app.url}/v1/json`, chatBody({ schema }));
    assert.equal(res.status, 502);
    assert.deepEqual(await res.json(), {
      error: { message: "Invalid schema for response_format 'flashcards'", upstreamStatus: 400 },
    });
  });

  test('upstream returns garbage instead of JSON -> 502', async () => {
    upstream.setHandler(respondJson('<html>oops</html>'));
    const res = await post(`${app.url}/v1/json`, chatBody({ schema }));
    assert.equal(res.status, 502);
    assert.match((await res.json()).error.message, /not valid JSON/);
  });
});
