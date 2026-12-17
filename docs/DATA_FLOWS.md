# Data flows

Status: engineering draft — not reviewed by counsel, a security reviewer or clinicians. Describes the code as of 2026-12-17.

Ezra Nafshit (עזרה נפשית, `ezranafshit.com`) is an AI listening service. It is not therapy, not a medical service and not a monitored rescue service. This document maps where data goes. Anything that depends on a vendor contract or a hosting setting is marked **TO VERIFY**; nothing here is a promise of anonymity, confidentiality or zero retention.

Related: [RETENTION.md](RETENTION.md) · [LEGAL_REVIEW.md](LEGAL_REVIEW.md) · [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md) · [FUNDING.md](FUNDING.md) · [DECISIONS.md](DECISIONS.md)

## 1. Overview

```
Browser tab ──HTTPS──> host edge/proxy ──> Next.js app (src/proxy.ts, route handlers)
   │  memory only: credential,                │
   │  sealed context, messages                ├─> Redis (prod) / process memory (dev): session metadata + sealing key
   │  cookies: display prefs,                 ├─> PostgreSQL: accounts, encrypted memory/contacts, aggregates, admin, finance
   │  account/admin session                   ├─> AI providers: LLM, safety evaluator, STT, TTS (text / audio of the turn)
   │  SW cache: /help, /offline, static       ├─> e-mail provider (trusted-contact messages only)
   └──(donor only)──> payment provider <──────┴─> payment provider (checkout creation; signed webhooks back)
```

## 2. Flow table

