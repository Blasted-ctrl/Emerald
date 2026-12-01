# Emerald server

A small AI backend for the Emerald study app. It keeps your OpenAI API key on
your computer (or a server you control) and forwards the app's requests to the
OpenAI Responses API. The tablet app never sees the key; it only knows the
server's URL and an access token you choose.

- No dependencies: plain Node.js (22.9 or newer), nothing to `npm install`.
- Nothing is stored: requests are sent to OpenAI with `store: false`, and the
  server logs only one line per request (method, path, status, duration, model
  tier, token counts). It never logs prompts, images or keys.

## Setup

1. Open a terminal in this `server` folder.
2. Copy the example config:

   ```powershell
   Copy-Item .env.example .env
   ```

3. Open `.env` and set `OPENAI_API_KEY` to your OpenAI API key.
4. Generate an access token and paste it into `.env` as `EMERALD_ACCESS_TOKEN`:

   ```powershell
   npm run token
   ```

   Keep this token handy; you will enter it in the app too.

## Run

```powershell
npm start
```

The server listens on port 8787 and prints the addresses the tablet can use.
Use `npm run dev` instead to restart automatically when you edit the code.
From the project root, `npm run server` does the same as `npm run dev` here.

Check that it works by opening <http://localhost:8787/health> on the PC. You
should see `{"ok":true,"configured":true}`. If `configured` is `false`, the
OpenAI key is missing from `.env`.

## Connect the tablet

The PC and the tablet must be on the same Wi-Fi network.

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

## Deploying elsewhere

The server runs on any Node.js host (a VPS, Render, Railway, Fly.io and so on).
Set the same variables (`OPENAI_API_KEY`, `EMERALD_ACCESS_TOKEN`, and optionally
`PORT`, `HOST`, the model variables) as environment variables in the host's
settings rather than uploading a `.env` file, and start it with
`node src/index.js`. Put it behind HTTPS when it is reachable from the
internet, since the access token travels in every request.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `OPENAI_API_KEY` | (none) | Your OpenAI key. Without it AI requests return 503. |
| `EMERALD_ACCESS_TOKEN` | (none, required) | Token the app sends as `Authorization: Bearer <token>`. |
| `OPENAI_MODEL_STANDARD` | `gpt-6.2-sol` | Model for the `standard` tier. |
| `OPENAI_MODEL_FAST` | `gpt-6-luna` | Model for the `fast` tier. |
| `OPENAI_MODEL_BEST` | `gpt-6.2-astra` | Model for the `best` tier. |
| `PORT` | `8787` | Port to listen on. |
| `HOST` | `0.0.0.0` | Address to listen on (`127.0.0.1` = this PC only). |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | OpenAI API base URL. |

## API

All errors are JSON: `{ "error": { "message": "..." } }`. Upstream failures
also include `upstreamStatus` (the HTTP status OpenAI returned).

| Status | Meaning |
| --- | --- |
| 400 | Invalid request body; the message says what is wrong. |
| 401 | Missing or wrong access token. |
| 404 | Unknown path or method. |
| 413 | Body larger than 25 MB. |
| 429 | More than 60 requests per minute from one IP (see `Retry-After`). |
| 502 | OpenAI returned an error (its message is passed through) or invalid output. |
| 503 | `OPENAI_API_KEY` is not configured. |
| 504 | OpenAI did not respond within 120 seconds. |

### `GET /health`

No token needed. Returns `{ "ok": true, "configured": true }`. With a valid
token it also returns `"models": { "standard": "...", "fast": "...", "best": "..." }`.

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
  "reasoning": "medium"
}
```

- `model`: `standard`, `fast` or `best`.
- `instructions`: optional system prompt, up to 20,000 characters.
- `messages`: 1 to 100 messages, the last one from `user`. Text parts must be
  non-empty. Images (PNG, JPEG or WebP base64 data URLs) only in `user`
  messages, at most 20 per request.
- `reasoning`: optional, `low`, `medium` or `high`.

The response is a Server-Sent Events stream (`text/event-stream`):

```
data: {"type":"delta","text":"Photosynthesis is"}

data: {"type":"done","model":"gpt-6.2-sol","usage":{"inputTokens":120,"outputTokens":48}}
```

If something fails after the stream started, the last event is
`{"type":"error","message":"..."}`. Lines starting with `:` (`: ping`) are
keep-alive comments sent every 15 seconds and can be ignored. Errors that
happen before the stream starts (validation, auth, OpenAI rejecting the
request) are returned as normal JSON error responses with the status above.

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

The schema is sent to OpenAI in strict mode, so it must follow OpenAI's
structured-output rules (every property listed in `required`,
`additionalProperties: false`). Returns:

```json
{ "data": { "cards": ["..."] }, "model": "gpt-6-luna", "usage": { "inputTokens": 80, "outputTokens": 30 } }
```

## Tests

```powershell
npm test
```

The tests run against a fake OpenAI server; they never call the real API.
