import { fetch as expoFetch } from 'expo/fetch';

import { useAiConnection } from './connection';
import { createSseParser, createUtf8Decoder } from './sse';

/**
 * Client for Emerald's AI server (`server/`). The app never talks to an AI
 * provider directly and never holds a provider key: it sends the selected
 * material to the user's own server with a device access token, together
 * with the routing preference (provider, model, privacy) from Settings. The
 * server reports which provider and model answered.
 */

export type ModelKey = 'standard' | 'fast' | 'best';

export const PROVIDER_IDS = ['openai', 'anthropic', 'gemini', 'openrouter', 'ollama'] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];
export type ProviderChoice = 'auto' | ProviderId;
export type Privacy = 'any' | 'local-only';
/** What a request is for; the server can route each kind differently. */
export type TaskKind = 'tutor' | 'grading' | 'generation' | 'planning';

export type ContentPart = { type: 'text'; text: string } | { type: 'image'; dataUrl: string };

export type ChatMessage = { role: 'user' | 'assistant'; content: ContentPart[] };

export type Usage = { inputTokens: number | null; outputTokens: number | null };

/** The provider and model that produced an answer (provider is null with an older server). */
export type ActiveModel = { provider: string | null; model: string; note?: string };

export type ChatResult = { text: string; model: string; provider: string | null; usage: Usage };

/** A provider as listed by the server's /health (no secrets). */
export type ServerProvider = {
  id: string;
  label: string;
  tiers: Record<ModelKey, string>;
  models: string[];
  capabilities: { vision: boolean; structuredOutput: boolean; maxContext: number; local: boolean; reasoningControl?: boolean; cost?: 'paid' | 'free'; embeddings?: boolean };
};

export type AiErrorCode =
  | 'not_configured'
  | 'unauthorized'
  | 'network'
  | 'server'
  | 'aborted'
  | 'rate_limited'
  | 'too_large'
  | 'budget_exceeded'
  | 'no_capable_provider'
  | 'local_only_unavailable';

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
  /** Lets the server route grading, generation and planning differently from the tutor. */
  task?: TaskKind;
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

/** The routing preference sent with every request (older servers ignore it). */
function routePrefs(): { provider: ProviderChoice; model?: string; privacy: Privacy } {
  const s = useAiConnection.getState();
  const provider = s.provider ?? 'auto';
  return {
    provider,
    // A model override only means something together with a chosen provider.
    ...(provider !== 'auto' && s.providerModel ? { model: s.providerModel } : {}),
    privacy: s.privacy ?? 'any',
  };
}

function body(req: RequestBase, extra: Record<string, unknown> = {}) {
  return JSON.stringify({
    model: req.model ?? useAiConnection.getState().model,
    instructions: req.instructions,
    messages: clean(req.messages),
    ...(req.reasoning ? { reasoning: req.reasoning } : {}),
    ...(req.task ? { task: req.task } : {}),
    route: routePrefs(),
    ...extra,
  });
}

/** Remembers which model answered, for Settings. */
function noteActive(active: ActiveModel) {
  useAiConnection.getState().noteActive?.(active);
}

/** Human messages for the server's routing and budget error codes. */
export function messageForCode(code: string, serverMessage: string): AiError | null {
  switch (code) {
    case 'budget_exceeded':
      return new AiError(
        'budget_exceeded',
        "Today's AI budget on your server is used up, so nothing was sent. It resets at midnight; to allow more, raise EMERALD_DAILY_TOKEN_BUDGET in server/.env.",
      );
    case 'no_capable_provider':
      return new AiError(
        'no_capable_provider',
        `None of the AI models on your server can handle this request${serverMessage ? ` (${serverMessage.replace(/\.$/, '')})` : ''}. Try fewer pages or images, or choose another provider in Settings.`,
      );
    case 'local_only_unavailable':
      return new AiError(
        'local_only_unavailable',
        'Local only is on, but your AI server has no local model set up, so nothing was sent. Set OLLAMA_BASE_URL on the server, or choose Any provider under Privacy in Settings.',
      );
    default:
      return null;
  }
}

