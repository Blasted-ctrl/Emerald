import { fetch as expoFetch } from 'expo/fetch';

import { useAiConnection } from './connection';
import { createSseParser, createUtf8Decoder } from './sse';

/**
 * Client for Emerald's AI server (`server/`). The app never talks to OpenAI
 * directly and never holds an OpenAI key: it sends the selected material to
 * the user's own server with a device access token.
 */

export type ModelKey = 'standard' | 'fast' | 'best';

export type ContentPart = { type: 'text'; text: string } | { type: 'image'; dataUrl: string };

export type ChatMessage = { role: 'user' | 'assistant'; content: ContentPart[] };

export type Usage = { inputTokens: number | null; outputTokens: number | null };

export type ChatResult = { text: string; model: string; usage: Usage };

export type AiErrorCode = 'not_configured' | 'unauthorized' | 'network' | 'server' | 'aborted' | 'rate_limited' | 'too_large';

export class AiError extends Error {
  constructor(
    public code: AiErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AiError';
  }
}

export function isAbort(e: unknown): boolean {
  return (e instanceof AiError && e.code === 'aborted') || (e instanceof Error && e.name === 'AbortError');
}

type RequestBase = {
  instructions: string;
  messages: ChatMessage[];
  model?: ModelKey;
  reasoning?: 'low' | 'medium' | 'high';
  signal?: AbortSignal;
};

async function endpoint(path: string): Promise<{ url: string; token: string }> {
  const { serverUrl, getToken } = useAiConnection.getState();
  const token = await getToken();
  if (!serverUrl || !token) {
    throw new AiError('not_configured', 'Connect the AI server in Settings first (server address and access token).');
  }
  return { url: serverUrl.replace(/\/+$/, '') + path, token };
}

/** Drops empty text parts, which the server rejects. */
function clean(messages: ChatMessage[]): ChatMessage[] {
  return messages
    .map((m) => ({ ...m, content: m.content.filter((p) => p.type === 'image' || p.text.trim().length > 0) }))
    .filter((m) => m.content.length > 0);
}

function body(req: RequestBase, extra: Record<string, unknown> = {}) {
  return JSON.stringify({
    model: req.model ?? useAiConnection.getState().model,
    instructions: req.instructions,
    messages: clean(req.messages),
    ...(req.reasoning ? { reasoning: req.reasoning } : {}),
    ...extra,
  });
}

async function errorFrom(res: { status: number; text: () => Promise<string> }): Promise<AiError> {
  let message = '';
  try {
    const parsed = JSON.parse(await res.text()) as { error?: { message?: string } };
    message = parsed.error?.message ?? '';
  } catch {
    // not JSON
  }
  if (res.status === 401) return new AiError('unauthorized', 'The AI server rejected the access token. Check it in Settings.');
  if (res.status === 429) return new AiError('rate_limited', message || 'Too many requests. Wait a minute and try again.');
  if (res.status === 413) return new AiError('too_large', 'That is too much material for one request. Select fewer pages or images.');
  if (res.status === 503) return new AiError('server', message || 'The AI server has no OpenAI key configured.');
  return new AiError('server', message || `The AI server returned an error (${res.status}).`);
}

async function send(path: string, payload: string, signal?: AbortSignal) {
  const { url, token } = await endpoint(path);
  try {
    return await expoFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: payload,
      signal,
    });
  } catch (e) {
    if (signal?.aborted) throw new AiError('aborted', 'Stopped');
    throw new AiError('network', `Could not reach the AI server at ${url.replace(path, '')}. Is it running and on the same network? (${e instanceof Error ? e.message : String(e)})`);
  }
}

/** Streams a tutor answer; `onDelta` receives text as it arrives. */
/**
 * The server sends a keep-alive comment every 15 seconds, so this long
 * without any bytes means it went away (the PC slept or lost Wi-Fi).
 */
export const STREAM_IDLE_TIMEOUT_MS = 45_000;

