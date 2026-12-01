// Talking to the OpenAI Responses API: request mapping, SSE parsing and
// response text extraction. Nothing in here logs anything.

/**
 * @typedef {import('./validate.js').ChatMessage} ChatMessage
 * @typedef {import('./validate.js').ReasoningEffort} ReasoningEffort
 * @typedef {{ inputTokens: number | null, outputTokens: number | null }} Usage
 * @typedef {{ type: 'delta', text: string }
 *   | { type: 'completed', usage: Usage, model: string | null }
 *   | { type: 'error', message: string }} StreamEvent
 */

/**
 * Maps the app's messages to Responses API input items.
 * @param {ChatMessage[]} messages
 */
export function toResponsesInput(messages) {
  return messages.map((message) => ({
    role: message.role,
    content: message.content.map((part) => {
      if (part.type === 'image') {
        return { type: 'input_image', image_url: part.dataUrl, detail: 'auto' };
      }
      return message.role === 'assistant'
        ? { type: 'output_text', text: part.text }
        : { type: 'input_text', text: part.text };
    }),
  }));
}

/**
 * Builds the JSON body for POST /responses.
 * @param {{
 *   model: string,
 *   instructions?: string,
 *   messages: ChatMessage[],
 *   reasoning?: ReasoningEffort,
 *   stream: boolean,
 *   jsonSchema?: { name: string, schema: Record<string, unknown> },
 * }} options
 */
export function buildResponsesBody({ model, instructions, messages, reasoning, stream, jsonSchema }) {
  /** @type {Record<string, unknown>} */
  const body = {
    model,
    input: toResponsesInput(messages),
    stream,
    store: false,
  };
  if (instructions) body.instructions = instructions;
  if (reasoning) body.reasoning = { effort: reasoning };
  if (jsonSchema) {
    body.text = {
      format: { type: 'json_schema', name: jsonSchema.name, schema: jsonSchema.schema, strict: true },
    };
  }
  return body;
}

/**
 * POSTs to {baseUrl}/responses.
 * @param {{ baseUrl: string, apiKey: string, body: unknown, signal: AbortSignal, fetchImpl?: typeof fetch }} options
 */
export function postResponses({ baseUrl, apiKey, body, signal, fetchImpl = fetch }) {
  const stream = Boolean(/** @type {any} */ (body).stream);
  return fetchImpl(`${baseUrl}/responses`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      Accept: stream ? 'text/event-stream' : 'application/json',
    },
    body: JSON.stringify(body),
    signal,
  });
}

/**
 * Reads an error message out of a failed upstream response.
 * @param {Response} response
 */
export async function readUpstreamError(response) {
  const fallback = `OpenAI returned HTTP ${response.status}`;
  let text;
  try {
    text = await response.text();
  } catch {
    return fallback;
  }
  try {
    const json = JSON.parse(text);
    const message = json?.error?.message ?? json?.message;
    if (typeof message === 'string' && message.length > 0) return message;
  } catch {
    // Not JSON; fall through.
  }
  const trimmed = text.trim();
  if (trimmed.length > 0 && trimmed.length <= 500 && !trimmed.startsWith('<')) {
    return `${fallback}: ${trimmed}`;
  }
  return fallback;
}

/** @param {unknown} usage @returns {Usage} */
export function normalizeUsage(usage) {
  const u = /** @type {any} */ (usage);
  return {
    inputTokens: typeof u?.input_tokens === 'number' ? u.input_tokens : null,
    outputTokens: typeof u?.output_tokens === 'number' ? u.output_tokens : null,
  };
}

const LINE_BREAK = /\r\n|\r|\n/g;

/**
 * Splits buffered text into complete lines. A trailing lone "\r" is held back
 * (unless `final`), because its "\n" may arrive in the next chunk.
 * @param {string} buffer
 * @param {boolean} final
 */
function splitLines(buffer, final) {
  /** @type {string[]} */
  const lines = [];
  let start = 0;
  LINE_BREAK.lastIndex = 0;
  /** @type {RegExpExecArray | null} */
  let match;
  while ((match = LINE_BREAK.exec(buffer)) !== null) {
    if (!final && match[0] === '\r' && match.index === buffer.length - 1) break;
    lines.push(buffer.slice(start, match.index));
    start = match.index + match[0].length;
  }
  return { lines, rest: buffer.slice(start) };
}

