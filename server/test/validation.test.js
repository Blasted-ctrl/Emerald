import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { ValidationError, validateChatRequest, validateJsonRequest } from '../src/validate.js';
import { chatBody, post, startApp, startFakeUpstream } from './helpers.js';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const text = (t = 'hi') => ({ type: 'text', text: t });
const image = (dataUrl = PNG) => ({ type: 'image', dataUrl });
const user = (...content) => ({ role: 'user', content });
const assistant = (...content) => ({ role: 'assistant', content });

/** @param {unknown} body @param {RegExp} message */
function rejects(body, message) {
  assert.throws(() => validateChatRequest(body), (err) => err instanceof ValidationError && message.test(err.message));
}

describe('validateChatRequest', () => {
  test('accepts a valid request and strips unknown fields', () => {
    const result = validateChatRequest({
      model: 'fast',
      instructions: 'Be brief.',
      messages: [user(text('q'), image()), assistant(text('a')), user(text('q2'))],
      reasoning: 'high',
      extra: 'ignored',
    });
    assert.deepEqual(result, {
      model: 'fast',
      instructions: 'Be brief.',
      messages: [user(text('q'), image()), assistant(text('a')), user(text('q2'))],
      reasoning: 'high',
    });
  });

  test('accepts routing preferences and a task kind, with defaults', () => {
    const result = validateChatRequest({
      model: 'fast',
      messages: [user(text())],
      route: { provider: 'anthropic', model: 'claude-sonnet-5-5', privacy: 'local-only' },
      task: 'grading',
    });
    assert.deepEqual(result.route, { provider: 'anthropic', model: 'claude-sonnet-5-5', privacy: 'local-only' });
    assert.equal(result.task, 'grading');
    assert.deepEqual(validateChatRequest({ model: 'fast', messages: [user(text())], route: {} }).route, {
      provider: 'auto',
      privacy: 'any',
    });
    assert.equal('route' in validateChatRequest({ model: 'fast', messages: [user(text())] }), false);
    rejects({ model: 'fast', messages: [user(text())], route: { model: 'has spaces' } }, /route\.model/);
    rejects({ model: 'fast', messages: [user(text())], route: { provider: 'claude.ai' } }, /route\.provider must be one of/);
  });

  test('instructions and reasoning are optional', () => {
    const result = validateChatRequest({ model: 'best', messages: [user(text())] });
    assert.equal(result.instructions, undefined);
    assert.equal(result.reasoning, undefined);
  });

  test('normalises image/jpg to image/jpeg and accepts webp', () => {
    const result = validateChatRequest({
      model: 'standard',
      messages: [user(image('data:image/jpg;base64,AAAA'), image('data:image/webp;base64,AAAA'))],
    });
    assert.equal(/** @type {any} */ (result.messages[0].content[0]).dataUrl, 'data:image/jpeg;base64,AAAA');
    assert.equal(/** @type {any} */ (result.messages[0].content[1]).dataUrl, 'data:image/webp;base64,AAAA');
  });

  test('rejects non-object bodies', () => {
    rejects(null, /JSON object/);
    rejects([], /JSON object/);
    rejects('x', /JSON object/);
  });

  test('rejects unknown model keys', () => {
    rejects({ model: 'gpt-4o', messages: [user(text())] }, /model must be one of: standard, fast, best/);
    rejects({ messages: [user(text())] }, /model must be one of/);
  });

  test('rejects bad instructions', () => {
    rejects({ model: 'standard', instructions: 5, messages: [user(text())] }, /instructions must be a string/);
    rejects(
      { model: 'standard', instructions: 'x'.repeat(20_001), messages: [user(text())] },
      /at most 20000 characters/,
    );
    assert.doesNotThrow(() =>
      validateChatRequest({ model: 'standard', instructions: 'x'.repeat(20_000), messages: [user(text())] }),
    );
  });

  test('rejects bad reasoning', () => {
    rejects({ model: 'standard', reasoning: 'max', messages: [user(text())] }, /reasoning must be one of: low, medium, high/);
  });

  test('message count must be 1-100', () => {
    rejects({ model: 'standard', messages: [] }, /between 1 and 100/);
    rejects({ model: 'standard' }, /messages must be an array/);
    const many = Array.from({ length: 101 }, () => user(text()));
    rejects({ model: 'standard', messages: many }, /between 1 and 100 items \(got 101\)/);
    assert.doesNotThrow(() => validateChatRequest({ model: 'standard', messages: many.slice(0, 100) }));
  });

  test('last message must be from the user', () => {
    rejects({ model: 'standard', messages: [user(text()), assistant(text())] }, /last message must have role "user"/);
  });

  test('roles and content are checked', () => {
    rejects({ model: 'standard', messages: [{ role: 'system', content: [text()] }] }, /messages\[0\]\.role/);
    rejects({ model: 'standard', messages: [{ role: 'user', content: [] }] }, /messages\[0\]\.content must be a non-empty array/);
    rejects({ model: 'standard', messages: [{ role: 'user', content: 'hi' }] }, /non-empty array/);
    rejects({ model: 'standard', messages: [user({ type: 'audio' })] }, /content\[0\]\.type must be "text" or "image"/);
    rejects({ model: 'standard', messages: [user({ type: 'text', text: '' })] }, /text must be a non-empty string/);
    rejects({ model: 'standard', messages: ['hi'] }, /messages\[0\] must be an object/);
  });

  test('images are only allowed in user messages', () => {
    rejects(
      { model: 'standard', messages: [assistant(image()), user(text())] },
      /messages\[0\]\.content\[0\]: images are only allowed in user messages/,
    );
  });

  test('dataUrl must be a png/jpeg/webp base64 data URL', () => {
    rejects({ model: 'standard', messages: [user(image('https://example.com/a.png'))] }, /must be a base64 data URL/);
    rejects({ model: 'standard', messages: [user(image('data:image/gif;base64,AAAA'))] }, /must be a base64 data URL/);
    rejects({ model: 'standard', messages: [user(image('data:text/plain;base64,AAAA'))] }, /must be a base64 data URL/);
    rejects({ model: 'standard', messages: [user(image('data:image/png;base64,'))] }, /valid base64/);
    rejects({ model: 'standard', messages: [user(image('data:image/png;base64,%%%'))] }, /valid base64/);
    rejects({ model: 'standard', messages: [user({ type: 'image' })] }, /dataUrl must be a string/);
  });

  test('at most 20 images in total', () => {
    const twenty = Array.from({ length: 20 }, () => image());
    assert.doesNotThrow(() => validateChatRequest({ model: 'standard', messages: [user(...twenty)] }));
    rejects(
      { model: 'standard', messages: [user(...twenty.slice(0, 10)), assistant(text()), user(...twenty.slice(0, 11))] },
      /At most 20 images/,
    );
  });
});

