# Emerald server

A small AI backend for the Emerald study app. It keeps your AI provider keys on
your computer (or a server you control) and forwards the app's requests to the
providers you configure: OpenAI, Anthropic, Google Gemini, OpenRouter, or a
local Ollama. The tablet app never sees a key; it only knows the server's URL
and an access token you choose.

- No dependencies: plain Node.js (22.9 or newer), nothing to `npm install`.
- Nothing is stored: requests are sent without asking providers to keep them
  (`store: false` for OpenAI, `data_collection: deny` for OpenRouter), and the
  server logs only one line per request (method, path, status, duration, model
  tier, provider, token counts). It never logs prompts, images or keys.

Which providers exist, how a request picks one, privacy modes, budgets and how
to add a provider are covered in [AI_PROVIDER_GUIDE.md](../AI_PROVIDER_GUIDE.md).

## Setup

1. Open a terminal in this `server` folder.
2. Copy the example config:

   ```powershell
   Copy-Item .env.example .env
   ```

3. Open `.env` and set at least one provider: `OPENAI_API_KEY`,
   `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, or
   `OLLAMA_BASE_URL` for local models. These are developer API keys from each
   provider's console; a ChatGPT, Claude or Gemini app subscription is not API
   access.
4. Generate an access token and paste it into `.env` as `EMERALD_ACCESS_TOKEN`:

   ```powershell
   npm run token
   ```

   Keep this token handy; you will enter it in the app too.

## Run

```powershell
npm start
```

The server listens on port 8787 and prints the addresses the tablet can use,
the providers it found and their preference order. Use `npm run dev` instead
to restart automatically when you edit the code. From the project root,
`npm run server` does the same as `npm run dev` here.

Check that it works by opening <http://localhost:8787/health> on the PC. You
should see `{"ok":true,"configured":true}`. If `configured` is `false`, no
provider is configured in `.env`.

## Connect the tablet

The PC and the tablet must be on the same Wi-Fi network (or the same private
network, see the Tailscale section of the provider guide).

1. Find the PC's local IP address. In a terminal run `ipconfig` and look for
   "IPv4 Address" under your Wi-Fi adapter, for example `192.168.1.42`.
   (`npm start` also prints the addresses it found.)
2. Windows Firewall: the first time you run the server, Windows asks whether
   Node.js may communicate on networks. Allow it on **private networks**. Make
   sure your home Wi-Fi is set to "Private" in Windows network settings. If you
   missed the prompt, allow Node.js under Windows Security > Firewall & network
   protection > Allow an app through firewall.
3. In the Emerald app, open **Settings** and enter:
   - Server URL: `http://<pc-ip>:8787`, for example `http://192.168.1.42:8787`
   - Access token: the value of `EMERALD_ACCESS_TOKEN` from `.env`

If the tablet cannot connect, open `http://<pc-ip>:8787/health` in the tablet's
browser. If that fails, it is a network or firewall problem, not the app.

After connecting, **Settings → AI** lists the providers this server offers.
There you can keep **Auto** or pick a provider and model, and switch privacy to
**Local only**.

## Deploying elsewhere

The server runs on any Node.js host (a VPS, Render, Railway, Fly.io and so on).
Set the same variables as environment variables in the host's settings rather
than uploading a `.env` file, and start it with `node src/index.js`. Put it
behind HTTPS when it is reachable from the internet, since the access token
travels in every request.

## Configuration

`.env.example` lists every variable with its default.

**Core**

| Variable | Default | Purpose |
| --- | --- | --- |
| `EMERALD_ACCESS_TOKEN` | (none, required) | Token the app sends as `Authorization: Bearer <token>`. |
| `PORT` | `8787` | Port to listen on. |
| `HOST` | `0.0.0.0` | Address to listen on (`127.0.0.1` = this PC only). |

**Providers.** A provider is used only when its key (or, for Ollama, its URL)
is set. Each has three tiers that match the app's Fast / Standard / Best
choice, plus an optional comma-separated list of extra models offered for the
manual model override.

