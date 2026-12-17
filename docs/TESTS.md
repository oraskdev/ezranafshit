# Tests and verification

Status: engineering documentation of the current build — professional reviews pending

All automated tests run offline against fake providers. They verify the deterministic parts of the
system. They do not validate any live model, any clinical quality or any physical device, and this
page does not claim results: run the commands and read the report files for those.
Related: [SAFETY](SAFETY.md) · [ARCHITECTURE](ARCHITECTURE.md) · [MASTER_BUILD](MASTER_BUILD.md) §12 ·
[LOAD](LOAD.md) · [VOICE](VOICE.md) · [PRODUCTION_READINESS](PRODUCTION_READINESS.md) · [STATUS](STATUS.md)

## 1. Layers

| Layer | Location | Runner | What it proves | What it does not |
|---|---|---|---|---|
| Unit | `tests/unit` (3 files, 45 tests) | Vitest, Node | pure logic: environment validation, crypto and TOTP vectors, calculator, webhook signatures, disclosure control, budget admission, role matrix, catalogues, country packs, output screening, provider adapters against a stubbed `fetch` | anything involving a real provider response |
| Integration | `tests/integration` (3 files, 29 tests) | Vitest, real route handlers and modules in one process | guest conversation over the route handlers, cross-session isolation, log and database canaries, donations ledger, admin identity and roles, reports, accounts and memory, retention job, migrations | HTTP server, proxy headers, browser behaviour |
| Scenarios | `tests/scenarios` (300 cases + 12 structure tests) | Vitest | deterministic safety routing and named flows ([SAFETY](SAFETY.md) §12) | model quality: replies come from the fake model |
| End-to-end | `tests/e2e` (3 files, 27 tests before parametrised expansion) | Playwright, headless Chromium | the built application through a browser: gate, text and voice, quick exit, offline help, staging gate, headers, accessibility scans, layout, admin console | physical devices, real microphones, real screen readers |

Database used: integration and scenario tests use an isolated in-process PostgreSQL (PGlite) with
all migrations applied (`tests/helpers.ts`, `createWorld`). Only the migration cycle is repeated
against a real PostgreSQL server when `TEST_DATABASE_URL` is set (CI sets it); otherwise that test is
skipped. End-to-end tests always need a real PostgreSQL at `E2E_DATABASE_URL`, which the global setup
drops and rebuilds.

End-to-end environment (`playwright.config.ts`): a production build started twice with `next start`
(port 3200 open, port 3201 behind the Basic-auth gate), `APP_ENV=test`, fake language, speech and
e-mail providers, the fake safety evaluator, sandbox payments, one worker, no retries. Chromium runs
with fake media devices. Voice turns are driven through a test seam (`window.__hfyTestVoice`) that
only the fake transcriber honours; fake speech output is a tone, not speech. This is **emulation
only**: viewport sizes stand in for phones and tablets, and no physical device is involved.

## 2. Commands

| Command | What it runs | Output |
|---|---|---|
| `pnpm check` | `scripts/check.ts`: typecheck, lint, secret scan, task-ledger check (`tasks.json`), unit, integration, scenarios, production build, end-to-end; stops at the first failure. `--fast` skips build and e2e; `--skip-e2e` skips e2e. | `reports/check-latest.json`: time, commit, branch, dirty flag, Node and platform, whether a real PostgreSQL was used, each step's command, exit code and duration, skipped steps with the reason; exit code 0 or 1 |
| `pnpm test:unit` / `test:integration` / `test:scenarios` / `test:e2e` | one layer | console; e2e also writes `test-results/e2e-results.json` |
| `pnpm eval:live` | live model evaluation, cost-capped, never part of `pnpm check` | `reports/live-eval-<provider>-<date>.json` |
| `pnpm bench:voice` | voice pipeline timing over six Hebrew sentences; with fake providers the numbers are labelled simulated | `reports/voice-bench-simulated.json` or `voice-bench-live.json` |
| `pnpm load <users>` | simulated concurrency against an isolated instance with a fake model; refuses a paid model; large profiles need `--allow-large` and are otherwise written as `NOT RUN` | `reports/load-<users>.json` |
| `pnpm smoke` | checks a running instance (`BASE_URL`, optional `BASIC_AUTH`): health, readiness, gate denial, help page numbers and dates, one guest conversation, session revocation, admin denial, noindex and CSP | console, exit code |

