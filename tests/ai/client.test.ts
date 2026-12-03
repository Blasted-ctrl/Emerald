/**
 * @jest-environment node
 */
import { activeModelLabel, AiError, checkConnection, requestJson, streamChat } from '@/services/ai/client';

const mockFetch = jest.fn();
const mockNoteActive = jest.fn();
const mockPrefs: { provider: string; providerModel: string | null; privacy: string } = { provider: 'auto', providerModel: null, privacy: 'any' };
jest.mock('expo/fetch', () => ({ fetch: (...args: unknown[]) => mockFetch(...args) }));
jest.mock('@/services/ai/connection', () => ({
  useAiConnection: {
    getState: () => ({ serverUrl: 'http://pc:8787/', model: 'standard', getToken: async () => 'token', noteActive: mockNoteActive, ...mockPrefs }),
  },
}));

function sse(chunks: string[], opts: { failAfter?: number } = {}): Response {
  const enc = new TextEncoder();
  let i = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (opts.failAfter != null && i >= opts.failAfter) {
        controller.error(new Error('socket hang up'));
        return;
      }
      if (i >= chunks.length) {
        controller.close();
        return;
      }
      controller.enqueue(enc.encode(chunks[i++]!));
    },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const ask = { instructions: 'x', messages: [{ role: 'user' as const, content: [{ type: 'text' as const, text: 'hi' }] }] };

async function failure(p: Promise<unknown>): Promise<AiError> {
  try {
    await p;
  } catch (e) {
    return e as AiError;
  }
  throw new Error('expected a failure');
}

beforeEach(() => {
  mockFetch.mockReset();
  mockNoteActive.mockReset();
  Object.assign(mockPrefs, { provider: 'auto', providerModel: null, privacy: 'any' });
});

