# Architecture

Status: engineering documentation of the current build — professional reviews pending

Ezra Nafshit (עזרה נפשית) is a single Next.js 16 application (App Router, TypeScript, Node 22) with
PostgreSQL for durable data and a key-value store for volatile session coordination. It is an AI
listening service. It is not therapy, not a medical service and not a monitored rescue service, and
nothing in the architecture gives the language model a way to act in the world.

Related: [PRODUCT](PRODUCT.md) · [SAFETY](SAFETY.md) · [API](API.md) · [SECURITY](SECURITY.md) ·
[ADMIN](ADMIN.md) · [COST_MODEL](COST_MODEL.md) · [TESTS](TESTS.md) · [DATA_FLOWS](DATA_FLOWS.md) ·
[RETENTION](RETENTION.md) · [DECISIONS](DECISIONS.md) · [DEPLOYMENT](DEPLOYMENT.md) · [VOICE](VOICE.md)

## 1. Module map

| Module (`src/…`) | Responsibility | Main typed boundary |
|---|---|---|
| `config/env.ts` | zod validation of every environment variable; production/staging rules | `Env`, `validateEnv`, `getEnv`, `isSimulated` |
| `config/flags.ts` | kill switches: env defaults + audited runtime overrides | `FlagKey`, `Flags`, `getFlags` |
| `config/brand.ts` | the only place brand strings, domain and e-mail identity live | `Brand` |
| `db/` | PostgreSQL (`pg`) or in-process PGlite behind one interface; migration runner | `Db`, `Queryable`, `migrate` |
| `security/crypto.ts` | tokens, HMAC, scrypt, AES-256-GCM field encryption + key ring, sealing, TOTP | `encryptField`, `sealWithKey`, `verifyTotp` |
| `security/ratelimit.ts` | fixed-window limits on hashed client keys or session ids | `RATE_RULES`, `rateLimit` |
| `session/store.ts` | volatile guest sessions in the key-value store | `GuestSession`, `KeyValueStore` |
| `session/context.ts` | sealed conversation context held by the browser | `ConversationContext`, `sealContext`, `openContext` |
| `session/service.ts` | admission of a new session, release gate, turn lock, turn commit | `startSession`, `releaseApproved`, `acquireTurnLock`, `commitTurn` |
| `safety/` | deterministic lexicon engine, reviewed responses, output screening | `SafetyAssessment`, `routeReviewed`, `screenOutput` |
| `conversation/` | the turn pipeline and versioned prompts | `runTurn` (async generator of `TurnEvent`), `TurnOutcome` |
| `providers/` | LLM / STT / TTS / safety-evaluator / realtime adapters and fakes | `Providers`, `LlmProvider`, `UsageRecord`, `ProviderError` |
| `voice/client.ts` | browser capture, voice-activity detection, playback queue | `Capture`, `PlaybackQueue`, `readNdjson` |
| `consent/accounts.ts` | optional accounts (recovery code only), consents, export, deletion | `Account`, `ConsentKind` |
| `memory/` | user-saved notes, encrypted per account | `MemoryItem`, `MemoryError` |
| `contacts/` | trusted contacts: enrol, verify, preview, confirm, revoke; e-mail boundary | `ContactView`, `SendResult`, `EmailProvider` |
| `payments/` | hosted checkout, signed webhooks, donation ledger, planning calculator | `PaymentProvider`, `PaymentEvent`, `applyEvent` |
| `reporting/` | aggregate counters, latency histograms, usage costing, budget, reports | `recordMetric`, `recordUsage`, `BudgetStatus`, `detail` |
| `admin/` | roles, login + TOTP, re-authentication, action table, audit chain | `Permission`, `ACTIONS`, `audit` |
| `countries/` | typed country packs and the help directory (IL is the only pack with entries) | `CountryPack`, `ResourceEntry`, `countryActivation` |
| `resources/` | database review overlay on packs; serialisable view for the UI | `ResourceOverlay`, `ResourceView` |
| `content/` | resource-centre articles (files) and static page copy | `Article`, `ArticleStatus` |
| `i18n/` | four catalogues (he, en, ar, ru) with review status | `Locale`, `MessageKey`, `availableLocales` |
| `app/api/**` | route handlers ([API](API.md)) | zod schemas per route, `ErrorCode` |
| `app/(site)`, `app/(bare)` | server-rendered pages; `(bare)/exit` is the neutral quick-exit screen | — |
| `proxy.ts` | staging gate, CSP nonce, security headers, noindex, no-store | self-contained by design |

Boundaries are plain TypeScript interfaces. Providers are selected only by configuration
(`providers/index.ts`); model names are never written in code.

## 2. Request path of a text turn