| Provider | Key | Tier models (defaults) | Other |
| --- | --- | --- | --- |
| OpenAI | `OPENAI_API_KEY` | `OPENAI_MODEL_STANDARD` (`gpt-6.2-sol`), `_FAST` (`gpt-6-luna`), `_BEST` (`gpt-6.2-astra`) | `OPENAI_MODELS`, `OPENAI_BASE_URL`, `OPENAI_MAX_CONTEXT` (400000) |
| Anthropic | `ANTHROPIC_API_KEY` | `ANTHROPIC_MODEL_STANDARD` (`claude-sonnet-5-5`), `_FAST` (`claude-haiku-5-5`), `_BEST` (`claude-opus-5-5`) | `ANTHROPIC_MODELS`, `ANTHROPIC_BASE_URL`, `ANTHROPIC_VERSION` (`2026-10-21`), `ANTHROPIC_MAX_TOKENS`, `ANTHROPIC_MAX_CONTEXT` (1000000) |
| Google Gemini | `GEMINI_API_KEY` | `GEMINI_MODEL_STANDARD` (`gemini-2.5-flash`), `_FAST` (`gemini-2.5-flash-lite`), `_BEST` (`gemini-2.5-pro`) | `GEMINI_MODELS`, `GEMINI_BASE_URL`, `GEMINI_MAX_CONTEXT` (1000000) |
| OpenRouter | `OPENROUTER_API_KEY` | `OPENROUTER_MODEL_STANDARD` / `_FAST` / `_BEST` (all `openrouter/auto`) | `OPENROUTER_MODELS`, `OPENROUTER_BASE_URL`, `OPENROUTER_VISION` (true), `OPENROUTER_MAX_CONTEXT` (128000) |
| Ollama (local) | none; set `OLLAMA_BASE_URL` (e.g. `http://127.0.0.1:11434`) | `OLLAMA_MODEL` (`llama3.2`) for all tiers, or `OLLAMA_MODEL_STANDARD` / `_FAST` / `_BEST` | `OLLAMA_MODELS`, `OLLAMA_VISION` (false), `OLLAMA_CONTEXT` (8192) |