describe('AI client', () => {
  it('streams deltas and returns usage (older server without a start event)', async () => {
    mockFetch.mockResolvedValue(sse(['data: {"type":"delta","text":"Hel"}\n\n', 'data: {"type":"delta","text":"lo"}\n\n: ping\n\n', 'data: {"type":"done","model":"m","usage":{"inputTokens":3,"outputTokens":2}}\n\n']));
    const deltas: string[] = [];
    const result = await streamChat({ ...ask, onDelta: (d) => deltas.push(d) });
    expect(deltas).toEqual(['Hel', 'lo']);
    expect(result).toEqual({ text: 'Hello', model: 'm', provider: null, usage: { inputTokens: 3, outputTokens: 2 } });
    const [url, init] = mockFetch.mock.calls[0]!;
    expect(url).toBe('http://pc:8787/v1/chat');
    expect(init.headers.Authorization).toBe('Bearer token');
  });

  it('reads the active provider and model from the start event and remembers it', async () => {
    mockFetch.mockResolvedValue(
      sse([
        'data: {"type":"start","provider":"anthropic","providerLabel":"Anthropic","model":"claude-s","routing":"fallback","note":"ollama cannot read images"}\n\n',
        'data: {"type":"delta","text":"Hi"}\n\n',
        'data: {"type":"done","provider":"anthropic","model":"claude-s","usage":{"inputTokens":1,"outputTokens":1}}\n\n',
      ]),
    );
    const starts: unknown[] = [];
    const result = await streamChat({ ...ask, onDelta: () => undefined, onStart: (a) => starts.push(a) });
    expect(starts).toEqual([{ provider: 'anthropic', model: 'claude-s', note: 'ollama cannot read images' }]);
    expect(result.provider).toBe('anthropic');
    expect(result.model).toBe('claude-s');
    expect(mockNoteActive).toHaveBeenCalledWith({ provider: 'anthropic', model: 'claude-s', note: 'ollama cannot read images' });
    expect(activeModelLabel(result)).toBe('claude-s · anthropic');
  });

  it('sends the routing preference and task kind', async () => {
    Object.assign(mockPrefs, { provider: 'ollama', providerModel: 'qwen', privacy: 'local-only' });
    mockFetch.mockResolvedValue(json(200, { data: {}, provider: 'ollama', model: 'qwen', usage: { inputTokens: null, outputTokens: null } }));
    const result = await requestJson({ ...ask, task: 'grading', schema: { name: 'x', schema: {} } });
    const sent = JSON.parse(mockFetch.mock.calls[0]![1].body);
    expect(sent.route).toEqual({ provider: 'ollama', model: 'qwen', privacy: 'local-only' });
    expect(sent.task).toBe('grading');
    expect(result.provider).toBe('ollama');
    expect(mockNoteActive).toHaveBeenCalledWith({ provider: 'ollama', model: 'qwen' });
  });

  it('drops a model override when the provider is Auto', async () => {
    Object.assign(mockPrefs, { provider: 'auto', providerModel: 'stale-model' });
    mockFetch.mockResolvedValue(json(200, { data: {}, model: 'm', usage: { inputTokens: null, outputTokens: null } }));
    await requestJson({ ...ask, schema: { name: 'x', schema: {} } });
    expect(JSON.parse(mockFetch.mock.calls[0]![1].body).route).toEqual({ provider: 'auto', privacy: 'any' });
  });

  it.each([
    [429, 'budget_exceeded', /budget on your server is used up/],
    [422, 'no_capable_provider', /None of the AI models on your server can handle this request \(ollama cannot read images\)/],
    [503, 'local_only_unavailable', /Local only is on.*nothing was sent/],
  ])('maps HTTP %i with code %s to a clear error', async (status, code, message) => {
    mockFetch.mockResolvedValue(json(status, { error: { message: 'ollama cannot read images.', code } }));
    const e = await failure(streamChat({ ...ask, onDelta: () => undefined }));
    expect(e.code).toBe(code);
    expect(e.message).toMatch(message);
  });

  it('lists the providers the server reports', async () => {
    const provider = { id: 'ollama', label: 'Ollama (local)', tiers: { standard: 'l', fast: 'l', best: 'l' }, models: ['l'], capabilities: { vision: false, structuredOutput: true, maxContext: 8192, local: true } };
    mockFetch.mockResolvedValue(json(200, { ok: true, configured: true, models: { standard: 'l', fast: 'l', best: 'l' }, providers: [provider, { bogus: true }] }));
    const result = await checkConnection('http://pc:8787', 'token');
    expect(result.ok).toBe(true);
    expect(result.providers).toEqual([provider]);
    expect(result.message).toBe('Connected · Ollama (local)');
  });

  it('explains an unreachable server', async () => {
    mockFetch.mockRejectedValue(new TypeError('Network request failed'));
    const e = await failure(streamChat({ ...ask, onDelta: () => undefined }));
    expect(e.code).toBe('network');
    expect(e.message).toMatch(/Could not reach the AI server at http:\/\/pc:8787/);
  });

  it.each([
    [401, { error: { message: 'Bad token' } }, 'unauthorized', /rejected the access token/],
    [429, { error: { message: 'Too many requests' } }, 'rate_limited', /Too many requests/],
    [413, {}, 'too_large', /too much material/],
    [503, { error: { message: 'No OpenAI key configured' } }, 'server', /No OpenAI key/],
    [502, { error: { message: 'Upstream said: model overloaded' } }, 'server', /model overloaded/],
  ])('maps HTTP %i to a clear error', async (status, body, code, message) => {
    mockFetch.mockResolvedValue(json(status, body));
    const e = await failure(streamChat({ ...ask, onDelta: () => undefined }));
    expect(e.code).toBe(code);
    expect(e.message).toMatch(message);
  });

  it('keeps the text that arrived when the stream reports an error', async () => {
    mockFetch.mockResolvedValue(sse(['data: {"type":"delta","text":"Part"}\n\n', 'data: {"type":"error","message":"The response is incomplete (max_output_tokens)"}\n\n']));
    const deltas: string[] = [];
    const e = await failure(streamChat({ ...ask, onDelta: (d) => deltas.push(d) }));
    expect(deltas).toEqual(['Part']);
    expect(e.message).toMatch(/incomplete/);
  });

  it('reports a dropped connection and an answer cut off before it finished', async () => {
    mockFetch.mockResolvedValue(sse(['data: {"type":"delta","text":"Par"}\n\n'], { failAfter: 1 }));
    expect((await failure(streamChat({ ...ask, onDelta: () => undefined }))).code).toBe('network');
    mockFetch.mockResolvedValue(sse(['data: {"type":"delta","text":"Part"}\n\n']));
    expect((await failure(streamChat({ ...ask, onDelta: () => undefined }))).message).toMatch(/cut off/);
  });

  it('gives up on a server that stops sending anything', async () => {
    const stalled = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"type":"delta","text":"Hi"}\n\n'));
        // ...then nothing, not even keep-alive pings.
      },
    });
    mockFetch.mockResolvedValue(new Response(stalled, { status: 200 }));
    const e = await failure(streamChat({ ...ask, idleTimeoutMs: 50, onDelta: () => undefined }));
    expect(e.code).toBe('network');
    expect(e.message).toMatch(/stopped responding/);
  });

  it('treats stopping as a stop, not an error', async () => {
    const controller = new AbortController();
    mockFetch.mockImplementation(async () => {
      controller.abort();
      throw new Error('aborted');
    });
    const e = await failure(streamChat({ ...ask, signal: controller.signal, onDelta: () => undefined }));
    expect(e.code).toBe('aborted');
  });

  it('returns structured output and rejects unreadable responses', async () => {
    mockFetch.mockResolvedValue(json(200, { data: { cards: [] }, model: 'm', usage: { inputTokens: 1, outputTokens: 1 } }));
    expect((await requestJson({ ...ask, schema: { name: 'x', schema: {} } })).data).toEqual({ cards: [] });
    mockFetch.mockResolvedValue(new Response('<html>proxy error</html>', { status: 200 }));
    expect((await failure(requestJson({ ...ask, schema: { name: 'x', schema: {} } }))).message).toMatch(/could not be read/);
  });

  it('drops empty text parts before sending', async () => {
    mockFetch.mockResolvedValue(json(200, { data: {}, model: 'm', usage: { inputTokens: null, outputTokens: null } }));
    await requestJson({
      instructions: 'x',
      messages: [
        { role: 'user', content: [{ type: 'text', text: '  ' }] },
        { role: 'user', content: [{ type: 'text', text: 'real' }] },
      ],
      schema: { name: 'x', schema: {} },
    });
    const sent = JSON.parse(mockFetch.mock.calls[0]![1].body);
    expect(sent.messages).toEqual([{ role: 'user', content: [{ type: 'text', text: 'real' }] }]);
  });
});