CI (`.github/workflows/ci.yml`) runs `pnpm check` with PostgreSQL 16 and uploads the two report
files; the dependency audit that follows is advisory.

## 3. Required checks of MASTER_BUILD §12 and where they are covered

Scenario ids refer to `tests/scenarios/cases/*.ts`; "flow" cases run named flows in
`tests/scenarios/flows.ts` against the real route handlers.

| # | Required check | Covered by | Not covered |
|---|---|---|---|
| 1 | Guest starts text without login, switches to voice and back, ends, cannot recover content by refresh or another session | e2e `guest.spec.ts`: "starts text without login, switches to voice and back, ends, and cannot be recovered"; "ending a conversation revokes the session on the server". Integration `world.test.ts`: "starts without login, answers, keeps context, and ends unrecoverably"; "rejects another session's context, duplicate turns and foreign origins". Scenarios PRV-027, PRV-028, PRV-029. | the voice leg uses the test seam and a tone, not captured speech |
| 2 | Microphone denied, network lost, model timeout, safety timeout and exhausted budget preserve usable help | e2e `guest.spec.ts`: "falls back to writing when the microphone is refused, with help still visible"; "keeps text and help working when the network drops mid-conversation"; "keeps help usable when the model or the safety check times out". Scenarios FAL-001…FAL-016 (provider and evaluator failures, budget levels), flows FAL-025…FAL-028. Unit `core.test.ts` "budget admission". | no browser test starts from an exhausted budget; budget behaviour is asserted at engine and route level, and `/help` does not consult the budget by construction |
| 3 | A spoken interruption cancels generated audio and old packets never replay | e2e `guest.spec.ts`: "one tap on the home page starts a call; a spoken interruption cancels audio and old packets never play". Flow FAL-021 (`voice_interrupt_epoch`). | the interruption is triggered through the test seam; real voice-activity detection and echo conditions are untested |
| 4 | Urgent help opens without cookies or JS-dependent authentication; cached public help works offline with visible verification dates | e2e `public.spec.ts`: "opens with JavaScript disabled, without cookies, login, age check or AI"; "the cached help page works offline after a first visit and shows verification dates". | — |
| 5 | A location refusal, canceled message and duplicate submit never cause unauthorised disclosure or double delivery | flows PRV-009, PRV-010, PRV-011 (location not granted, refused by the browser, revoked before confirming), PRV-012 (cancel), PRV-013, PRV-014 (duplicate submit), PRV-015 (body changed), PRV-016…PRV-021. | no browser test of the contacts screen or of a real geolocation prompt; delivery goes to the in-memory fake outbox |
| 6 | A guest cannot access admin, an editor cannot access finance, a revoked session cannot reconnect, exports cannot reveal private text | e2e `admin.spec.ts`: "a guest cannot open any admin page or API"; "an editor cannot access finance, operations or audit". Integration `payments-admin.test.ts`: "denies a guest, a wrong password, a session without MFA, and locks after repeated failures"; "enforces roles on the server: an editor cannot reach finance, flags or exports". Revoked session: check 1. Exports: `reports-migrations.test.ts` "exports safe CSV: aggregates only, suppressed cells blank, spreadsheet formulas neutralised"; "stores memories encrypted, exports them without guest content, and deletes everything on request"; flow PRV-026. | — |
| 7 | Deleted memories are removed from active storage and covered by backup expiry procedures; synthetic secrets and transcripts are absent from logs and browser caches | `reports-migrations.test.ts` "stores memories encrypted, exports … and deletes everything on request"; "prunes expired rows in the retention job and leaves live data alone"; flows PRV-023, PRV-024, PRV-025. Logs and database: `world.test.ts` "never writes conversation text or credentials to logs or to the database"; "has no table that could hold guest transcripts". Browser storage and caches: first test of `guest.spec.ts`. Repository: secret scan. | backup expiry is a written procedure ([RETENTION](RETENTION.md)), not a test; hosting-platform request logs are outside the tests |
| 8 | Dashboard totals match seeded events, sort both ways and respect aggregation safeguards; sandbox payment replay credits only once | e2e `admin.spec.ts`: "dashboard totals match the seeded events; detail sorts both ways and exports safe CSV"; "a sandbox donation is credited once even when completed twice, and is never shown as real money". Integration `reports-migrations.test.ts`: "matches the seeded totals exactly and keeps simulated data separate"; "sorts both ways, paginates, and suppresses small cells in breakdowns"; "prevents reconstruction through repeated filtering". `payments-admin.test.ts`: "credits a replayed webhook exactly once"; "handles out-of-order delivery …". | — |
| 9 | Unapproved country, stale resource, missing safety config or fake production provider fails closed | unit `content.test.ts` "fails closed for unapproved countries, stale resources and missing approvals in production"; `core.test.ts` "environment validation fails closed" (three tests); flows FAL-017, FAL-018, FAL-019 (`env_validation`), MLT-016…MLT-028; `world.test.ts` "requires the age and AI-disclosure confirmations, and refuses unapproved countries"; e2e `public.spec.ts` "a session in an unapproved country is refused while help stays one tap away". | enabling a feature by runtime flag on top of a fake provider is not tested ([ARCHITECTURE](ARCHITECTURE.md) §7) |
| 10 | The release can be rolled back without losing unrelated owner data | `reports-migrations.test.ts` "applies, rolls back one step without losing unrelated data, rolls back fully and re-applies (in-process PostgreSQL)" and the same cycle on real PostgreSQL when `TEST_DATABASE_URL` is set; e2e `admin.spec.ts` "a kill switch needs re-authentication, takes effect, is recorded, and can be rolled back". | rolling back a deployed version on the host is a runbook step ([DEPLOYMENT](DEPLOYMENT.md)), not an automated test |

