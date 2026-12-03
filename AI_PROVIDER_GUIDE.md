# AI provider guide

Emerald's AI features (tutor, card and exam generation, grading, study plans)
go through the companion server in `server/`. The server can use several AI
providers, and it chooses one per request. This guide covers:

- which providers exist and how to configure them
- how a provider is chosen
- privacy modes and the daily budget
- how to add a provider
- whether to use Tailscale to reach the server

The HTTP API itself is in [server/README.md](server/README.md).

## API keys, not subscriptions

Every cloud provider here is used through its **developer API**, with a key
from that provider's API console, billed per token. A ChatGPT Plus, Claude Pro
or Gemini app subscription is **not** API access. It cannot be used as a key,
and Emerald does not try to.

Emerald does not automate consumer chat apps or websites. It does not extract
or reuse their cookies or session tokens, and it does not scrape their
answers. Those approaches break the providers' terms, they break without
warning, and they would put your account at risk.

If you want AI without per-token billing, run a local model with Ollama.

## Providers

Keys and URLs live only in `server/.env` (or the host's secret settings). They
are never sent to the app, never logged, and never included in `/health`.

| Provider | Configure with | Vision | Structured output | Context (default) | Reasoning setting | Where it runs |
| --- | --- | --- | --- | --- | --- | --- |
| OpenAI (Responses API) | `OPENAI_API_KEY` | yes | strict JSON schema | 400,000 | yes | cloud, paid |
| Anthropic (Messages API) | `ANTHROPIC_API_KEY` | yes | JSON schema (`output_config.format`) | 1,000,000 | yes (`output_config.effort`) | cloud, paid |
| Google Gemini (`generateContent`) | `GEMINI_API_KEY` | yes | JSON schema (`responseJsonSchema`) | 1,000,000 | no | cloud, paid |
| OpenRouter (chat completions) | `OPENROUTER_API_KEY` | yes, unless `OPENROUTER_VISION=false` | strict JSON schema, only routed to models that support it | 128,000 | yes | cloud, paid |
| Ollama (`/api/chat`) | `OLLAMA_BASE_URL` (no key) | only with `OLLAMA_VISION=true` | JSON schema (`format`) | `OLLAMA_CONTEXT`, 8,192 | no | **local**, free |

Each provider maps the app's three choices (Fast, Standard, Best) to models
through `<PROVIDER>_MODEL_FAST`, `_STANDARD` and `_BEST`. `<PROVIDER>_MODELS`
adds more model ids for the manual override in the app. Ollama uses
`OLLAMA_MODEL` (default `llama3.2`) for all three unless the tier variables
are set.

The defaults are:

| Provider | Standard | Fast | Best |
| --- | --- | --- | --- |
| OpenAI | `gpt-6.2-sol` | `gpt-6-luna` | `gpt-6.2-astra` |
| Anthropic | `claude-sonnet-5-5` | `claude-haiku-5-5` | `claude-opus-5-5` |
| Gemini | `gemini-2.5-flash` | `gemini-2.5-flash-lite` | `gemini-2.5-pro` |
| OpenRouter | `openrouter/auto` | `openrouter/auto` | `openrouter/auto` |
| Ollama | `OLLAMA_MODEL` | `OLLAMA_MODEL` | `OLLAMA_MODEL` |

Model catalogues change often, so check each provider's model list and
override the defaults in `.env` when needed. The context sizes are
configurable through `<PROVIDER>_MAX_CONTEXT`. Routing uses them to keep large
requests away from small windows.

Other per-provider settings:

- `ANTHROPIC_VERSION`: the `anthropic-version` header, default `2026-10-21`.
- `ANTHROPIC_MAX_TOKENS`: the output cap.
- `<PROVIDER>_BASE_URL`: points at a compatible gateway.

**Data handling.** OpenAI requests use `store: false`. OpenRouter requests ask
only for upstream providers that do not collect data
(`provider.data_collection = "deny"`). Ollama never leaves your network. Every
provider's own retention policy still applies, so read it before you send
personal material.

**Ollama setup.** Install Ollama, pull a model (`ollama pull llama3.2`, or a
vision model if you want handwriting and page images read), and set
`OLLAMA_BASE_URL=http://127.0.0.1:11434` in `server/.env`. If the model can
read images, also set `OLLAMA_VISION=true`. A larger `OLLAMA_CONTEXT` fits
more material but needs more memory.

**Embeddings.** Semantic search in the app is optional and off by default;
keyword search works offline without it. When the student turns it on, indexed
text is sent to `POST /v1/embed`. OpenAI (`OPENAI_EMBEDDING_MODEL`, default
`text-embedding-3-small`), Gemini (`GEMINI_EMBEDDING_MODEL`, default
`gemini-embedding-001`) and Ollama (`OLLAMA_EMBEDDING_MODEL`, off unless set)
can make them; Anthropic and OpenRouter cannot. Vectors from different models
are never compared: the app pins the provider that made its stored vectors
and falls back to keyword search when the model differs.

## How a provider is chosen

Every request carries a task kind (`tutor`, `grading`, `generation` or
`planning`) and the user's preference from **Settings → AI**:

- a provider: Auto, or a specific one
- an optional model
- privacy: Any provider, or Local only

The server's `route()` function (`server/src/routing.js`) is pure. It decides
from the request, the preference and the configured providers only, and it
applies these rules in order:

1. **Privacy first.** With **Local only**, only local providers (Ollama) are
   candidates. If none is configured, the request fails with
   `local_only_unavailable` and nothing is sent anywhere. Local only **never
   falls back to a cloud provider**, not even when the local model cannot
   handle the request.
2. **Hard capabilities.** A provider is capable when:
   - it can read images, if the request has any
   - it supports structured output, for `/v1/json`
   - its context window holds the estimated request plus a 4,096-token
     reserve for the answer (about four characters per token, plus 1,600
     tokens per image)

   Providers without vision never receive image requests.
3. **Manual override.** If you picked a provider and it is configured,
   allowed by the privacy mode and capable, it is used. A model override is
   used when that provider offers it. Otherwise the provider's model for the
   chosen tier is used, and the reason is reported.
4. **Auto.** Otherwise the first capable provider in the preference order is
   used. If you had picked a provider that could not be used, the reason is
   reported as a `fallback`. With Auto and a model override, a capable
   provider that offers that model is preferred.
5. **Nothing capable.** If no candidate can handle the request, it fails with
   `no_capable_provider`, and the message names what is missing (for example
   "Ollama (local) cannot read images").

**Preference order.** The default is `openai, anthropic, gemini, openrouter,
ollama`. Change it with `EMERALD_PROVIDER_ORDER`; providers you leave out
follow in the default order. A per-task order (`EMERALD_ROUTE_TUTOR`,
`_GRADING`, `_GENERATION`, `_PLANNING`) overrides it for that kind of task.
Without a per-task order, grading and planning move the providers with a
reasoning setting to the front, keeping your order among them.

**Seeing what answered.** Each answer reports the provider and model that
produced it: in the `start` event of the stream, and in JSON responses. The
app shows it next to each tutor answer and under **Settings → AI → Last
answer**, together with any routing note.

## Errors

| Code | HTTP | What the app says |
| --- | --- | --- |
| `not_configured` | 503 | The server has no AI provider configured. |
| `local_only_unavailable` | 503 | Local only is on but the server has no local model, so nothing was sent. |
| `no_capable_provider` | 422 | None of the AI models on your server can handle this request, plus the reason. |
| `budget_exceeded` | 429 | Today's AI budget on your server is used up. It resets at midnight. |

The app also keeps its earlier codes: `network`, `unauthorized`,
`rate_limited`, `too_large`, `server`, `aborted` and `not_configured`.

## Retries

A request is retried at most once, on the same provider, after a short pause.
That happens only when:

- the provider returned a 5xx status or 408, timed out, or could not be
  reached, and
- nothing has been streamed to the app yet.

Client errors such as an invalid key or a bad request are not retried. Once
the first event of an answer has been sent, nothing is retried, so the app
never sees text twice.

## Budget

Set `EMERALD_DAILY_TOKEN_BUDGET` to cap cloud tokens (input plus output) per
local day on the server. Empty or `0` means no cap.

- Only cloud providers count. Ollama is free and always allowed.
- When the cap is reached, cloud requests get HTTP 429 with code
  `budget_exceeded`, and `Retry-After` is the number of seconds until
  midnight.
- The running total is saved in `server/usage-budget.json` (change the
  location with `EMERALD_BUDGET_FILE`). The file holds only the date, a token
  count and a request count, never prompts or answers. It is git-ignored.
- A stream that was stopped or failed before the provider reported usage is
  not counted, so the cap is approximate. The app's own per-feature usage
  view in Settings is separate and unaffected.

## Privacy modes

| Mode | Candidates | If none can answer |
| --- | --- | --- |
| Any provider | every configured provider | `no_capable_provider` |
| Local only | local providers (Ollama) only | `local_only_unavailable` or `no_capable_provider`, **never** a cloud fallback |

Switching the app to Local only also resets a cloud provider pick to Auto. The
provider list then shows only local providers.

## Adding a provider

1. **Write the adapter.** Create `server/src/providers/<id>.js`, modelled on
   an existing adapter (`openrouter.js` for an OpenAI-compatible API,
   `anthropic.js` for one with its own event format). Export:
   - `readSettings(env)`: reads the key, base URL and models, using
     `readTierModels(read, 'PREFIX', DEFAULTS)`.
   - `configured(env)`: whether the provider is set up.
   - `create<Name>Provider(settings, { fetch })`, which returns the provider
     object described in `server/src/providers/shared.js`:
     - `id`, `label`, `configured`, `tiers` and `models`
     - honest `capabilities`
     - `streamText(req, signal, { onActivity })`: an async iterator of
       `{type:'delta'}`, `{type:'completed', usage}` and `{type:'error'}`
       events
     - `json(req, signal)`: returns `{ text, usage, model }`

   Throw `ProviderError` for HTTP failures (`httpError()` does this), with
   `transient: true` only for 5xx or 408, so retries stay correct. Call
   `onActivity` for every chunk you read (`tap()` does this) so the idle
   timeout stays accurate. Never log or return the key.
2. **Register it.** In `server/src/providers/index.js`, add the id to
   `PROVIDER_IDS`, then add it to `readProviderSettings` and
   `createProviders`. Add the id to `ROUTE_PROVIDERS` in
   `server/src/validate.js`, and to `PROVIDER_IDS` in
   `src/services/ai/client.ts` so the app accepts it as a choice.
3. **Document the variables** in `server/.env.example`, `server/README.md`
   and this guide.
4. **Test it with stubbed `fetch`** in `server/test/providers.test.js`. The
   shared table there already checks the common cases for every provider: a
   4xx is not transient, a 5xx is, aborting mid-stream works, and network
   errors are handled. Add tests for:
   - request mapping, including images and the schema
   - stream parsing, including usage and finish reasons
   - JSON output and upstream error messages

   Tests must never call the real API.

Routing needs no change: the new provider takes part through its
capabilities and the preference order.

## Tailscale (evaluated)

The tablet has to reach the server. Today that means the same Wi-Fi as the PC,
or a public host behind HTTPS. Tailscale is a third option.

**What it gives**

- A private, encrypted network (WireGuard) between your own devices, wherever
  they are. The tablet reaches the PC at a stable address such as
  `http://my-pc.tailnet-name.ts.net:8787` or `100.x.y.z:8787`, on any
  network.
- No port forwarding, no public IP and no firewall holes on the router. The
  server stays invisible to the internet.
- Traffic between devices is encrypted end to end, even though the server
  speaks plain HTTP. With MagicDNS and `tailscale serve`, it can also get an
  HTTPS name.

**How it fits Emerald**

- Nothing in Emerald changes. Install Tailscale on the PC and the tablet, sign
  both in to the same tailnet, and enter the tailnet address in **Settings →
  AI server**.
- Pairing and authentication stay the same: the existing access token, sent
  as a Bearer token, kept in the Android keystore, checked in constant time.
  Tailscale is an additional layer that limits who can reach the port at all.
- To restrict the server to the tailnet, set `HOST` to the PC's Tailscale
  address, or keep Windows Firewall limited to private networks.

**Costs and limits**

- It needs a Tailscale account, and both devices must be signed in to it. That
  is the user's decision and the user's account; Emerald cannot create it or
  sign in on their behalf.
- It is a third-party coordination service, though traffic between devices is
  peer to peer. The personal plan is free at the time of writing; check the
  current terms.
- The tablet runs a VPN profile while Tailscale is connected.

**Recommendation.** Keep same-Wi-Fi as the default, since it needs no account.
Suggest Tailscale to users who want the tutor away from home without exposing
the server to the internet. It is a setup step for the user, not a code
change, so no Tailscale code or dependency is added. A later pairing screen
can accept a tailnet address like any other URL.
