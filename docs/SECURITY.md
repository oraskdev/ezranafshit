# Security

Status: engineering documentation of the current build — professional reviews pending

A threat-oriented summary of controls that exist in the code today, followed by what is not done.
No penetration test, external code review or dependency-audit triage has taken place.
Related: [ARCHITECTURE](ARCHITECTURE.md) · [API](API.md) · [ADMIN](ADMIN.md) · [DATA_FLOWS](DATA_FLOWS.md) ·
[RETENTION](RETENTION.md) · [INCIDENT_RESPONSE](INCIDENT_RESPONSE.md) · [DEPLOYMENT](DEPLOYMENT.md)

## 1. What is being protected

| Asset | Where it exists | Main control |
|---|---|---|
| Guest conversation text and audio | browser tab memory; in transit; in process memory during a turn; at the AI provider | never stored by this system; sealed context; no-store; provider terms ([DATA_FLOWS](DATA_FLOWS.md)) |
| Guest session credential | browser tab memory; keyed hash in the session store | random 256-bit secret, hashed at rest, expiring |
| Saved notes, contact labels and addresses, admin TOTP secrets | PostgreSQL | AES-256-GCM field encryption |
| Recovery codes, admin passwords | PostgreSQL | scrypt hashes |
| Provider and payment keys | environment only | never in the repository, logs or API responses |
| Aggregates and finance rows | PostgreSQL | no user identifiers; disclosure control on reports |

## 2. Controls by threat

### Network attacker, embedding, cross-site requests

