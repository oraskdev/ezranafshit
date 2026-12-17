# HTTP API

Status: engineering documentation of the current build — professional reviews pending

All routes live under `src/app/api` and are internal to the web client; there is no public API
contract or versioning. Related: [ARCHITECTURE](ARCHITECTURE.md) · [SECURITY](SECURITY.md) ·
[SAFETY](SAFETY.md) · [ADMIN](ADMIN.md) · [DATA_FLOWS](DATA_FLOWS.md) · [VOICE](VOICE.md)

## 1. Conventions

| Topic | Rule |
|---|---|
| Guest authentication | header `X-Session-Credential: <id>.<secret>` returned by session start (`Authorization: Bearer` is accepted as a fallback). It has its own header so it does not collide with the staging Basic-auth gate. |
| Account authentication | cookie `hfy_acct` (HttpOnly, SameSite=Strict, Secure on https, 30 days) |
| Admin authentication | cookie `hfy_admin` (same attributes, 8 hours) + TOTP step; sensitive actions need a password + TOTP re-authentication within the last 5 minutes |
| Webhook authentication | signature header only (`x-signature` or `stripe-signature`) |
| Same-origin rule | every state-changing route except the webhook calls `sameOrigin`: an `Origin` header must match the host of `APP_BASE_URL` or the request host; with no `Origin`, a `Sec-Fetch-Site` other than `same-origin`/`none` is refused. Failure: `403 invalid_origin`. |
| Bodies | JSON validated with zod; default limit 300 KB (`413 payload_too_large`); invalid JSON or schema → `400 bad_request` with up to ten field paths |
| Errors | `{"error":{"code":"<ErrorCode>", ...extra}}` |
| Cache headers | every JSON and stream response: `cache-control: no-store, max-age=0`, `x-robots-tag: noindex`. The proxy also sets `no-store` on all of `/api`. `/api/directory` declares `public, max-age=300` in its handler, but the effective header is `no-store` (asserted by the browser tests). |
| Staging gate | with `STAGING_BASIC_AUTH` set, everything except `/api/health`, `/api/ready` and `/api/payments/webhook` needs HTTP Basic credentials first |

## 2. Error codes (`ErrorCode` in `src/lib/http.ts`)

| Code | HTTP | Code | HTTP |
|---|---:|---|---:|
| `bad_request` | 400 | `payload_too_large` | 413 |
| `invalid_origin` | 403 | `ai_sessions_disabled` | 503 |
| `unauthenticated` | 401 | `voice_disabled` | 503 |
| `session_expired` | 401 | `voice_restricted` | 503 |
| `forbidden` | 403 | `budget_exhausted` | 503 |
| `not_found` | 404 | `country_unavailable` | 403 |
| `conflict` | 409 | `age_confirmation_required` | 400 |
| `duplicate_turn` | 409 | `disclosure_required` | 400 |
| `turn_in_progress` | 409 | `feature_disabled` | 503 (403 on realtime credential) |
| `stale_epoch` | 409 (+ `epoch`) | `mfa_required` | 401 |
| `rate_limited` | 429 (+ `retry-after` on most routes) | `reauth_required` | 403 |
| `unavailable` | 503 | `internal` | only as a stream event |

Guest routes answer `session_expired` when the session entry is gone or past its hard cap, and
`unauthenticated` when the credential is missing, malformed or wrong.

## 3. Routes

Auth column: G = guest credential, A = account cookie, Adm = admin cookie, — = none.

