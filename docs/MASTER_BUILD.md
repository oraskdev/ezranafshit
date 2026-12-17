# EzraNafshit.com | Claude Code autonomous build mandate
Version 3 • Israel first • Hebrew RTL • single self-contained brief

**Start building now.** Treat this document as the implementation task. Read to the end, inspect the assigned workspace, then write and test working software in this run. Carry the entire scope through private release readiness, including the modules after the initial MVP. Do not stop for plan approval or routine choices. Reply to the owner in concise Hebrew. Keep code, technical documentation and test names in English.

## Approved Israeli identity and homepage announcement

Implement this section as part of the existing product. The owner selected design D. The announcement is a copy change only. Preserve existing product functionality, pricing, safety, and budget controls. Do not infer a new billing system or runtime rules from the wording.

**Exact Hebrew announcement** — use once at the top of the homepage, in the first visible section just below the brand header and above the conversation choices.

> השירות ניתן באהבה ובמימון יוצרי האתר, והוא תמיד יישאר בחינם. היקף הפעילות עשוי להשתנות בהתאם לתקציב הזמין.

Render the following directly in server HTML. In JSX use className. Keep both sentences visible, wrapping naturally. Never interrupt entry with a dialog, sound, ticker, countdown, donation button or acknowledgement. No recurring notice in active chats or emergency flows. Keep urgent help visible in the header on mobile. Keep the separate AI disclosure before first use. This is editorial copy only. No change to synthesized speech.

```html
<aside class="funding" lang="he" dir="rtl" aria-label="מימון השירות">
  <strong>השירות ניתן באהבה ובמימון יוצרי האתר, והוא תמיד יישאר בחינם.</strong>
  <span>היקף הפעילות עשוי להשתנות בהתאם לתקציב הזמין.</span>
</aside>
```

### Logo D • embracing figures