/** Resolves like reader.read(), or rejects when nothing arrives for `ms`. */
function readWithin<T>(read: () => Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new AiError('network', 'The AI server stopped responding. Check that it is still running and the PC is awake, then retry.')), ms);
    read().then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

export async function streamChat(req: RequestBase & { onDelta: (text: string) => void; idleTimeoutMs?: number }): Promise<ChatResult> {
  const res = await send('/v1/chat', body(req), req.signal);
  if (!res.ok) throw await errorFrom(res);
  if (!res.body) throw new AiError('server', 'The AI server sent an empty response.');

  let text = '';
  let done: { model: string; usage: Usage } | null = null;
  let failure: string | null = null;
  const parser = createSseParser((data) => {
    let event: { type?: string; text?: string; message?: string; model?: string; usage?: Usage };
    try {
      event = JSON.parse(data);
    } catch {
      return;
    }
    if (event.type === 'delta' && typeof event.text === 'string') {
      text += event.text;
      req.onDelta(event.text);
    } else if (event.type === 'done') {
      done = { model: event.model ?? '', usage: event.usage ?? { inputTokens: null, outputTokens: null } };
    } else if (event.type === 'error') {
      failure = event.message ?? 'The answer stopped unexpectedly.';
    }
  });

  const reader = res.body.getReader();
  const decoder = createUtf8Decoder();
  try {
    for (;;) {
      const { done: finished, value } = await readWithin(() => reader.read(), req.idleTimeoutMs ?? STREAM_IDLE_TIMEOUT_MS);
      if (finished) break;
      if (value) parser.push(decoder.decode(value));
    }
    parser.push(decoder.flush());
    parser.end();
  } catch (e) {
    if (req.signal?.aborted) throw new AiError('aborted', 'Stopped');
    if (e instanceof AiError) {
      // The idle watchdog fired: close the stalled connection.
      reader.cancel().catch(() => undefined);
      throw e;
    }
    throw new AiError('network', `The connection to the AI server dropped (${e instanceof Error ? e.message : String(e)}).`);
  }
  if (failure) throw new AiError('server', failure);
  if (!done) throw new AiError('network', 'The answer was cut off before it finished.');
  const finished = done as { model: string; usage: Usage };
  return { text, model: finished.model, usage: finished.usage };
}

export type JsonSchema = { name: string; schema: Record<string, unknown> };

/** Asks for output that matches a JSON schema (strict structured output). */
export async function requestJson<T>(req: RequestBase & { schema: JsonSchema }): Promise<{ data: T; model: string; usage: Usage }> {
  const res = await send('/v1/json', body(req, { schema: req.schema }), req.signal);
  if (!res.ok) throw await errorFrom(res);
  try {
    return (await res.json()) as { data: T; model: string; usage: Usage };
  } catch {
    throw new AiError('server', 'The AI server sent a response that could not be read.');
  }
}

/** Checks the server address and token. */
export async function checkConnection(serverUrl: string, token: string): Promise<{ ok: boolean; configured: boolean; message: string; models?: Record<ModelKey, string> }> {
  const base = serverUrl.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) return { ok: false, configured: false, message: 'The address must start with http:// or https://' };
  try {
    const res = await expoFetch(`${base}/health`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) return { ok: false, configured: false, message: `The server answered with status ${res.status}.` };
    const data = (await res.json()) as { ok?: boolean; configured?: boolean; models?: Record<ModelKey, string> };
    if (!data.ok) return { ok: false, configured: false, message: 'That address does not look like an Emerald AI server.' };
    if (!data.models) return { ok: false, configured: !!data.configured, message: 'Server found, but the access token is wrong.' };
    if (!data.configured) return { ok: false, configured: false, message: 'Server and token are fine, but the server has no OpenAI key yet (server/.env).', models: data.models };
    return { ok: true, configured: true, message: 'Connected', models: data.models };
  } catch (e) {
    return { ok: false, configured: false, message: `Could not reach ${base} (${e instanceof Error ? e.message : String(e)}).` };
  }
}
