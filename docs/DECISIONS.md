# Decisions

Reversible defaults chosen without owner input. Newest last. Each has a short reason.

| # | Decision | Reason |
|---|---|---|
| D1 | Single Next.js 16 (App Router) + TypeScript app; no separate API service. | Smallest deployable unit; stateless replicas; one Render web service. |
| D2 | No WebSocket server. Text and voice turns use authenticated HTTP requests with streamed NDJSON responses; sequence numbers, turn ids and an epoch counter give cancellation and de-duplication. | Works on any HTTP host and across replicas; nothing to keep alive; the same credential and origin checks cover every request. A future socket must reuse `authenticateGuest` + `assertSameOrigin`. |
| D3 | Guest conversation context is a sealed blob (AES-256-GCM) held in the browser tab's memory; the per-session key lives only in the volatile session store. Ending or expiring the session destroys the key. | Session coordination without persisted private payloads; refresh or another session cannot recover content; replicas stay stateless. |
| D4 | Guest credential is a bearer token kept only in JS memory (never cookie, never storage). | Refresh must not recover a conversation; bearer header is CSRF-immune. |
| D5 | Default voice path is the controllable pipeline (STT → LLM → sentence-level output screening → TTS). The realtime (speech-to-speech) path exists behind `FLAG_REALTIME_VOICE`, off by default and rejected in production. | Direct audio cannot be screened before playback; the brief restricts such a path to synthetic testing. |
| D6 | Safety = deterministic multilingual lexicon engine (always on) + optional structured LLM evaluator that may only raise the state. Evaluator failure fails closed. Production requires an evaluator. | Deterministic layer is testable offline; the evaluator covers phrasing the lexicon misses. |
| D7 | States 3–4 and the first state-2 detection answer with reviewed text only; the model is not asked. | "Reviewed responses" requirement; removes model variance from the highest-risk moments. |
| D8 | Optional accounts use a generated recovery code (no e-mail, name or phone). | Product contract: no mandatory real name or phone; no dependency on e-mail delivery. |
| D9 | Trusted contacts are e-mail only in this version (Resend adapter + fake). SMS/WhatsApp are not implemented. | No SMS provider credentials or approval; e-mail exercises the full enrol/verify/preview/confirm flow. |
| D10 | PostgreSQL via `pg` in every deployed environment; PGlite (in-process Postgres) for unit/integration tests and for `pnpm dev` without a database. | Offline deterministic tests without a service; migrations are also exercised against real PostgreSQL in CI. |
| D11 | Operations data is aggregate-only hourly buckets (usage, cost, latency histograms). No per-session rows. | Dashboards without any path back to a person or a conversation. |
| D12 | Resource directory source of truth is typed code (`src/countries/packs`), with approval state overlaid from the database. Entries verified by automated source check stay `pending_review` until a named human approves them. Production shows approved, non-expired entries only. | Help must render without the database; human review cannot be self-certified. |
| D13 | Help page pre-selects Israel because the pilot is Israel-only (not because of language) and shows an immediate "I am in another country" switch with general guidance. | Fastest path to verified numbers for the pilot population without silent geolocation. |
| D14 | Staging is protected by HTTP Basic auth at the edge of the app (middleware) plus `noindex`. Health endpoints stay open. | Private staging must deny unauthenticated clients; an obscure URL is not access control. |
| D15 | Payments: provider interface with a signed-webhook sandbox provider and a Stripe adapter; live payments locked off by env. NOWPayments (crypto) not integrated. | Sandbox proves idempotency and ordering; crypto donations add legal questions not yet reviewed. |
| D16 | Anthropic adapter uses the official SDK; OpenAI and xAI use one OpenAI-compatible HTTP adapter. Model ids come only from environment variables. | No hard-coded vendor models or prices. |
| D17 | Brand: working name stays HERE FOR YOU / כאן בשבילך; domain set to `ezranafshit.com` in `src/config/brand.ts`. | Owner supplied the domain; name remains configurable in one place. |
| D18 | Admin users are created only by CLI (`pnpm admin:create`); TOTP MFA is mandatory before any admin page loads. | No public admin defaults. |