```
browser tab ──POST /api/chat/turn {text, context, turnId}──▶ proxy.ts (gate, headers)
  1 sameOrigin                       403 invalid_origin
  2 requireGuest (X-Session-Credential → KV lookup, keyed-hash compare)   401
  3 rateLimit(turn, session id)      429
  4 zod body, duplicate turnId       400 / 409 duplicate_turn
  5 openContext (AES-GCM, AAD = "ctx:<session id>")   400 context_rejected
  6 acquireTurnLock (SET NX, 90 s)   409 turn_in_progress
  7 turnInputs: budget status, flags, consented memory notes, allowed phone numbers
  8 NDJSON stream ◀── runTurn(...)
       stop check → deterministic safety → optional evaluator (raise only)
       → reviewed routing (urgent / minor / too long / ask / fail-closed / budget)
       → model stream → sentence-by-sentence output screening → release
  9 commitTurn: re-read the session; write nothing if it was ended; otherwise save safety memory,
    turn id and seq → "context" event with the re-sealed context
 10 lock released
```

The model is called only in step 8 and only when no reviewed response applies. Step order inside
`runTurn` is described in [SAFETY](SAFETY.md).

## 3. Request path of a voice turn (pipeline mode)

`POST /api/voice/turn` (multipart: `audio`, `turnId`, `epoch`, `context`) repeats steps 1–7 with the
voice flag check, a 4 MB audio limit, a MIME allow-list and an epoch check (`409 stale_epoch`). Then:

1. Speech-to-text on the in-memory buffer → `transcript` event. Audio is never written anywhere.
2. The same `runTurn` as text, with `channel: "voice"` (shorter output budget, voice prompt block).
3. Each sentence that passed output screening is synthesised separately. Before an `audio` event is
   sent the route re-reads the session and drops the clip if the epoch changed (`stillCurrent`).
4. Reviewed responses arrive as one `final` event and are synthesised as a whole.
5. `commitTurn`, then the `context` event. If the stored epoch moved during the turn (interruption)
   only the turn id, a counter and a higher safety state are merged into the current session, and
   the lock, which now belongs to the newer turn, is left alone.

Barge-in: the browser aborts the fetch, flushes its playback queue, bumps its local epoch and calls
`POST /api/voice/interrupt`, which increments the stored epoch. Every stream event carries `epoch`;
the client drops anything from an older one. Native speech-to-speech ("realtime") exists only as a
credential-minting route for synthetic testing and is refused in production ([VOICE](VOICE.md)).

## 4. State model

| Where | What lives there | Lifetime |
|---|---|---|
| Browser tab (React state only) | session credential, sealed context ciphertext, visible messages, epoch | until refresh, tab close, end, expiry or quick exit; nothing in storage APIs |
| Browser cookies | display preferences (`hfy_locale`, `hfy_theme`, `hfy_text`, `hfy_motion`, `hfy_country`); `hfy_acct` / `hfy_admin` when signed in (HttpOnly, SameSite=Strict) | preferences 1 year; account 30 days; admin 8 hours |
| Service-worker cache | `/help`, `/offline`, static assets | until the cache version changes |
| Key-value store (Redis in production, in-memory map otherwise) | `hfy:gs:<id>` session entry: secret hash, context sealing key, locale, country, safety memory, turn ids, epoch; `hfy:lock:<id>`; `hfy:rl:*` counters | TTL = min(inactivity window, time to hard cap) |
| PostgreSQL | accounts, consents, encrypted memories and contacts, message status (no body), aggregates, costs, budgets, admin users, audit chain, flags, review state, finance schema | see [RETENTION](RETENTION.md) |

Conversation text is in none of the server stores. The server can read a context blob only while
the session entry (and its key) exists; deleting the entry makes every copy unreadable.

## 5. Module state on `globalThis`, and tagged errors

Next.js compiles pages, route handlers and the proxy into separate server bundles, and a module's
top-level variables are instantiated once per bundle. A singleton kept in module scope would
therefore exist several times in one process (two database pools; two in-memory session maps, so a
session created by one route would be invisible to another). All process-wide state is therefore
stored on `globalThis` under `__hfy*` keys: `__hfyEnv`, `__hfyDb`, `__hfyKv`, `__hfyProviders`,
`__hfyEmail`, `__hfyOutbox`, `__hfyPayments`, `__hfyFlagCache`, `__hfyFlagOverrides`,
`__hfyBudgetCache`, `__hfyPriceCache`, `__hfyOverlay`, `__hfyRelease`, `__hfyArticles`,
`__hfyDraining`. `proxy.ts` deliberately shares none of it and reads `process.env` directly.