| # | Flow | Data category | Purpose | Where it lives | Region | Retention | Deletion | Who can access |
|---|---|---|---|---|---|---|---|---|
| 1 | Browser tab (guest) | Session credential (sent in the `x-session-credential` header), sealed context blob, visible messages | Run the conversation | JS memory of the tab only (`src/components/Conversation.tsx`); never cookie, `localStorage`, `sessionStorage` or IndexedDB | User device | Until refresh, tab close, end, quick exit or expiry | Automatic; quick exit also replaces the page with `/exit` | The person at the device |
| 2 | Browser cookies | `hfy_locale`, `hfy_theme`, `hfy_text`, `hfy_motion`, `hfy_country` (plain); `hfy_acct` (HttpOnly, SameSite=Strict, opaque token) only after explicit account creation; `hfy_admin` for admins | Display preferences; optional sign-in | Browser cookie jar | User device | Prefs 1 year; account 30 days; admin 8 hours | Browser controls; logout clears session cookies | Device user; server reads them |
| 3 | Service worker cache (`public/sw.js`) | `/help`, `/offline`, static assets, icon | Offline help | Cache Storage `hfy-v1` | User device | Until cache version changes | Browser "clear site data" | Device user |
| 4 | Browser → server, text turn (`POST /api/chat/turn`) | Message text (≤ 8,000 chars accepted; anything over 2,000 gets a fixed "too long" reply and is not sent to the model), sealed context, turn id | Generate a reply | Request memory only | Host region — TO VERIFY | Duration of the request | n/a (not persisted) | Server process |
| 5 | Browser → server, voice turn (`POST /api/voice/turn`) | One utterance of audio (≤ 4 MB), sealed context | Transcribe and reply | Request memory only; "never written anywhere" by this app | Host region — TO VERIFY | Duration of the request | n/a | Server process |
| 6 | Host edge / proxy | TLS termination, IP address, URL path and query, user agent | Routing, platform protection | Hosting platform (Render per [DECISIONS.md](DECISIONS.md) D1) | TO VERIFY | Platform request-log retention — TO VERIFY | Per platform | Platform staff; project owners with platform access |
| 7 | Server → LLM provider (`LLM_PROVIDER`: openai / anthropic / xai) | System prompt, saved memory facts (only with account + `memory` consent + flag), sealed-context history (≤ 24 messages / 12,000 chars), current message | Generate the reply | Provider | TO VERIFY per contract | TO VERIFY (abuse-monitoring retention, training opt-out, Zero Data Retention eligibility) | Per provider | Provider under its terms |
| 8 | Server → safety evaluator (`SAFETY_EVAL_PROVIDER`) | Current message (≤ 2,000 chars) + last 6 messages (≤ 600 chars each) | Structured risk classification that can only raise the state | Provider | TO VERIFY | TO VERIFY | Per provider | Provider |
| 9 | Server → STT provider (`STT_PROVIDER`: openai) | Utterance audio, locale | Transcription | Provider | TO VERIFY | TO VERIFY | Per provider | Provider |
| 10 | Server → TTS provider (`TTS_PROVIDER`: openai) | Text of each released reply sentence, voice id, speed. Voice preview sends a fixed sample sentence only | Speech synthesis | Provider | TO VERIFY | TO VERIFY | Per provider | Provider |
| 11 | Live call path (`FLAG_REALTIME_VOICE`) | Browser sends audio directly to the speech provider using a 60-second client secret; the provider's transcript of each caller turn is sent by the browser to the site's safety gate, assessed and dropped; token counts of the call are reported by the browser for the spend meter | On for the private staging site since 2026-12-17; rejected in production and for a disclosed minor | Provider | TO VERIFY | TO VERIFY | Per provider | Provider |
| 12 | Session store: Redis in production, process memory otherwise (`src/session/store.ts`) | Key `hfy:gs:<id>`: hashed secret, per-session sealing key, timestamps, locale, country, channel, style, voice, speed, disclosure version, safety state/category/minor flag, turn count, last 20 turn ids, counters, account id if signed in. **No message content** | Authenticate turns, hold the key that opens the context, carry safety state | Redis | TO VERIFY | TTL = min(inactivity, time to hard cap); see [RETENTION.md](RETENTION.md) | Deleted on end; key loss makes any copy of the context unreadable | Server; anyone with Redis access. Redis persistence/backups must be off — TO VERIFY |
| 13 | Rate-limit and lock keys | `hfy:rl:<rule>:<subject>:<window>` where subject is a keyed hash of date + IP (rotates daily), a session id, or an account id; `hfy:lock:<sessionId>` | Abuse and cost control; one turn at a time | Redis | TO VERIFY | Window length (60 s – 1 h); lock 90 s | Expiry | Server |
| 14 | PostgreSQL, identity (`0001_core`) | `accounts` (scrypt hash + keyed lookup of the recovery code, locale, country), `account_sessions` (token hash), `consents`, `consent_versions` | Optional account without name, e-mail or phone | Database | TO VERIFY | Until the person deletes the account | Hard delete with cascade (`deleteAccount`) | App; DB administrators |
| 15 | PostgreSQL, memory | `memories.ciphertext` (AES-256-GCM, key id, AAD bound to account) — facts the person typed and chose to save (≤ 50 × 300 chars) | Recall in later conversations | Database | TO VERIFY | Until deleted | Per item, on consent revocation (all), or with the account | Plaintext only via the account session; ciphertext to DB admins; plaintext to anyone holding DB + `FIELD_ENCRYPTION_KEYS` |
| 16 | PostgreSQL, contacts | `contacts` (encrypted label and e-mail, keyed hash of the e-mail, status, hashed verification token), `contact_messages` (status, SHA-256 of body, location flag, provider reference, short error code — **no body, no coordinates**) | Trusted-contact workflow | Database | TO VERIFY | See [RETENTION.md](RETENTION.md) | Revocation blanks the address; consent revocation and account deletion remove rows | As row 15 |
| 17 | PostgreSQL, aggregates (`0002_operations`) | `usage_buckets`, `latency_histograms`, `cost_buckets`: hourly counters by country, language, channel, metric, simulated flag. No session id, account id, IP or text | Dashboard, budget, transparency page | Database | TO VERIFY | 25 / 13 months / kept | Retention job | Admin roles (in breakdowns and filtered views `src/reporting/reports.ts` suppresses cells below 5 and adds a small fixed perturbation of at most ±2 to the rest; unfiltered totals are exact); `/transparency` shows two monthly totals |
| 18 | PostgreSQL, administration | `admin_users` (e-mail, scrypt hash, encrypted TOTP secret, role), `admin_sessions`, `audit_events` (hash-chained; actor e-mail, action, target, redacted detail), `feature_flags`, `config_history`, `prompt_versions`, `release_approvals`, `incidents`, `resource_entries`, `country_policies`, `article_reviews`, `pricing_versions`, `budgets`, `budget_alerts`, `invoice_reconciliations` | Operations, review gates, audit | Database | TO VERIFY | Kept | Manual | Admin roles per `ROLE_PERMISSIONS` in `src/admin/auth.ts` |
| 19 | PostgreSQL, finance schema (`0003_finance`) | `finance.donations` (provider reference, kind, amount, currency, status, sandbox flag), `finance.webhook_events` (event id, payload hash), `sponsorships`, `grants`, `funding_goals`, `allocations`, `consumption`. No foreign key or column refers to accounts, sessions or usage | Funding ledgers | Database, separate schema | TO VERIFY | See [RETENTION.md](RETENTION.md) | Manual; webhook events pruned | `finance`, `auditor`, `owner` roles |
| 20 | Application logs (`logEvent` in `src/lib/http.ts`) | JSON lines to stdout: timestamp, level, event name, short safe fields. Field names matching text/body/content/token/secret/credential/authorization/cookie/email/address/ip/transcript/context are dropped. Call sites today: `chat_turn_failed`, `voice_turn_failed`, `webhook_rejected`; scripts print counts | Diagnose failures | Host log stream | TO VERIFY | Host log retention — TO VERIFY | Per host | People with host access |
| 21 | Traces and crash reports | **None integrated.** No Sentry, OpenTelemetry, session replay, analytics, advertising pixel or third-party script; CSP `connect-src 'self'` (plus `api.openai.com` only when the realtime test flag is on) | — | — | — | — | — | — |
| 22 | Page counts (first party) | Path of a public page, host of the referring page or a campaign tag, interface language; the address and user agent are used once to form a keyed hash | Counting visitors, page views and sources without any third party | Volatile store: the hash and its random key, one day. Database: totals only (`traffic_daily`) | 26 hours for the hash; totals kept | Not linked to a person, a device or a conversation | Hosting provider | Hosting region |
| 22 | Database backups | Everything in rows 14–19, including ciphertext | Disaster recovery | Database vendor | TO VERIFY | Target: encrypted, expire ≤ 35 days — must be configured and evidenced, TO VERIFY | Expiry; see restore handling in [RETENTION.md](RETENTION.md) | Vendor; owners with restore rights |
| 23 | Server → e-mail provider (`EMAIL_PROVIDER`: resend) | Recipient address, subject, body: (a) verification request to a prospective contact, or (b) the message the person wrote, previewed and confirmed, optional one-time location link, fixed footer; idempotency key `verify:<contactId>` / `msg:<messageId>` | Trusted-contact workflow | Provider | TO VERIFY | Provider message-log retention — TO VERIFY | Per provider | Provider; the recipient |
| 24 | Donor → payment provider (`PAYMENT_PROVIDER`: stripe; sandbox locally) | Card and donor details are entered on the provider's hosted page and never reach this app. The app sends kind, amount, currency, idempotency key, return URLs | Donation | Provider | TO VERIFY | Per provider and financial-record law — TO VERIFY | Per provider | Provider |
| 25 | Payment provider → server (`POST /api/payments/webhook`) | Signed event: event id, provider reference, type, amount, currency, time | Update the donation ledger exactly once | `finance.donations`, `finance.webhook_events` | As row 19 | As row 19 | As row 19 | As row 19 |