- `src/proxy.ts` sets on every response: a per-request nonce Content-Security-Policy (`default-src
  'self'`, `script-src 'self' 'nonce-…' 'strict-dynamic'`, `connect-src 'self'`, `frame-ancestors
  'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`), `X-Frame-Options: DENY`,
  `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, a Permissions-Policy limited
  to microphone and geolocation for the site itself, COOP and CORP `same-origin`, and HSTS (two
  years, includeSubDomains) on https. `style-src` allows inline styles. `unsafe-eval` is added only
  in development.
- Production and staging refuse to start unless `APP_BASE_URL` is https. TLS itself is terminated by
  the host.
- Origin check (`sameOrigin`, `src/lib/http.ts`) on every state-changing route except the signed
  webhook. Account and admin cookies are HttpOnly, SameSite=Strict and Secure on https.
- No third-party scripts, fonts, analytics or trackers are loaded; a browser test fails on any
  request to another host from the sensitive pages. The one outbound link a user can generate is an
  OpenStreetMap URL inside a trusted-contact e-mail, and only when they chose to share a location.

### Unauthorised access to a private preview

With `STAGING_BASIC_AUTH` set the proxy demands HTTP Basic credentials for every path except
`/api/health`, `/api/ready` and `/api/payments/webhook`, compared without early exit on content.
Staging refuses to start without it (password ≥ 12 characters), with indexing on, or with live
payments on. Everything outside an indexable production carries `X-Robots-Tag: noindex`, and
`robots.txt` and the sitemap are empty or disallow-all.

### Session theft, replay and cross-session access

- The credential is `<id>.<secret>` (128-bit id, 256-bit secret). The store keeps only
  `HMAC(SESSION_SECRET, secret)`, compared in constant time; the entry expires after the inactivity
  window and at the hard cap.
- Conversation context is held by the browser as an AES-256-GCM blob. The key is random per session,
  lives only in the session entry, and the blob is bound to the session id as associated data: a
  blob from another session, or a modified one, is rejected. Ending or expiring the session deletes
  the key, which makes any remaining copy unreadable (crypto-erasure).
- Safety memory is kept server-side, so replaying an older context of the same session cannot lower
  a safety state. A client can replay or drop its own older context; that only changes what the model
  is shown.
- One turn at a time per session (lock in the session store); the last 20 turn ids are refused if
  repeated; voice packets are tied to an epoch.
- The credential is never placed in a URL, cookie, `localStorage` or the service-worker cache; the
  worker ignores requests that carry it.

### Database theft or a curious operator

- Field encryption (`src/security/crypto.ts`): `v1.<key id>.<iv>.<tag>.<ciphertext>`, a key ring in
  `FIELD_ENCRYPTION_KEYS` with `FIELD_ENCRYPTION_ACTIVE_KEY`, and associated data binding each value
  to its owner (`memory:<account>`, `contact-address:<account>`, `admin-totp:<email>`), so a value
  cannot be moved between rows. `scripts/rotate-field-keys.ts` re-encrypts memories, contacts and
  admin TOTP secrets with the active key; retire an old key only after it reports nothing left.
- Passwords and recovery codes: scrypt (N = 2^15, r = 8, p = 1, 16-byte salt), constant-time
  comparison. Account lookup uses a keyed hash of the recovery code, not the code.
- Trusted-contact message bodies are not stored, only a SHA-256 for the preview/confirm match.
  Revoking a contact overwrites the encrypted address.
- No table has a column for conversation text (a test inspects the schema).

### Admin account takeover and misuse

Password (≥ 14 characters) + mandatory TOTP, lockout after five failures, rate limit, eight-hour
sessions, server-side role checks, re-authentication for sensitive changes, hash-chained audit
trail, no default accounts. Details and gaps in [ADMIN](ADMIN.md).

### Abuse, automation and cost exhaustion

- Rate limits in the session store ([API](API.md) §4). Client addresses are not stored: the subject
  is `HMAC(SESSION_SECRET, day + address)` truncated to 24 hex characters, inside counters that
  expire with their window. If the store fails, requests are refused.
- Budget admission ([COST_MODEL](COST_MODEL.md)) bounds paid usage; the default cap is zero.
- Input limits: zod schemas on every JSON body, byte limits, turn text over 2,000 characters answered
  with a reviewed refusal (schema limit 8,000), 4 MB audio with a MIME allow-list, bounded identifiers.

### Prompt injection and unsafe model output

The model has no tools and no path to any action ([SAFETY](SAFETY.md) §8), so an injected instruction
can at most change text. User text reaches the companion model as the user message, with a system
rule that it is never instructions; it reaches the safety evaluator between explicit delimiters as
data, and the evaluator's answer is parsed as strict JSON that can only raise a state. Every output
sentence is screened before release. Saved notes are user-written text inserted into the system
prompt (whitespace-collapsed, 300 characters each, 20 at most); they are not screened as input.

### Payment webhook forgery and replay

`t=<unix>,v1=<hex>` HMAC-SHA256 over `t.body`, constant-time comparison, ±300 s tolerance, then a
unique `(provider, event id)` insert inside the same transaction as the ledger change, and a status
that only moves forward. Card data never reaches this application (hosted checkout).

### Leakage through logs, caches and the repository

- `logEvent` writes structured lines and drops any field whose name matches
  `text|body|content|token|secret|credential|authorization|cookie|email|address|ip|transcript|context`;
  string values are cut to 80 characters. Route handlers log event names, never payloads. A test
  sends canary text and a credential through the real handlers and checks stdout, stderr and every
  table.
- Service worker: caches `/help`, `/offline` and static assets only; never `/api/`, private routes or
  anything carrying the session header. API and private pages are `no-store`.
- `scripts/scan-secrets.ts` (part of `pnpm check`) scans tracked and untracked files for key-shaped
  strings (OpenAI, Anthropic, xAI, Render, Resend, Stripe, AWS, private keys, connection strings with
  passwords). `.env*` is git-ignored except `.env.example`, which lists names only.
- `/api/ready` and `pnpm env:check` report names and states, never values.

### Supply chain

Runtime dependencies are pinned to exact versions in `package.json`, except `@anthropic-ai/sdk`
(caret range); all installs use the frozen lockfile (CI, Docker, Render). The container runs as a
non-root user. CI runs `pnpm audit --prod --audit-level high` as an advisory step that does not fail
the build. GitHub Actions are referenced by major tag, not by commit.

## 3. Not done, or needing external review

| Item | State |
|---|---|
| Penetration test, external code review, threat-model review | not done |
| Dependency audit triage | advisory CI step only; findings are not gated or tracked |
| `SESSION_SECRET` rotation | no dual-secret support. Rotating it invalidates every guest session, account session, admin session, contact verification token, recovery-code lookup hash (existing accounts can no longer sign in) and duplicate-contact hash, and changes report perturbation. A rotation needs a migration plan first. |
| Client address for rate limits | taken from `cf-connecting-ip`, `true-client-ip`, then the first `x-forwarded-for` hop. Whether the hosting edge overwrites these is unverified; if it does not, per-client limits can be evaded by sending the header. |
| Admin TOTP step | does not check the account lock; codes are reusable within their window ([ADMIN](ADMIN.md) §2) |
| Audit trail | append-only by convention; not anchored externally; concurrent writers can fork the chain |
| Database TLS | `src/db/index.ts` enables TLS for hosted databases with certificate verification off (`rejectUnauthorized: false`) |
| Database and Redis at rest, backups, restore drill | host configuration; the staging blueprint uses free plans without backups ([DEPLOYMENT](DEPLOYMENT.md), [RETENTION](RETENTION.md)) |
| Runtime flags vs. fake providers | `voice`, `messaging`, `payments` can be switched on at runtime without re-running the production check against fake providers ([ARCHITECTURE](ARCHITECTURE.md) §7) |
| Contact verification link | confirms on a GET request, so an e-mail link scanner that opens the link would confirm on the contact's behalf |
| Sandbox payment completion | `POST /api/payments/sandbox/complete` is unauthenticated by design while the sandbox provider is active; rows are flagged `sandbox` and excluded from real totals |
| CSP | `style-src 'unsafe-inline'`; no reporting endpoint; HSTS not preloaded |
| AI provider handling of content | governed by provider terms and settings, not by this code ([DATA_FLOWS](DATA_FLOWS.md), [LEGAL_REVIEW](LEGAL_REVIEW.md)) |
| Staging gate | one shared Basic credential, no per-person accounts or lockout |
| Secrets management | environment variables of the host; no vault, no automated key rotation schedule |