| Method and path | Auth | Request | Success response |
|---|---|---|---|
| POST `/api/session/start` | — (an account cookie, if present, links saved notes) | `channel` text\|voice, `locale` he\|en\|ar\|ru, `country` `[A-Z]{2}`, `style`, `voice`, `speed` 0.7–1.5, `adultConfirmed`, `disclosureAccepted` | `credential`, `context`, `epoch`, `idleExpiresAt`, `hardExpiresAt`, `simulated`, `preferEconomy`, `memoryActive` |
| GET `/api/session/status` | G | — | `idleExpiresAt`, `hardExpiresAt`, `epoch`, `safetyState` (does not extend) |
| POST `/api/session/extend` | G | — | `idleExpiresAt`, `hardExpiresAt` |
| POST `/api/session/end` | G | — | `{ended:true}` even for an unknown session |
| POST `/api/chat/turn` | G | `text` ≤ 8000, `context` ≤ 200000 or null, `turnId` `[A-Za-z0-9_-]{8,64}` | NDJSON stream (§5) |
| POST `/api/voice/turn` | G | multipart: `audio` (≤ 4 MB; webm, ogg, mp4, mpeg, wav, aac), `turnId`, `epoch`, `context` | NDJSON stream (§5) |
| POST `/api/voice/interrupt` | G | optional header `x-interrupt-delay-ms` | `epoch` (incremented) |
| POST `/api/voice/preview` | — | `voice`, `locale`, `speed` | audio bytes of a fixed sample sentence, header `x-simulated` |
| POST `/api/voice/realtime-credential` | G | — | `clientSecret`, `expiresAt`, `model`, `endpoint`, `simulated`, `syntheticTestingOnly:true`; refused in production |
| POST `/api/account/create` | — | `locale`, `country` or null, `explicit:true` | 201 `recoveryCode` (shown once), `createdAt`; sets `hfy_acct` |
| POST `/api/account/login` | — | `recoveryCode` | `{ok:true}`; sets `hfy_acct` |
| POST `/api/account/logout` | cookie | — | `{ok:true}`; clears cookie |
| GET `/api/account` | A (optional) | — | `{account:null}` or `account`, `consents`, `features` |
| DELETE `/api/account` | A | — | `{deleted:true}` |
| POST `/api/account/consent` | A | `kind` memory\|contacts\|location_share, `granted` | `consents`; revoking deletes dependent data |
| GET `/api/account/export` | A | — | `my-data.json` attachment |
| GET `/api/memory` | A | — | `memories` |
| POST `/api/memory` | A | `text` 1–600 (stored limit 300 characters, 50 notes) | 201 `memory` |
| PATCH / DELETE `/api/memory/[id]` | A | `text` / — | `{ok:true}` / `{deleted:true}` |
| GET `/api/contacts` | A | — | `contacts` (masked address), `messagingEnabled` |
| POST `/api/contacts` | A | `label` 1–60, `email`, `locale` | 201 `contact` (status `pending`); sends the verification e-mail |
| DELETE `/api/contacts/[id]` | A | — | `{revoked:true}` (works with messaging off) |
| POST `/api/contacts/preview` | A | `contactId`, `body` (≤ 500 after cleaning), `includeLocation`, `idempotencyKey` `{8,80}` | `preview`: `messageId`, `to`, `body`, `includeLocation`, `status`; nothing is sent |
| POST `/api/contacts/confirm` | A | `messageId`, `body`, `confirmed:true`, `locale`, `location` {lat, lon} or null | `result`: `status` sent\|failed\|pending\|canceled, `duplicate` |
| POST `/api/contacts/cancel` | A | `messageId` | `{canceled:true}` |
| GET `/api/directory?country=IL` | — | — | `country`, `aiSessionsAvailable`, `resources`, `countries`, `generatedAt` |
| POST `/api/events` | — | `type` help_page_view\|help_click\|quick_exit\|disconnect, optional `country`, `language`, `channel` | `{ok:true}`; an anonymous counter, not tied to a session |
| POST `/api/donate/checkout` | — | `kind` one_time\|recurring, `amountMinor` 500–5,000,000, `currency` ILS\|USD\|EUR, `idempotencyKey` `{16,80}` | `checkoutUrl`, `sandbox` |
| POST `/api/payments/webhook` | signature | raw provider event (≤ 200 KB) | `{received:true, duplicate}` |
| POST `/api/payments/sandbox/complete` | — (sandbox provider only) | `providerRef` `sbx_…`, `outcome`, `kind`, `amountMinor`, `currency` | `status`, `duplicate`, `sandbox:true` |
| POST `/api/admin/login` | — | `email`, `password` | `{next:"totp"}`; sets `hfy_admin`; one generic `401` for every failure |
| POST `/api/admin/totp` | Adm (pre-MFA) | `code` 6 digits | `{ok:true}` |
| POST `/api/admin/reauth` | Adm | `password`, `code` | `{ok:true}` |
| POST `/api/admin/logout` | Adm | — | `{ok:true}` |
| POST `/api/admin/action` | Adm + permission (+ re-auth if sensitive) | `action`, `input` (≤ 20 KB) | `result`; see [ADMIN](ADMIN.md) |
| GET `/api/admin/export` | Adm + `export_csv` | query `metric`, `groupBy`, `period`, `filterDim`, `filterValue` | CSV attachment; audited |
| GET `/api/health` | — | — | `{status:"ok"}`, touches no dependency |
| GET `/api/ready` | — | — | `status` ready\|not_ready\|draining, `checks`, `environment`, `simulated`, `flags`; 200 or 503 |