## 3. Notes that change the risk picture

- **Sealed context (D3).** The conversation history is encrypted with a per-session key (AES-256-GCM, AAD `ctx:<sessionId>`) and handed back to the tab after every turn. The server keeps only the key, inside the volatile session entry. When the entry is deleted or expires, the blob cannot be opened. The plaintext exists on the server only while a turn is being processed.
- **Provider processing is the main exposure.** Every non-reviewed turn sends message text (and, for voice, audio) to third parties that are probably outside Israel. Retention, training use and regional processing are governed by contracts that have not been verified. The privacy page (`src/content/pages.ts`) says the provider's identity and retention will be published before public opening.
- **Anthropic adapter.** For certain model ids it requests the provider's server-side refusal fallback (`src/providers/anthropic.ts`), which lets the provider answer with another of its own models. Data still goes to one vendor.
- **IP addresses.** The application never writes an IP address to the database or its logs. It derives a keyed hash (HMAC with `SESSION_SECRET` over date + address, truncated) for rate-limit counters that live at most one hour. The hosting platform and any CDN in front of it see and may log real IP addresses — TO VERIFY.
- **Sensitive URLs.** Message text never travels in a URL. Three URL shapes still carry meaning in host access logs: `/contacts/verify?token=…` (single-use token, stored only as a hash, invalid after use or 7 days), `/resources/<locale>/<slug>` (the article topic), and `/help`. Referrer-Policy is `no-referrer`.
- **Session metadata is not content, but it is sensitive.** The Redis entry holds a safety state (0–4), a category such as `self_harm`, a "minor disclosed" flag and, for signed-in people, the account id. It lives for the session only.
- **Location.** Coordinates are requested by the browser only when the person asks to include location for one specific message and holds the `location_share` consent. They pass through the request, are rounded to 5 decimals, placed in the e-mail as an OpenStreetMap link, and are not stored. The recipient's click on that link goes to a third-party site.
- **Finance isolation.** Checkout creation carries no account, session or cookie-derived identifier; `finance.*` has no reference to any other schema.
- **Admins cannot read conversations** because none are stored. No admin screen reads `memories` or `contacts`.

## 4. What is never stored