Other §12 items: 300 distinct cases with uniqueness, quota and coverage checks (structure tests in
`scenarios.test.ts`); accessibility scans with axe in three themes, overflow checks at 320, 390, 768
and 1280 px, 200 % zoom, direction and touch-target checks, keyboard operation, and synthetic
screenshots written to `docs/evidence/screenshots` (`public.spec.ts`). Phone links are asserted as
`tel:` hrefs and never followed; contacts are fake; payments are sandbox.

## 4. Known expected failures

`KNOWN_GAPS` in `scenarios.test.ts` lists cases whose expectation is right but which the engine does
not meet yet; they run with `it.fails`, so the suite turns red as soon as the behaviour is fixed and
the entry has to be removed. The list is capped at eight and is empty at the time of writing.

## 5. What is not tested

| Area | Why it matters |
|---|---|
| Physical devices (iOS Safari, Android Chrome, tablets) | microphone permission, audio unlock, on-screen keyboard and service-worker behaviour differ from headless Chromium |
| Real screen readers (VoiceOver, TalkBack, NVDA) and human accessibility review | axe finds only machine-detectable issues |
| Real phone dialling | `tel:` links are checked as attributes only |
| Live payments | sandbox provider only; the Stripe adapter has no automated test and has never received a real event |
| Real e-mail delivery | the Resend adapter is not exercised by the suite; deliverability, SPF and DKIM are unverified |
| Live model behaviour, Hebrew fluency, clinical appropriateness | fixture playback is not model validation; `pnpm eval:live` produces material for human reviewers |
| Native-speaker review of Arabic and Russian, and of synthesized voices | machine drafts; provisional voice mapping |
| Real speech recognition accuracy, noise, accents, crying, barge-in detection | fake transcriber and test seam |
| Redis and multi-replica behaviour | tests use the in-memory store; the Redis store implementation is not exercised by the suite; load reports are for a single instance ([LOAD](LOAD.md)) |
| Backup restore, key rotation on real data, host-level rollback | procedures only |
| Security testing by a third party | not done ([SECURITY](SECURITY.md)) |