Route-specific errors worth knowing: session start returns `ai_sessions_disabled`,
`age_confirmation_required`, `disclosure_required`, `country_unavailable`, `voice_disabled`,
`voice_restricted` or `budget_exhausted`; turn routes return `duplicate_turn`, `turn_in_progress`,
`bad_request` with `detail: context_rejected`, and (voice) `stale_epoch`, `unsupported_audio`;
contact routes map `messaging_disabled` → `feature_disabled`, `consent_required` and
`location_not_authorized` → `forbidden`, `duplicate_contact`, `already_canceled`, `invalid_state`,
`body_changed` → `conflict`, the rest → `bad_request` with `detail`; the webhook answers `401` for
`missing_signature`, `bad_signature`, `stale_timestamp` and `400` for `bad_payload`.

## 4. Rate limits (`RATE_RULES` in `src/security/ratelimit.ts`)

Fixed windows in the key-value store. "Client" is a keyed hash of the client address that rotates
daily. If the store is unavailable the request is refused.

| Rule | Limit | Subject | Used by |
|---|---|---|---|
| `session_start` | 12 / 10 min | client | session start |
| `turn` | 40 / min | session | chat turn |
| `voice_turn` | 30 / min | session | voice turn |
| `auth` | 10 / 10 min | client | account create, account login |
| `admin_login` | 8 / 15 min | client | admin login, TOTP, re-authentication |
| `contact_send` | 5 / hour | account | contacts confirm |
| `donate` | 10 / 10 min | client | donate checkout |
| `voice_preview` (inline) | 12 / 10 min | client | voice preview |
| `events` (inline) | 60 / min | client | events (over the limit the event is dropped and `{ok:true}` returned) |
| `generic` | 120 / min | — | defined, not used by any route |

Routes without a limit of their own: session status / extend / end, interrupt, realtime credential,
memory, contacts list / enrol / preview / cancel / revoke, consent, export, directory, webhook,
sandbox complete, admin action and export.

## 5. NDJSON streams

`content-type: application/x-ndjson`; one JSON object per line. Every event carries `epoch`.

| Event | Fields | Text | Voice |
|---|---|---|---|
| `transcript` | `text` (what was heard; empty for silence) | — | first event |
| `stt_failed` | — | — | ends the stream |
| `safety` | `state` 0–4, `panel` none\|offer\|urgent, `minor`, `quickExitHint` | yes | yes |
| `delta` | `text`: one screened sentence | yes | not sent |
| `audio` | `index`, `mime`, `data` (base64), `text` | — | one per screened sentence or reviewed reply |
| `tts_failed` | `text` | — | synthesis failed for that sentence |
| `final` | `text`, `source` model\|reviewed, `reviewedKey`, `blockedSentences`, `stop`, `notice` | yes | yes |
| `context` | `context` (re-sealed blob), `idleExpiresAt`, `hardExpiresAt` | yes (+ `seq`) | yes |
| `error` | `code: "internal"` | yes | yes |

`notice` is one of `ai_unavailable`, `safety_fallback`, `budget_limited`, `input_too_long`,
`minor_transition`, `silence` or null. In the voice stream `seq` is a per-response counter starting
at 0 on every event; in the text stream `seq` appears only on `context` and is the session's turn
counter. The client must store the `context` value and send it with the next turn.

Epoch and interruption: the session holds an integer `epoch`. A voice turn must send the current
value or it gets `409 stale_epoch` with the right one. `POST /api/voice/interrupt` increments the
epoch and releases the turn lock; the route of the interrupted turn stops emitting audio once it
sees the newer epoch, and the client discards any event whose `epoch` differs from its own. The text
route stamps events with the epoch but does not require one in the request. A turn that finishes
after the session was ended writes nothing back and sends no `context` event.

## 6. Idempotency and retries

| Key | Scope | Effect of a repeat |
|---|---|---|
| `turnId` | last 20 completed turns of the session | `409 duplicate_turn`. It is recorded when a turn completes: a repeat during the turn gets `turn_in_progress`; a repeat after a failed or aborted turn is processed. |
| contact `idempotencyKey` | per account | the same message row is returned; confirming twice returns `duplicate:true` and delivers once |
| donation `idempotencyKey` | provider | same sandbox reference; forwarded as the Stripe idempotency key |
| webhook event id | `(provider, event_id)` unique | acknowledged with `duplicate:true`, not applied again; status only moves forward (pledged < failed < received < canceled < refunded) |
| e-mail key | `verify:<contact id>`, `msg:<message id>` | passed to the e-mail provider |

Safe to retry: every GET; session end and extend; contact confirm (cancel and revoke are harmless
to repeat and answer `409` / `404` the second time); donate checkout with the same key; the webhook;
a voice turn with the same form (the client retries once after a network error). Not idempotent: account create (each call creates an account), interrupt
(each call increments the epoch), and admin actions that insert rows (`grant.add`,
`sponsorship.add`, `incident.open`) or append to the audit trail. A contact message left `pending`
by a crash is never re-sent; the retention job marks it failed after an hour.
