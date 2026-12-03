# Desktop API (v1)

Base URL: `https://<admin-domain>/api/v1`. All bodies are JSON.

**Errors** always look like this, with a message that is safe to show the candidate:

```json
{ "error": { "code": "insufficient_minutes", "message": "Not enough hours left." } }
```

**Auth:** every route except `auth/*` needs `Authorization: Bearer <accessToken>`.

| Status | Code | What the app should do |
|---|---|---|
| 401 | `token_expired` | Call `auth/refresh` and retry once |
| 401 | `revoked`, `invalid_refresh` | Delete stored tokens and show the access-code screen |
| 409 | `no_session` | Start a session first (AI and speech routes) |
| 503 | `key_missing`, `key_rejected` | Show "Service unavailable, contact your admin" |

## Sign in once

### `POST /auth/redeem`

Request:

```json
{ "code": "K7QM-2XPA-9RTD", "deviceId": "stable-machine-id" }
```

Response:

```json
{
  "accessToken": "…",
  "expiresIn": 900,
  "refreshToken": "…",
  "user": { "id": "…", "name": "Priya Mehta", "email": "priya@…" },
  "allowOwnKeys": false
}
```

- Store `refreshToken` encrypted with `safeStorage` in the main process.
- `deviceId` must stay the same across launches (8–128 characters: letters, digits, `. _ : -`).
- Errors:
  - `invalid_code` (401)
  - `device_mismatch` (403)
  - `rate_limited` (429, more than 10 tries per 15 minutes per IP)

`allowOwnKeys` is the admin's per-candidate switch. When it's `true`, the desktop app shows the API keys section in Settings; otherwise that section is hidden.

### `POST /auth/refresh`

Request:

```json
{ "refreshToken": "…", "deviceId": "…" }
```

Response: `{ accessToken, expiresIn, refreshToken }`.

**Refresh tokens rotate:** always save the new `refreshToken`. Reusing an old one fails.

### `GET /me`

Response:

```json
{
  "user": { "id": "…", "name": "…", "email": "…" },
  "allowOwnKeys": false,
  "minutesLeft": 154,
  "minutesUsed": 66,
  "runningSession": null,
  "settings": {
    "answerModel": "claude-sonnet-4-5",
    "fastModel": "claude-haiku-4-5",
    "sttModel": "nova-3",
    "voice": "aura-2-thalia-en"
  }
}
```

## Metering

### `POST /usage/start`

Request:

```json
{ "kind": "live", "title": "Acme · Backend engineer" }
```

`kind` is `"live"` or `"mock"`.

Response:

```json
{ "usageId": "uuid", "minutesLeft": 153, "heartbeatSeconds": 60, "settings": { … } }
```

- Charges the first minute.
- Needs at least the minimum set in Settings (6 minutes by default). Otherwise: `insufficient_minutes` (402).
- Only one session at a time: `session_running` (409).

### `POST /usage/heartbeat`

Request:

```json
{ "usageId": "uuid" }
```

Response:

```json
{ "status": "running", "minutesLeft": 9, "endedBy": null, "warning": "low" }
```

- Send every 60 s. Retries are safe: the server never charges more than once per 55 s.
- `warning`:
  - `"low"`: 10 minutes or less left
  - `"critical"`: 2 minutes or less left
- `status: "ended"` with `endedBy: "credits"` means hours ran out: stop the session and show the out-of-hours screen.
- Sessions with no heartbeat for 3 minutes are closed by the server (`endedBy: "timeout"`).

### `POST /usage/end`

Request:

```json
{ "usageId": "uuid", "answerCount": 12, "mockScore": 78, "mockReport": { … } }
```

Everything except `usageId` is optional.

Response: `{ "minutesLeft": 140 }`. It's idempotent: calling it twice is safe.

The admin panel reads these `mockReport` keys when present:

- `summary` (string)
- `strengths` (string[])
- `improvements` (string[])
- `categoryScores` (`{ [category]: number }`)

### `POST /usage/:usageId/messages`

Request:

```json
{
  "messages": [
    { "seq": 1, "type": "transcript", "speaker": "them", "text": "Tell me about yourself", "at": "2026-12-02T10:00:03.000Z" },
    { "seq": 2, "type": "answer", "question": "Tell me about yourself", "text": "…", "at": "2026-12-02T10:00:05.000Z" }
  ]
}
```

Response: `{ "inserted": 2 }`.

- At most 200 messages per batch.
- `seq` must be unique and increasing within a session.
- Re-sent messages (same `seq`) are ignored, so retries are safe.
- `speaker` is `"them"` (interviewer) or `"you"` (candidate).
- Admins watching the session see new lines live.

## AI and speech

These routes need a running session.

### `POST /anthropic/v1/messages`

A Claude Messages API proxy. Point the Anthropic SDK at it:

```ts
new Anthropic({
  baseURL: `${API}/api/v1/anthropic`,
  apiKey: 'unused',
  defaultHeaders: { Authorization: `Bearer ${accessToken}` }
})
```

- The **server picks the model** from Settings. Send the header `x-cc-model-role: fast` for the fast model (question detection); otherwise the answer model is used.
- `max_tokens` is capped at 4096.
- Streaming (`stream: true`) is passed through unchanged.
- Rate limit: 120 requests per minute per candidate.

### `POST /deepgram/token`

Response:

```json
{ "accessToken": "…", "expiresIn": 30, "sttModel": "nova-3", "voice": "aura-2-thalia-en" }
```

Open the Deepgram WebSocket directly with the header `Authorization: Bearer <accessToken>` within 30 seconds. The connection stays open after the token expires. Get a new token for every (re)connect: live sessions need two, one for the mic and one for system audio.

### `POST /deepgram/speak`

A fallback text-to-speech proxy, for when Deepgram rejects the token for `/v1/speak`.

Request:

```json
{ "text": "…", "voice": "aura-2-thalia-en", "sampleRate": 24000 }
```

Response: a stream of raw 16-bit PCM (`linear16`, no container).