**Embeddings** (for the app's optional semantic search, `POST /v1/embed`):
`OPENAI_EMBEDDING_MODEL` (default `text-embedding-3-small`),
`GEMINI_EMBEDDING_MODEL` (default `gemini-embedding-001`) and
`OLLAMA_EMBEDDING_MODEL` (no default: Ollama makes embeddings only when it is
set). Anthropic and OpenRouter do not offer embeddings here.

**Routing and budget**

| Variable | Default | Purpose |
| --- | --- | --- |
| `EMERALD_PROVIDER_ORDER` | `openai,anthropic,gemini,openrouter,ollama` | Preference order for Auto. Unknown ids stop the server; providers left out follow in the default order. |
| `EMERALD_ROUTE_TUTOR` / `_GRADING` / `_GENERATION` / `_PLANNING` | (none) | Optional preference order for one kind of task. |
| `EMERALD_DAILY_TOKEN_BUDGET` | (none) | Daily cap on cloud tokens (input + output). Empty or `0` means no cap. Local providers are not counted. |
| `EMERALD_BUDGET_FILE` | `server/usage-budget.json` | Where the day's running total is kept. It holds only the date and two counters, never prompt content. |

## API

All errors are JSON: `{ "error": { "message": "...", "code": "..." } }`.
`code` is present for the routing and budget errors below. Upstream failures
also include `upstreamStatus` (the HTTP status the provider returned).

| Status | Code | Meaning |
| --- | --- | --- |
| 400 | | Invalid request body; the message says what is wrong. |
| 401 | | Missing or wrong access token. |
| 404 | | Unknown path or method. |
| 413 | | Body larger than 25 MB. |
| 422 | `no_capable_provider` | No configured provider can handle the request (for example images sent while only a text-only model is allowed). The message names what is missing. |
| 429 | | More than 60 requests per minute from one IP (see `Retry-After`). |
| 429 | `budget_exceeded` | The daily token budget is used up. `Retry-After` is the seconds until midnight on the server. |
| 502 | | The provider returned an error (its message is passed through), invalid output, or could not be reached. |
| 503 | `not_configured` | No provider is configured. |
| 503 | `local_only_unavailable` | Privacy is Local only and no local provider is configured. Nothing was sent anywhere. |
| 504 | | The provider did not respond in time. |

**Retries.** A request is retried at most once, on the same provider, when the
provider answers with a 5xx status (or 408), times out, or cannot be reached,
and only before anything has been streamed to the app. Client errors (4xx) are
never retried, and nothing is retried once the first event has been sent.

**Log line.** One line per request, for example
`2026-12-03T10:00:00.000Z POST /v1/chat 200 2310ms model=standard provider=anthropic in=812 out=240`.
Requests the app abandoned end with ` aborted`.

### `GET /health`

No token needed. Returns `{ "ok": true, "configured": true }`. With a valid
token it also returns the default tier models, every configured provider and
the budget (`null` when no budget is set). Keys and provider URLs are never
included.

```json
{
  "ok": true,
  "configured": true,
  "models": { "standard": "gpt-6.2-sol", "fast": "gpt-6-luna", "best": "gpt-6.2-astra" },
  "providers": [
    {
      "id": "openai",
      "label": "OpenAI",
      "tiers": { "standard": "gpt-6.2-sol", "fast": "gpt-6-luna", "best": "gpt-6.2-astra" },
      "models": ["gpt-6-luna", "gpt-6.2-sol", "gpt-6.2-astra"],
      "capabilities": {
        "vision": true,
        "structuredOutput": true,
        "maxContext": 400000,
        "local": false,
        "streaming": true,
        "reasoningControl": true,
        "cost": "paid"
      }
    }
  ],
  "budget": { "dailyTokens": 500000, "usedToday": 1200, "requestsToday": 3, "day": "2026-12-03" }
}
```

### `POST /v1/chat`

```json
{
  "model": "standard",
  "instructions": "You are a patient tutor.",
  "messages": [
    {
      "role": "user",
      "content": [
        { "type": "text", "text": "Explain this diagram" },
        { "type": "image", "dataUrl": "data:image/png;base64,..." }
      ]
    }
  ],
  "reasoning": "medium",
  "task": "tutor",
  "route": { "provider": "auto", "privacy": "any" }
}
```

- `model`: `standard`, `fast` or `best` (the tier).
- `instructions`: optional system prompt, up to 20,000 characters.
- `messages`: 1 to 100 messages, the last one from `user`. Text parts must be
  non-empty. Images (PNG, JPEG or WebP base64 data URLs) only in `user`
  messages, at most 20 per request.
- `reasoning`: optional, `low`, `medium` or `high`. Ignored by providers
  without a reasoning setting.
- `task`: optional, `tutor`, `grading`, `generation` or `planning`. Selects a
  per-task preference order. Defaults to `tutor` for chat and `generation` for
  JSON.
- `route`: optional routing preference. `provider` is `auto` (default) or a
  provider id. `model` is an optional model id offered by that provider.
  `privacy` is `any` (default) or `local-only`. Older apps that send no
  `route` get Auto with any provider.

The response is a Server-Sent Events stream (`text/event-stream`):

```
data: {"type":"start","provider":"anthropic","providerLabel":"Anthropic","model":"claude-sonnet-5-5","routing":"auto"}

data: {"type":"delta","text":"Photosynthesis is"}

data: {"type":"done","provider":"anthropic","model":"claude-sonnet-5-5","usage":{"inputTokens":120,"outputTokens":48}}
```

The `start` event comes first, once the provider has accepted the request. It
names the provider and model that answer. `routing` is `manual` (your pick was
used), `auto`, or `fallback` (your pick could not be used). An optional `note`
explains anything that differed from your choice, for example a model
override the provider does not offer. Clients that ignore unknown
event types keep working unchanged.

If something fails after the stream started, the last event is
`{"type":"error","message":"..."}`. Lines starting with `:` (`: ping`) are
keep-alive comments sent every 15 seconds and can be ignored. Errors that
happen before the stream starts (validation, auth, routing, budget, the
provider rejecting the request) are returned as normal JSON error responses
with the status above.

### `POST /v1/json`

Same body as `/v1/chat`, plus a JSON Schema for the answer:

```json
{
  "model": "fast",
  "instructions": "Make flashcards from the user's notes.",
  "messages": [{ "role": "user", "content": [{ "type": "text", "text": "..." }] }],
  "schema": {
    "name": "flashcards",
    "schema": {
      "type": "object",
      "properties": { "cards": { "type": "array", "items": { "type": "string" } } },
      "required": ["cards"],
      "additionalProperties": false
    }
  }
}
```

The schema is sent in strict mode where the provider supports it, so it must
follow the strict structured-output rules (every property listed in
`required`, `additionalProperties: false`). Returns:

```json
{
  "data": { "cards": ["..."] },
  "provider": "openai",
  "model": "gpt-6-luna",
  "usage": { "inputTokens": 80, "outputTokens": 30 },
  "routing": "auto"
}
```

`note` is added, as in the `start` event, when something differed from your choice.

### `POST /v1/embed`

Vectors for the app's optional semantic search over indexed notes and PDFs.
Same token, privacy rule and daily budget as the other endpoints.

```json
{
  "texts": ["The Laplace transform turns derivatives into multiplication by s."],
  "route": { "provider": "auto", "privacy": "any" }
}
```

At most 96 texts per request, 8,000 characters each and 400,000 in total.
`route.provider` pins the provider whose vectors the app already stores, so
new vectors stay comparable. With `"privacy": "local-only"` only a local
embedding model (`OLLAMA_EMBEDDING_MODEL`) is used; there is never a cloud
fallback (`local_only_unavailable`). When no configured provider offers
embeddings the answer is `422 no_capable_provider`. Returns:

```json
{
  "vectors": [[0.0123, -0.0456, "..."]],
  "dims": 1536,
  "provider": "openai",
  "model": "text-embedding-3-small",
  "usage": { "inputTokens": 14, "outputTokens": 0 }
}
```

`/health` lists `capabilities.embeddings` for each provider.

## Tests

```powershell
npm test
```

The tests run against local stand-ins (a fake OpenAI server and stubbed
`fetch` for every provider); they never call a real AI API.
