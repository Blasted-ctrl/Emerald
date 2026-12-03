// A stub for fetch(): records requests and answers from a handler, so the
// provider adapters can be tested without any network.

/**
 * @typedef {{ url: string, method: string, headers: Record<string, string>, body: any, signal: AbortSignal | undefined }} StubCall
 * @typedef {(call: StubCall, index: number) => Response | Promise<Response>} StubHandler
 */

/** @param {StubHandler} handler */
export function stubFetch(handler) {
  /** @type {StubCall[]} */
  const calls = [];
  /** @type {typeof fetch} */
  const fetchImpl = async (input, init = {}) => {
    const signal = init.signal ?? undefined;
    if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError');
    const call = {
      url: String(input),
      method: init.method ?? 'GET',
      headers: /** @type {Record<string, string>} */ (init.headers ?? {}),
      body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body,
      signal,
    };
    calls.push(call);
    return handler(call, calls.length - 1);
  };
  return { fetch: fetchImpl, calls };
}

/**
 * A streaming Response that sends `chunks` one by one and, if `hang`, then
 * stays open until the request is aborted.
 * @param {string[]} chunks
 * @param {{ signal?: AbortSignal, hang?: boolean, status?: number, contentType?: string }} [options]
 */
export function streamResponse(chunks, { signal, hang = false, status = 200, contentType = 'text/event-stream' } = {}) {
  const encoder = new TextEncoder();
  let i = 0;
  const body = new ReadableStream({
    start(controller) {
      signal?.addEventListener('abort', () => {
        try {
          controller.error(new DOMException('The operation was aborted.', 'AbortError'));
        } catch {
          // already closed
        }
      });
    },
    async pull(controller) {
      if (i < chunks.length) {
        controller.enqueue(encoder.encode(chunks[i++]));
        return;
      }
      if (!hang) controller.close();
      else await new Promise(() => {}); // wait for the abort
    },
  });
  return new Response(body, { status, headers: { 'Content-Type': contentType } });
}

/** @param {number} status @param {unknown} body */
export function jsonResponse(status, body) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** SSE `data:` lines for JSON payloads (with an optional event name). */
export function sseData(...events) {
  return events
    .map((e) => (typeof e === 'string' ? e : `${e.__event ? `event: ${e.__event}\n` : ''}data: ${JSON.stringify(stripEvent(e))}\n\n`))
    .join('');
}

/** @param {any} e */
function stripEvent(e) {
  const { __event, ...rest } = e;
  return rest;
}

/** @param {AsyncIterable<any>} iterable */
export async function collect(iterable) {
  const out = [];
  for await (const item of iterable) out.push(item);
  return out;
}

export const PNG = 'data:image/png;base64,iVBORw0KGgo=';

/** A provider request with history, an image and instructions. */
export function richRequest(overrides = {}) {
  return {
    model: 'm-1',
    instructions: 'Be a tutor.',
    messages: [
      { role: 'user', content: [{ type: 'text', text: 'What is this?' }, { type: 'image', dataUrl: PNG }] },
      { role: 'assistant', content: [{ type: 'text', text: 'A graph.' }] },
      { role: 'user', content: [{ type: 'text', text: 'Explain it.' }] },
    ],
    ...overrides,
  };
}