Consequence: an object created by one bundle (a provider held in `__hfyProviders`) can throw an
error whose class is a different object from the class imported by the bundle that catches it, so
`instanceof` is unreliable there. Errors that can cross that line carry a string tag and are matched
by it: `ProviderError.kind === "ProviderError"` (`isProviderError`, `providers/types.ts`) and
`WebhookError.kind === "WebhookError"` (`isWebhookError`, `payments/index.ts`); the sandbox payment
provider is recognised structurally (`isSandboxProvider`). `ContextError`, `ContactError`,
`MemoryError` and `ActionError` are still matched with `instanceof`; they are thrown by functions
imported into the same bundle as the handler that catches them, not by cached objects.

## 6. Stateless replicas

A web replica keeps no session state of its own: sessions, the turn lock and rate-limit counters are
in the key-value store, everything durable is in PostgreSQL. Production requires `REDIS_URL`
(`config/env.ts`); the in-memory store is single-process only. Per-replica caches are short and
only delay propagation: flags 5 s, budget 10 s, review overlay 15 s, release approvals 30 s, prices
60 s. `/api/ready` reports `draining` after SIGTERM so a load balancer stops routing new work.
Measured capacity and its limits are in [LOAD](LOAD.md); only one instance is deployed today.

## 7. Feature flags and kill switches

Keys (`config/flags.ts`): `new_ai_sessions`, `voice`, `realtime_voice`, `messaging`, `payments`,
`live_payments`, `memory`, `human_handoff`, `outage_mode`. Environment variables give the deploy-time
default; an admin can override at runtime (table `feature_flags`, audited, see [ADMIN](ADMIN.md)).
`live_payments`, `realtime_voice` and `human_handoff` are environment-locked: off in the environment
means no runtime override can turn them on. `outage_mode` stops new sessions and free generation
while deterministic safety routing and the help page keep answering. If the database is unreachable
a process keeps the last overrides it saw.

Limitation: `voice`, `messaging` and `payments` are not environment-locked, and the production
rejection of fake speech, fake e-mail and sandbox payments in `validateEnv` looks only at the
environment flag. A runtime override can therefore enable one of these features on top of a fake
provider that start-up validation accepted because the flag was off.

## 8. Fail-closed points

| Point | Behaviour | File |
|---|---|---|
| Start-up configuration | production/staging abort on missing secrets, fake providers, missing safety evaluator, no Redis, realtime voice | `src/config/env.ts` |
| Database kind | PGlite refused outside development/test | `src/db/index.ts` (`getDb`) |
| Release gate | production opens AI sessions only when all nine review areas are approved; a database error counts as not approved | `src/session/service.ts` (`releaseApproved`) |
| Session admission | flags, declaration, country, voice flag and budget all have to pass | `src/session/service.ts` (`startSession`) |
| Country activation | unknown, planned or suspended country, or missing/stale ambulance, police or emotional-support entry | `src/countries/index.ts` (`countryActivation`) |
| Directory display | production shows approved, non-expired entries only | `src/countries/index.ts` (`effectiveResources`) |
| Budget | paid providers with no cap or no price list → `no_budget`; unreadable spend → refuse new sessions | `src/reporting/budget.ts` (`budgetStatus`, `admit`) |
| Rate limiting | coordination store error → request refused | `src/security/ratelimit.ts` |
| Safety evaluator | error or timeout → no free generation, reviewed fallback, help offered | `src/conversation/engine.ts` (steps 3, 7) |
| Output screening | first violating sentence stops the stream; reviewed text replaces the rest | `src/conversation/engine.ts`, `src/safety/output.ts` |
| Sealed context | wrong key, wrong session or tampering → `400 context_rejected` | `src/session/context.ts` |
| Realtime voice | refused in production and for any session with a non-zero safety state or a minor flag | `src/app/api/voice/realtime-credential/route.ts` |
| Webhooks | missing, bad or stale signature → rejected before parsing | `src/payments/index.ts` (`verifySignature`) |
| Contacts and memory | flag off or consent missing → refused; notes reach the prompt only with consent and flag | `src/contacts/index.ts` (`guard`), `src/memory/index.ts` |
| Admin | no MFA, wrong role or stale re-authentication → refused | `src/admin/auth.ts` (`authorize`) |

Known places that do not fail closed, listed so reviewers can judge them:

- `conversation/turn-route.ts`: if the budget cannot be read, an in-session turn proceeds without a
  budget check (new sessions are still refused by `admit`).
- `reporting/budget.ts`: "priced" means at least one price row exists for any provider. Usage of a
  provider or unit without a price is counted, flagged `unpriced_usage` and costed at zero, so it
  does not move the cap.
- `resources/overlay.ts`: when the database is unreachable the overlay is empty and the static pack
  applies. All pack entries are `pending_review`, so in production the directory, the help page and
  the in-conversation help panel would then show no numbers. This contradicts the stated goal that
  help never depends on the database and should be fixed before a production launch.