/**
 * Parses a Server-Sent Events byte stream (per the WHATWG spec) into
 * `{ event, data }` messages. Chunk boundaries may fall anywhere, including in
 * the middle of a line, a CRLF pair or a multi-byte UTF-8 character.
 * @param {AsyncIterable<Uint8Array>} source
 * @returns {AsyncGenerator<{ event: string, data: string }>}
 */
export async function* parseSSE(source) {
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let eventName = '';
  /** @type {string[]} */
  let dataLines = [];
  let first = true;

  /** @param {string} line */
  function* processLine(line) {
    if (line === '') {
      if (dataLines.length > 0) {
        yield { event: eventName || 'message', data: dataLines.join('\n') };
      }
      eventName = '';
      dataLines = [];
      return;
    }
    if (line.startsWith(':')) return; // comment
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') dataLines.push(value);
    else if (field === 'event') eventName = value;
    // "id" and "retry" are irrelevant here.
  }

  for await (const chunk of source) {
    let text = decoder.decode(chunk, { stream: true });
    if (first && text.length > 0) {
      if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
      first = false;
    }
    buffer += text;
    const { lines, rest } = splitLines(buffer, false);
    buffer = rest;
    for (const line of lines) yield* processLine(line);
  }

  buffer += decoder.decode();
  const { lines, rest } = splitLines(buffer, true);
  for (const line of lines) yield* processLine(line);
  if (rest !== '') yield* processLine(rest);
  // A final event without a trailing blank line is still dispatched.
  yield* processLine('');
}

/**
 * Turns the Responses API SSE stream into a small set of events. Stops after
 * the first terminal event (completed or error).
 * @param {AsyncIterable<Uint8Array>} source
 * @returns {AsyncGenerator<StreamEvent>}
 */
export async function* parseResponsesStream(source) {
  for await (const { event, data } of parseSSE(source)) {
    if (data === '[DONE]') return;
    /** @type {any} */
    let json;
    try {
      json = JSON.parse(data);
    } catch {
      continue; // ignore malformed events
    }
    const type = typeof json?.type === 'string' ? json.type : event;

    switch (type) {
      case 'response.output_text.delta':
        if (typeof json.delta === 'string' && json.delta.length > 0) {
          yield { type: 'delta', text: json.delta };
        }
        break;
      case 'response.completed':
        yield {
          type: 'completed',
          usage: normalizeUsage(json.response?.usage),
          model: typeof json.response?.model === 'string' ? json.response.model : null,
        };
        return;
      case 'error':
        yield {
          type: 'error',
          message: firstString(json.message, json.error?.message) ?? 'OpenAI reported an error.',
        };
        return;
      case 'response.failed':
        yield {
          type: 'error',
          message: firstString(json.response?.error?.message) ?? 'The model response failed.',
        };
        return;
      case 'response.incomplete': {
        const reason = firstString(json.response?.incomplete_details?.reason);
        yield {
          type: 'error',
          message: reason ? `The response is incomplete (${reason}).` : 'The response is incomplete.',
        };
        return;
      }
      default:
        break;
    }
  }
}

/** @param {...unknown} values */
function firstString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return undefined;
}

/**
 * Extracts the output text from a non-streaming Responses API result.
 * @param {any} json
 * @returns {{ text: string, refusal: string | null }}
 */
export function extractOutputText(json) {
  let refusal = null;
  const parts = [];
  if (Array.isArray(json?.output)) {
    for (const item of json.output) {
      if (!Array.isArray(item?.content)) continue;
      for (const content of item.content) {
        if (content?.type === 'output_text' && typeof content.text === 'string') parts.push(content.text);
        if (content?.type === 'refusal' && typeof content.refusal === 'string') refusal = content.refusal;
      }
    }
  }
  const text =
    typeof json?.output_text === 'string' && json.output_text.length > 0 ? json.output_text : parts.join('');
  return { text, refusal };
}