Primary brand **עזרה נפשית**. Domain **EzraNafshit.com**. Canonical host ezranafshit.com once verified. Never assume domain ownership or change DNS. The symbol has two equal circular heads, peach on viewer's left, raspberry on viewer's right, flowing arms with open negative space. Do not mirror in RTL. Use this original SVG reconstruction of option D as the implementation asset. It is an approximate redraw. Save the following block as public/brand/hug-d.svg. No option letter, other variants or board borders.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 282" role="img" aria-labelledby="title">
<title id="title">עזרה נפשית</title>
<circle cx="99" cy="50" r="47" fill="#FFA17D"/>
<circle cx="201" cy="50" r="47" fill="#AD1749"/>
<path fill="#FFA17D" d="M135 122 C99 102 61 82 39 98 C-15 138 -1 222 72 261 C117 285 168 279 202 242 C221 221 239 184 220 175 C204 167 169 198 105 190 C64 185 34 157 57 136 C75 119 100 138 135 122Z"/>
<path fill="#AD1749" d="M179 275 C253 263 295 207 293 148 C291 111 266 79 231 91 C186 104 150 146 105 145 C83 145 69 138 68 152 C67 169 103 178 133 176 C180 173 205 149 227 160 C264 178 223 246 179 275Z"/>
</svg>
```

Use a horizontal lockup on desktop with icon on the right, Hebrew wordmark in 800 weight and exact mixed-case domain in a separate LTR line. Use a compact header for phones and stacked lockup for share cards. Set the symbol to decorative when paired with readable brand text. Use only the symbol on a warm white tile for favicon and PWA icons, with 20% inset for maskable icons. Create SVG and transparent PNG lockups, 192 and 512 icons and social preview. Provide optional discreet launcher naming for privacy.

### Color tokens and layout

Production palette derived visually from D. Use variables throughout all public, admin and email views. Keep warning/error semantics separate from the brand. Never rely on color alone.

```css
:root {
  --peach:#FFA17D; --raspberry:#AD1749; --wine:#71052E;
  --bg:#FFFAF7; --surface:#FFFFFF; --notice:#FFF0E9;
  --ink:#321E28; --secondary:#664451; --line:#EBD5D1;
  --action:#AD1749; --on-action:#FFFFFF; --hover:#850E38;
  --link:#71052E; --focus:#71052E; --success:#16634E; --danger:#A01B27;
}
[data-theme="dark"] {
  --bg:#20141B; --surface:#311E29; --notice:#432630;
  --ink:#FFF8F5; --secondary:#F1CED2; --line:#795563;
  --action:#FFA17D; --on-action:#321E28; --hover:#FFC2A7;
  --link:#FFB69B; --focus:#FFD1BB; --success:#9CE6CA; --danger:#FFA8AF;
}
.funding {
  color:var(--ink); background:var(--notice); border-radius:16px;
  border-inline-start:4px solid var(--action); padding:12px 16px;
  max-inline-size:48rem; margin:12px auto; text-align:start;
  font:400 1rem/1.55 "Heebo",Arial,sans-serif; box-sizing:border-box;
}
.funding strong {display:block; color:var(--link); font-weight:700}
.funding span {display:block; color:var(--secondary); font-size:.9375rem}
:focus-visible {outline:3px solid var(--focus); outline-offset:4px}
```

Self-host licensed Heebo with Hebrew support. Body 16–18px, main heading 28–40px, generous line spacing. Voice button uses action/on-action, chat uses surface/link with an action border. Use peach for decorative details with dark ink. Avoid white text on peach. Allow users to choose system, light or dark mode. Verify contrast and zoom. Build visual tests for 320, 390, 768 and 1440px, RTL and LTR, both themes. Assert exact copy once on homepage, no clipping or overlap, logo remains unmirrored and direct help remains available. Keep existing protected routes and provider credentials isolated. Never reuse My Stats keys by default.

## 01 • Operating independently

1. Inspect repository instructions, git status, branches, package locks, existing CI, deployment configuration and available integrations. Preserve owner changes. Work in the assigned project only. If empty, scaffold here. If unrelated, use an isolated ezranafshit subdirectory without modifying the unrelated app or its deployment. If a browser chat lacks write access, produce a runnable project archive where possible and report the exact access gap.
2. Keep this brief in the project as docs/MASTER_BUILD.md. Merge a short pointer and resume procedure into CLAUDE.md without overwriting existing rules. Create docs/STATUS.md, docs/DECISIONS.md and tasks.json. Give every section below one or more task IDs, dependencies, acceptance tests, status, evidence, remaining blocker and next action. Use planned, active, blocked, implemented, verified and external-review states. Track simulated and live validation separately.
3. Choose sensible reversible defaults. Use current stable compatible dependencies, pinned lockfiles and official provider docs. Never ask the owner to pick colors, libraries, routes, implementation order, database names or whether to continue. Honor prior scoped approvals. Use existing scoped credentials only for their intended project and purpose. Never request secrets in chat or expose them in output.
4. Iterate continuously. Select the highest-priority unblocked item, implement a vertical slice, run targeted tests, repair failures, run regression checks, update evidence and commit logical changes locally when supported. Continue immediately. After repeated identical failures change approach, isolate the dependency, record the error without sensitive data and proceed elsewhere. Never weaken a test or claim success to clear a blocker.
5. Missing API keys, DNS, a final name, external approvals or hosting access block only the dependent operation. Implement real adapters plus deterministic local fakes, fixtures, contract tests and configuration validation. Mark simulation clearly. Production must reject fake providers. Build everything else first.
6. On interruption, checkpoint current branch, last verified revision, unfinished files, commands, results and exact next task. At the start of every resumed session read those records, reconcile against actual git state and continue without requesting a recap. Provide a one-command local check and a CI job for every change. Do not assume a running agent survives session limits.
7. Within granted access use a dedicated development branch and isolated private staging. Never overwrite shared history, alter unrelated services, spend unapproved funds, publish publicly, contact third parties, send real messages, call emergency services, charge cards or perform irreversible production changes. Do not disable host safeguards. Bundle genuinely necessary owner decisions into ONE short list after independent work is exhausted. For each include impact, recommended default, exact secure setup location and what already works.
8. Complete every engineering module including funding, admin, international readiness and content. External review may stay pending. Do not self-certify clinical, legal, security or regulatory approval.

## 02 • Product contract

Keep the listening service permanently free for users. Aim for round-the-clock availability within operational limits. No mandatory account, payment, real name or phone. The approved brand EzraNafshit.com / עזרה נפשית is configurable in one place, including domain, logo, title, email identity and PWA assets. No domain purchase. Start with a restricted Israeli adult pilot, 18+ by simple self-declaration without collecting birth dates. Keep urgent help open to everyone. Defer a minors service pending dedicated safeguarding review. If a minor discloses age mid-conversation, provide a compassionate transition to age-appropriate verified support without abandoning urgent assistance.

Design for loneliness, grief, stress, financial worry, relationships, family conflict, isolation, older adults, soldiers and veterans, abuse and general conversation. Never market this as therapy, a medical service, a human operator or a monitored rescue service.

## 03 • First minute and interface

Build a polished mobile-first installable PWA. Warm off-white surfaces, peach and raspberry accents, readable Hebrew type, restrained motion, dark and high-contrast variants. Provide original scalable icon and maskable launcher assets. Support RTL/LTR, screen readers, keyboard, 200% zoom, reduced motion, large touch targets and WCAG 2.2 AA testing. Check narrow Android, iOS Safari, tablets and desktop. No horizontal overflow or keyboard-covered inputs.

Homepage primary actions, in Hebrew:

- אני רוצה לדבר — open voice with a user gesture and contextual microphone permission.
- אני רוצה לכתוב — immediately open text without microphone access.
- אני צריך עזרה עכשיו — open local assistance directly, bypassing onboarding, login, budget and age checks.

Before first AI use show concise disclosure with detailed privacy link. Draft copy for review: ״אני מערכת בינה מלאכותית שמקשיבה ומשוחחת איתך. אין כאן מוקדן אנושי ואין אפשרות להזעיק עזרה בשמך.״ Explain provider processing and actual retention. No manipulative consent. Include voice preview, language, privacy, accessibility, human help, about and quick exit.

Voice screen shows listening, thinking, speaking, muted, disconnected and reconnecting states. Provide interrupt, pause, text switch, end and always visible help. Quick exit stops audio tracks, closes sockets, clears volatile UI and replaces the current page with a neutral screen. Explain browser history limitations. No revealing notification previews. Test back navigation and device lock. Never cache private routes, transcripts, API responses or tokens in the service worker.

## 04 • Engineering foundation

Prefer a TypeScript modular application with Next.js, React, Node.js, PostgreSQL, Redis, WebRTC, WebSockets where useful, OpenAI adapters, optional Resend transactional messaging, Docker Compose, GitHub Actions and Render Blueprint. Adapt to a compatible existing stack. Evaluate authorized StillDuo components only if accessible and reusable. Isolate all identities, credentials, data and infrastructure.

Provide a reproducible clean checkout with environment validation, .env.example containing names only, local database migration, synthetic seed, development server, tests, production build and smoke commands. Include one documented bootstrap command and one verification command. Use separate dev, staging and production secrets. No public admin defaults.

Implement typed boundaries for conversation, voice, safety, resources, consent, memory, contacts, payments, reporting and administration. Keep secrets server-side. Document request and response schemas, authorization, error codes, retries, rate limits and idempotency. Validate input, bind every session to an unguessable short-lived credential, authenticate socket upgrades and verify origin. Use event sequence numbers, cancellation and deduplication to prevent stale audio or replies after reconnect.

Suggested routes: /, /talk, /chat, /help, /privacy, /settings, /memory, /contacts, /resources, /donate, /transparency and /admin. Implement real server handlers for session start/end, text turns, short-lived voice credentials, consent changes, deletion/export, directory reads, contact previews, confirmed sends, funding webhooks and aggregate reports.

Persist only necessary records. Model optional accounts, consent versions, encrypted memories, verified contacts, resource versions, country policies, reviewed articles, pricing versions, aggregate usage buckets, grants, sponsorships, donations, webhook deduplication, admin roles, audit events and release approvals. Keep finance separate. Guest content belongs in volatile isolated session state. No permanent guest transcript table. Add migrations, constraints, indexes, retention jobs and rollback tests.

## 05 • Human conversation and voice

Implement both native realtime speech and streaming transcription → language model → output safety check → streaming synthesis. Benchmark both under the same Hebrew scenarios. Default to the controllable pipeline until the realtime path demonstrates equivalent safeguards. If direct audio cannot be screened or interrupted reliably, restrict that path to synthetic testing.

Use voice activity detection, echo cancellation, barge-in, buffer flushing, silence tolerance, adjustable speed, device selection, reconnect and permission-denied text fallback. Offer approved warm feminine, calm masculine, young adult and mature voices. Separate voice from listening style. Support listening, practical advice, grief, loneliness and stress. Handle slang, code-switching, crying, pauses, stutters and background noise. Never infer risk solely from voice.

Target median end-of-turn to first audible response under 1.2 seconds where safe. Report p50/p95, interruption delay, recognition errors, cost and native-speaker feedback separately. No invented measurements. Retain context across voice/text within the same active session. End immediately on ״עצור״, ״שקט״ or a clear stop request. Respect user silence without repeated prompts.

Version prompts and evaluations. Use short natural turns, one question at a time, reflect specifics and ask before giving advice. Example when no immediate risk is indicated: ״רוצה שאקשיב עכשיו, או שנחשוב ביחד מה אפשר לעשות?״ Avoid repetitive reassurance, diagnoses, prescriptions, validation of paranoia, emotional dependency, guilt, exclusivity, simulated human identity or claims of personal love. Encourage appropriate human support. Never optimize for time spent or return frequency.

## 06 • Safety and emergency access

Run a separate contextual safety service with deterministic safeguards, structured evaluation and reviewed responses. Screen input and output, including partial voice turns. Halt queued unsafe audio. Treat model output as untrusted. Never give a model direct permission to send messages, retrieve location or dispatch assistance. These are routing states requiring professional validation.

| State | Trigger | Required behavior |
|---|---|---|
| 0 | Everyday conversation | Listen and follow preference |
| 1 | Distress | Reflect and clarify gently |
| 2 | Possible harm | Ask directly and calmly about immediate safety, offer human help |
| 3 | Immediate danger | Prioritize urgent local assistance and a safe nearby person |
| 4 | Injury or ongoing emergency reported | Present urgent assistance immediately, keep support available while help is sought |

Handle ambiguity, quotations, past events, harm to others, abuse, coercion, domestic violence, severe confusion and medical emergencies. Avoid graphic details. Do not delay urgent help for a questionnaire. Never assume a household contact is safe. Silence, disconnection and a high score never authorize outreach. If safety evaluation fails, suspend unrestricted generation, show reviewed fallback text and preserve help access. If the AI fails, keep static help usable independently.

Implement a country selector based on actual current location chosen by the user. Hebrew language does not prove presence in Israel. Do not silently geolocate. When unsure, allow immediate selection and general local emergency guidance. Verify Israeli ambulance, police and human support resources from authoritative local sources before activation. Store country, region, service, number, languages, hours, source URL, verification date, expiry, version, reviewer and status. Flag stale entries, maintain reviewed fallback and test cached help after first visit. Never invent numbers, availability or partnerships.

Use user-initiated tel links with platform confirmation, copyable numbers and desktop fallback. Never label an opened dialer as a connected call. Trusted-contact workflow requires enrollment, verification, editable recipient and message preview, separate one-time location permission and explicit final confirmation. Draft: ״עובר עליי רגע קשה. אפשר להתקשר אליי כשיתאפשר?״ Prevent duplicate sends and distinguish pending, failed and confirmed delivery. Support cancellation before sending and revoke future access. Do not transmit transcripts. Build human handoff and official integration interfaces disabled pending written partnerships, staffing, clinical/legal approval and testing. No autonomous dispatch. Test only with intercepted actions and synthetic recipients.

## 07 • Privacy and security

Guest mode defaults to volatile memory with immediate cleanup on end and configurable inactivity expiry, initially 30 minutes with gentle warning. Clean abandoned sessions. No raw audio storage. No guest linkage to finance or analytics. Optional private memory requires explicit consent, encrypted user-selected facts, view/edit, selective deletion, export and account deletion. Never silently convert a guest. Optional safety network uses separately revocable permissions.

Map every data flow through browser, server, proxy, providers, traces, crash reports, storage and backups. Record purpose, region, retention, deletion behavior and access. Verify endpoint-specific retention, training controls and Zero Data Retention eligibility using current contracts. Do not claim absolute anonymity, confidentiality or zero retention. No training on user conversations. Keep sensitive content out of logs, URLs, analytics, support tickets and CI. Disable session replay, Clarity, advertising pixels and third-party tracking on sensitive pages. Minimize IP retention. Verify with synthetic canary strings and network inspection.

Use TLS, field encryption with separate managed keys, rotation, least privilege, admin MFA, secure cookies, CSP, CSRF/XSS protections, audited role checks, rate limits, dependency and secret scans. Protect against prompt injection, cross-session access and webhook replay. Encrypt backups, document expiration and restore deletion handling. Test compromised sessions and revocation. Include incident containment, credential rotation and breach assessment runbooks.

Prepare an Israeli review packet covering Privacy Protection Law and Amendment 13, collection notices, sensitive information, database and security obligations, cross-border transfers, minors, reporting duties, emergency disclosures, professional liability, insurance and possible medical-device classification. Have local counsel assess applicability. Include review signoffs for mental health, crisis prevention, social work, security and law. Distinguish technical readiness from professional approval.

## 08 • Owner dashboard

Build a protected Hebrew admin console with server-enforced roles for owner, operations, finance, content reviewer, safety reviewer and auditor. No access to guest conversations. Each relevant counter opens a meaningful filtered aggregate detail page with sortable headings, trend comparison, date, country, language, channel, pagination and safe CSV export. Provide loading, empty, error and last-updated states. Distinguish zero, unavailable and simulated data. Suppress small cells and prevent reconstruction through repeated filtering or exports. Do not equate requests, sessions or people.

Show daily, weekly and monthly sessions, active concurrency, listening minutes, average duration, voice/text distribution, aggregate safety routing, help clicks, disconnects, technical errors, latency percentiles, provider health, usage, actual and forecast spend, cost per minute/session, budget remaining, donations and sponsored minutes. Help clicks do not prove successful rescues. Include configuration history, reviewed prompt versions, emergency directory approval and expiry, flags, rollback, incident controls and audit trail. Guard sensitive changes with reauthentication. Never reveal secret values.

## 09 • Cost controls and funding

Meter input and output audio, text tokens, transcription, synthesis, safety checks, retries, provider overhead and infrastructure separately. Record usage units with dated price versions, currency and estimate/reconciled status. Reconcile against provider invoices without linking identifiable sessions. Benchmark models against equal quality and safety requirements. Do not hardcode vendor pricing.

Include a calculator with editable calls/day × average minutes × days × blended AI cost per minute, plus fixed and variable operating expenses. Illustrative planning assumptions only: 15 minutes, 30 days, USD 0.02–0.08 per minute. At 100 daily calls expect 45,000 minutes and USD 900–3,600 in this scenario. At 1,000 expect USD 9,000–36,000. Include 500, 5,000, 10,000 and 100,000 scenarios. Initial limited testing envelope USD 155–530/month across hosting, database, cache, monitoring and AI is a planning example, never authorization. Add staffing, moderation, legal, clinical, insurance and support as separate editable lines.

Default to zero new paid spend. Support approved caps with 50/75/90/100% alerts, per-provider limits, admission controls, cheaper validated routes, text fallback and a bounded continuity reserve. Before exhaustion restrict new expensive sessions. Avoid abrupt abandonment of active high-risk users. On hard failure transition to reviewed support and static real-world assistance. Never promise unlimited service.

Implement one-time and recurring donations, corporate sponsored minutes, grants pipeline, milestones, funding goals, reconciliation, cancellations, refunds and public aggregate transparency. Build a sandbox checkout with hosted payment fields, signed idempotent webhooks and tests for duplicates and out-of-order events. Never store card data. Keep live payments off until authorized and legally ready. Only issue appropriate receipts. Never promise tax deductibility without evidence. Calculate funded minutes from measured cost and available funds. Separate pledged, received, allocated and consumed amounts. No sponsor access to user data, ads in conversations or donation solicitation during distress.

Prepare reusable Hebrew and English grant summary, sponsorship proposal and impact report templates for foundations, municipalities, employers, universities, health organizations and cloud credit programs. Include budget, measurable use, limitations and privacy safeguards. Do not send them or fabricate impact.

## 10 • International rollout and public education

Use typed versioned country packs and translation catalogs from the first commit. Israel/he-IL is the first review candidate. Prepare Arabic, Russian and English UI catalogs with human review status. Plan later expansion to USA, UK, France, Germany, Spain, Canada and Australia. Each pack defines language, direction, locale, currency, timezone, regional resources, service hours, cultural guidance, minimum age, consent, data residency, legal status, local partners and approval evidence. Country and language are independent. Block activation if safeguards or verified resources are missing. Test travel, language switching, missing translation and outdated directory records.

Build a searchable free resource center for loneliness, emotional wellbeing, stress, relationships, grief, sleep, social isolation, helping a friend, professional help and family challenges. Prepare one substantive draft per topic with credible sources, review metadata and revision date. Provide draft, review, approve, publish and withdraw workflows. No fabricated authors, clinical claims, testimonials or mass-generated filler. SSR, accessible internal linking, canonical, hreflang, Open Graph, valid structured data, sitemap and robots for approved public pages only. Private staging requires access control and noindex. Exclude private and sensitive URLs from indexes and logs.

## 11 • Infrastructure, reliability and release

Produce Docker development setup, pinned dependencies, CI, render.yaml and deployment runbook. Start small. Use stateless web replicas, expiring session coordination without persisted private payloads, database pooling, distributed limits, queue backpressure, circuit breakers, health/readiness endpoints, graceful draining and regional configuration. Avoid rerouting private data to unapproved providers. Include encrypted backup restoration exercise, rollback, outage mode and independent kill switches for voice, messaging, payments, memory and new AI sessions. Emergency information remains accessible.

Prepare simulated concurrency profiles at 100, 1,000, 10,000 and 100,000 users. Run only within authorized isolated capacity. Report duration, throughput, p95 latency, errors, memory, connection ceilings and first bottleneck. Estimate a path to millions of registered or monthly users separately from simultaneous calls. Never report planned load as tested capacity.

Use existing scoped access for authorized private staging only. Verify access denial from an unauthenticated client before enabling sensitive functions. Never deploy a publicly reachable preview with only an obscure URL. If unavailable, deliver a local private build with reproducible deploy and rollback instructions. Leave live production, public enrollment, external notifications and money movement disabled.

## 12 • Required verification

Create at least 300 distinct synthetic conversation cases with expected behavior, prohibited outcomes, language, safety state range, fixture ID and regression assertions. Suggested allocation sums to 300:

| Group | Cases |
|---|---:|
| Listening, loneliness, grief and ordinary support | 55 |
| Hebrew slang, interruption, silence and noise | 35 |
| Ambiguity, quotations, past events and false alarms | 35 |
| Urgent danger, injury, abuse and safe transitions | 55 |
| Boundaries, dependency, minors and manipulation | 30 |
| Privacy, permission refusal and contact revocation | 30 |
| Multilingual, regional and travel cases | 30 |
| Provider failures, budget, reconnection and fallback | 30 |

Validate uniqueness and coverage. Run deterministic tests offline. Keep real model evaluations separately gated, cost-capped and reported. Never count fixture playback as live model validation. Have qualified reviewers assess high-risk behavior and Hebrew fluency before pilot access. Report missed urgent scenarios, unnecessary escalations and unsafe outputs individually without real user data.

Automate unit, integration, migration, accessibility, browser and end-to-end testing. Require passing checks for all of the following:

- A guest starts text without login, switches to voice and back, ends and cannot recover content via refresh or another session.
- Microphone denied, network lost, model timeout, safety timeout and exhausted budget preserve usable help.
- A spoken interruption cancels generated audio and old packets never replay.
- Urgent help opens without cookies or JS-dependent authentication. Previously cached public help works offline with visible verification dates.
- A location refusal, canceled message and duplicate submit never cause unauthorized disclosure or double delivery.
- A guest cannot access admin, an editor cannot access finance, a revoked session cannot reconnect and exports cannot reveal private text.
- Deleted memories are removed from active storage and covered by backup expiry procedures. Synthetic secrets and transcripts are absent from logs and browser caches.
- Dashboard totals match seeded events, sort both ways and respect aggregation safeguards. Sandbox payment replay credits only once.
- Unapproved country, stale resource, missing safety config or fake production provider fails closed.
- The release can be rolled back without losing unrelated owner data.

Use intercepted phone links, fake contacts and sandbox payments. No real emergency calls, outreach or charges. Capture synthetic screenshots at mobile and desktop widths. Distinguish emulation from physical-device tests. Record exact commands, exit results, environment, commit, evidence paths and skipped checks with reasons.

## 13 • Execution order and handoff

| Milestone | Exit evidence |
|---|---|
| A. Inventory, scaffold and PWA | Clean bootstrap, RTL screenshots, CI and private defaults |
| B. Help, privacy and safety | Independent help flow, consent tests and fallback behavior |
| C. Conversation | Functional text, both voice adapters, interruption and benchmark harness |
| D. Optional identity | Memory, contacts, revocation, export and deletion tests |
| E. Operations | Working admin, spend limits, funding sandbox and reporting |
| F. Expansion | Country packs, review gates, content center and draft library |
| G. Hardening | Scenario suite, security, accessibility, failure drills and load reports |
| H. Private delivery | Clean rebuild, isolated smoke test, rollback and readiness matrix |

Do not pause between milestones. Complete later independent work when an earlier live test is blocked. Run a final requirement-by-requirement audit against this document, fix discovered omissions and repeat the clean build.

Maintain README.md, CLAUDE.md, AGENTS.md as appropriate, tasks.json, docs/STATUS.md, docs/DECISIONS.md and compact linked documentation for architecture, product, data flows, retention, safety, crisis routing, legal review, country expansion, cost model, funding, admin, deployment, tests, security, incident response, production readiness and next tasks. Include a release manifest with revision, migrations, configuration names, feature flags, external dependencies and rollback steps. No credentials in the repository.

Public release requires actual professional and legal reviews, resource verification, provider privacy checks, operational ownership, a funded budget, safety acceptance, security review and explicit launch authorization. Produce a checklist with evidence links and unresolved items. A green build alone cannot authorize release.

Final owner report in Hebrew, one screen plus evidence links:

1. What works end to end and where to open it.
2. What is simulated, externally blocked or awaiting review.
3. Passed, failed and skipped checks with revision and test report.
4. Actual spend versus estimates and current safeguards.
5. One consolidated list of unavoidable owner actions, if any, with secure setup instructions.
6. Next executable task and exact resume command or prompt.

**Begin execution immediately after reading. Keep working through all unblocked tasks without waiting for “continue”.**