async function errorFrom(res: { status: number; text: () => Promise<string> }): Promise<AiError> {
  let message = '';
  let code = '';
  try {
    const parsed = JSON.parse(await res.text()) as { error?: { message?: string; code?: string } };
    message = parsed.error?.message ?? '';
    code = parsed.error?.code ?? '';
  } catch {
    // not JSON
  }
  const coded = messageForCode(code, message);
  if (coded) return coded;
  if (res.status === 401) return new AiError('unauthorized', 'The AI server rejected the access token. Check it in Settings.');
  if (res.status === 429) return new AiError('rate_limited', message || 'Too many requests. Wait a minute and try again.');
  if (res.status === 413) return new AiError('too_large', 'That is too much material for one request. Select fewer pages or images.');
  if (res.status === 503) return new AiError('server', message || 'The AI server has no AI provider configured.');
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

export async function streamChat(
  req: RequestBase & {
    onDelta: (text: string) => void;
    /** Called once the server has picked the provider and model. */
    onStart?: (active: ActiveModel) => void;
    idleTimeoutMs?: number;
  },
): Promise<ChatResult> {
  const res = await send('/v1/chat', body(req), req.signal);
  if (!res.ok) throw await errorFrom(res);
  if (!res.body) throw new AiError('server', 'The AI server sent an empty response.');

  let text = '';
  let started: ActiveModel | null = null;
  let done: { model: string; provider: string | null; usage: Usage } | null = null;
  let failure: string | null = null;
  const parser = createSseParser((data) => {
    let event: { type?: string; text?: string; message?: string; model?: string; provider?: string; note?: string; usage?: Usage };
    try {
      event = JSON.parse(data);
    } catch {
      return;
    }
    if (event.type === 'start' && typeof event.model === 'string') {
      started = { provider: event.provider ?? null, model: event.model, ...(event.note ? { note: event.note } : {}) };
      req.onStart?.(started);
    } else if (event.type === 'delta' && typeof event.text === 'string') {
      text += event.text;
      req.onDelta(event.text);
    } else if (event.type === 'done') {
      done = {
        model: event.model ?? (started as ActiveModel | null)?.model ?? '',
        provider: event.provider ?? (started as ActiveModel | null)?.provider ?? null,
        usage: event.usage ?? { inputTokens: null, outputTokens: null },
      };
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
  const finished = done as { model: string; provider: string | null; usage: Usage };
  const note = (started as ActiveModel | null)?.note;
  noteActive({ provider: finished.provider, model: finished.model, ...(note ? { note } : {}) });
  return { text, model: finished.model, provider: finished.provider, usage: finished.usage };
}

export type JsonSchema = { name: string; schema: Record<string, unknown> };

export type JsonResult<T> = { data: T; model: string; provider: string | null; usage: Usage };

/** Asks for output that matches a JSON schema (strict structured output). */
export async function requestJson<T>(req: RequestBase & { schema: JsonSchema }): Promise<JsonResult<T>> {
  const res = await send('/v1/json', body(req, { schema: req.schema }), req.signal);
  if (!res.ok) throw await errorFrom(res);
  let parsed: { data: T; model: string; provider?: string; usage: Usage; note?: string };
  try {
    parsed = (await res.json()) as typeof parsed;
  } catch {
    throw new AiError('server', 'The AI server sent a response that could not be read.');
  }
  const provider = parsed.provider ?? null;
  noteActive({ provider, model: parsed.model, ...(parsed.note ? { note: parsed.note } : {}) });
  return { data: parsed.data, model: parsed.model, provider, usage: parsed.usage };
}

export type ConnectionCheck = {
  ok: boolean;
  configured: boolean;
  message: string;
  models?: Record<ModelKey, string>;
  /** Providers the server has configured (empty with an older server). */
  providers?: ServerProvider[];
};

/** Checks the server address and token, and reads the configured providers. */
export async function checkConnection(serverUrl: string, token: string): Promise<ConnectionCheck> {
  const base = serverUrl.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) return { ok: false, configured: false, message: 'The address must start with http:// or https://' };
  try {
    const res = await expoFetch(`${base}/health`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) return { ok: false, configured: false, message: `The server answered with status ${res.status}.` };
    const data = (await res.json()) as { ok?: boolean; configured?: boolean; models?: Record<ModelKey, string>; providers?: ServerProvider[] };
    if (!data.ok) return { ok: false, configured: false, message: 'That address does not look like an Emerald AI server.' };
    if (!data.models) return { ok: false, configured: !!data.configured, message: 'Server found, but the access token is wrong.' };
    const providers = Array.isArray(data.providers) ? data.providers.filter(isServerProvider) : [];
    if (!data.configured) {
      return { ok: false, configured: false, message: 'Server and token are fine, but the server has no AI provider configured yet (server/.env).', models: data.models, providers };
    }
    const names = providers.map((p) => p.label).join(', ');
    return { ok: true, configured: true, message: names ? `Connected · ${names}` : 'Connected', models: data.models, providers };
  } catch (e) {
    return { ok: false, configured: false, message: `Could not reach ${base} (${e instanceof Error ? e.message : String(e)}).` };
  }
}

function isServerProvider(p: unknown): p is ServerProvider {
  const v = p as Partial<ServerProvider> | null;
  return (
    !!v &&
    typeof v.id === 'string' &&
    typeof v.label === 'string' &&
    !!v.tiers &&
    Array.isArray(v.models) &&
    v.models.every((m) => typeof m === 'string') &&
    !!v.capabilities
  );
}

export type EmbedResult = { vectors: number[][]; dims: number; model: string; provider: string; usage: Usage };

/**
 * Embeds texts on the server (optional semantic search). `provider` pins the
 * provider that made the stored vectors, so a query vector is comparable with
 * them. The privacy setting is always sent; with "Local only" the server never
 * falls back to a cloud provider.
 */
export async function embedTexts(texts: string[], opts: { provider?: string | null; signal?: AbortSignal } = {}): Promise<EmbedResult> {
  const prefs = routePrefs();
  const route = { provider: opts.provider ?? prefs.provider, privacy: prefs.privacy };
  const res = await send('/v1/embed', JSON.stringify({ texts, route }), opts.signal);
  if (!res.ok) throw await errorFrom(res);
  let parsed: Partial<EmbedResult>;
  try {
    parsed = (await res.json()) as Partial<EmbedResult>;
  } catch {
    throw new AiError('server', 'The AI server sent a response that could not be read.');
  }
  const vectors = Array.isArray(parsed.vectors) ? parsed.vectors : [];
  if (vectors.length !== texts.length || typeof parsed.model !== 'string' || typeof parsed.provider !== 'string') {
    throw new AiError('server', 'The AI server returned embeddings in an unexpected shape. Update the server.');
  }
  return {
    vectors,
    dims: vectors[0]?.length ?? 0,
    model: parsed.model,
    provider: parsed.provider,
    usage: parsed.usage ?? { inputTokens: null, outputTokens: null },
  };
}

/** Short label for the model that answered, e.g. "claude-sonnet-5-5 · anthropic". */
export function activeModelLabel(active: Pick<ActiveModel, 'provider' | 'model'> | null | undefined): string {
  if (!active?.model) return '';
  return active.provider ? `${active.model} · ${active.provider}` : active.model;
}