describe('validateJsonRequest', () => {
  const base = { model: 'standard', messages: [user(text())] };

  test('accepts a schema', () => {
    const result = validateJsonRequest({ ...base, schema: { name: 'quiz_items', schema: { type: 'object' } } });
    assert.deepEqual(result.schema, { name: 'quiz_items', schema: { type: 'object' } });
  });

  test('rejects missing or malformed schema', () => {
    const bad = [
      [undefined, /schema must be an object/],
      [{ schema: { type: 'object' } }, /schema\.name/],
      [{ name: 'has spaces', schema: { type: 'object' } }, /schema\.name/],
      [{ name: 'x'.repeat(65), schema: { type: 'object' } }, /schema\.name/],
      [{ name: 'ok' }, /schema\.schema must be a JSON Schema object/],
      [{ name: 'ok', schema: [] }, /schema\.schema must be a JSON Schema object/],
    ];
    for (const [schema, message] of bad) {
      assert.throws(
        () => validateJsonRequest({ ...base, schema }),
        (err) => err instanceof ValidationError && message.test(err.message),
      );
    }
  });
});

describe('HTTP validation errors', () => {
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

  test('invalid JSON -> 400', async () => {
    const res = await post(`${app.url}/v1/chat`, '{"model":');
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: { message: 'Request body is not valid JSON' } });
  });

  test('empty body -> 400', async () => {
    const res = await post(`${app.url}/v1/chat`, '');
    assert.equal(res.status, 400);
    assert.match((await res.json()).error.message, /JSON object/);
  });

  test('unknown model -> 400 with a specific message', async () => {
    const res = await post(`${app.url}/v1/chat`, chatBody({ model: 'turbo' }));
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: { message: 'model must be one of: standard, fast, best' } });
  });

  test('last message from assistant -> 400', async () => {
    const res = await post(
      `${app.url}/v1/chat`,
      chatBody({ messages: [user(text()), assistant(text())] }),
    );
    assert.equal(res.status, 400);
    assert.match((await res.json()).error.message, /last message/);
  });

  test('/v1/json without schema -> 400', async () => {
    const res = await post(`${app.url}/v1/json`, chatBody());
    assert.equal(res.status, 400);
    assert.match((await res.json()).error.message, /schema/);
  });

  test('invalid requests never reach OpenAI', () => {
    assert.equal(upstream.requests.length, 0);
  });
});