"Stored" means written by this application to PostgreSQL, Redis, files or its own logs. Third-party retention is separate and TO VERIFY.

| Item | Status in code |
|---|---|
| Guest or account conversation text, AI replies, transcripts | Not stored. No transcript table exists (`migrations/0001_core.up.sql`) |
| Raw microphone audio, synthesised audio | Processed in request memory only |
| Plaintext conversation context on the server between turns | Not held; only the sealing key is |
| IP addresses, device identifiers, fingerprints, user-agent strings | Not stored by the application (host logs: TO VERIFY) |
| Name, phone number, e-mail address or date of birth of a user | Never collected |
| Location coordinates | Not stored; sent once inside a confirmed e-mail |
| Body of a trusted-contact message | Only its SHA-256 (a short default text is recognisable from its hash) |
| Recovery codes, session tokens, verification tokens, admin passwords in plaintext | Only scrypt or keyed-HMAC hashes |
| Card numbers, donor names, donor e-mail addresses | Never received |
| Per-session or per-person usage rows; counts of unique people | Not recorded; aggregates are hourly buckets |
| Link between a donation and a user, session or conversation | No such column or key exists |

## 5. Canary verification

Purpose: prove with synthetic marker strings that content and secrets do not reach places that persist. All of it runs against fake providers and an in-process database; it says nothing about vendors or the hosting platform.

| Check | Where | What it asserts |
|---|---|---|
| Transcript canary in logs and database | `tests/integration/world.test.ts` ("never writes conversation text or credentials to logs or to the database") | Runs two text turns containing a unique marker, one of them an urgent-risk sentence, through the real route handlers while `captureLogs` (`tests/helpers.ts`) records stdout, stderr and `console.*`; then `dumpAllText` serialises every row of every table in the `public` and `finance` schemas. The marker and the risk sentence are absent from both, while the aggregate `turn` counter did increase |
| No transcript-shaped schema | same file ("has no table that could hold guest transcripts") | No table or column name in either schema matches transcript, utterance, message text, conversation, chat log or audio |
| Cross-session isolation | same file ("rejects another session's context, duplicate turns and foreign origins") | A sealed context from another session is rejected |
| Browser storage and caches | `tests/e2e/guest.spec.ts` (first guest test) | After a text → voice → text conversation containing a marker: `localStorage`, `sessionStorage`, `document.cookie`, every Cache Storage entry (URLs and text/JSON bodies) and the IndexedDB database list contain neither the marker nor a later message, and no `/api/`, `/chat` or `/talk` URL is cached. The only cookies are the five preference cookies |
| Refresh and another session | same test | After reload the start screen is back and the marker is gone; a second browser context cannot see it |
| Quick exit | `tests/e2e/guest.spec.ts` ("quick exit") | `/api/session/end` is called; the neutral page contains neither the marker nor the brand name, icon or manifest; back and forward navigation do not restore the conversation |
| Session revocation | `tests/e2e/guest.spec.ts` ("ending a conversation revokes the session on the server") | A turn sent with the old credential after ending gets 401 |
| Offline cache contents | `tests/e2e/public.spec.ts` (offline help test) | Cached paths include no API, chat, talk, memory, contacts, admin, settings or donate route |
| Third-party requests | `tests/e2e/public.spec.ts` ("no third-party requests are made on sensitive pages") | Every request during page visits and a conversation goes to the app's own host |
| Indexing and caching headers | `tests/e2e/public.spec.ts` ("nothing is indexable … private pages are never cached") | `noindex` and `no-store` on private routes |
| Secrets in the audit trail | `tests/integration/payments-admin.test.ts` ("keeps a tamper-evident audit trail without secrets") | Detail keys such as `password` and `api_key` are stored as `[redacted]`; tampering breaks the chain check |
| Finance isolation | `tests/integration/payments-admin.test.ts` | No finance column name suggests an account, session, user, card, e-mail or IP |
| Credential-shaped strings in the repository | `pnpm scan:secrets` (`scripts/scan-secrets.ts`) | No tracked or untracked file matches known key formats |

Not covered yet (each needs a test before the requirement can be called fully verified):

- The session credential itself is not asserted absent from logs, although the first test's title says so.
- No scan of the session store (Redis or memory) for the marker.
- No canary for the voice path (audio bytes, transcript) or for provider-failure and internal-error paths.
- No secret canary: environment secrets set to marker values and searched for in responses, logs, `/api/ready` output and CSV exports.
- No memory/contact canary proving that saved text appears only as ciphertext in the database and in that account's own export.
- Nothing here can observe AI, e-mail or payment vendors, or the hosting platform's request logs.
