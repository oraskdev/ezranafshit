# Status

Checkpoint for resuming work. Read this first, then `tasks.json`, then `docs/DECISIONS.md`.

| | |
|---|---|
| Date of checkpoint | 2026-12-17 |
| Branch | `claude/gracious-mayer-p4z6cz` (the repository's only branch) |
| Last verified revision | recorded in `reports/check-latest.json` (`revision`); compare with `git log -1` |
| Working tree | clean after the final commit of the session |
| Verification | `pnpm check` → see "Checks" below |
| Private staging | https://ezranafshit.com (also https://ezranafshit-staging.onrender.com), HTTP Basic gate, `noindex` |

## What works end to end

- Guest conversation in writing and by voice, in one session, with one-tap start; nothing recoverable after end, refresh or quick exit.
- Urgent help page with 15 Israeli resources (source, check date, expiry, review status), without AI, JavaScript, cookies or network after a first visit.
- Safety routing (states 0–4), reviewed responses in four languages, sentence-level output screening, minors transition, stop words, silence.
- Optional account by recovery code, encrypted private memory, trusted contacts (e-mail, switched off), export and deletion.
- Hebrew admin console: six roles, TOTP, re-authentication, dashboard with drill-down, disclosure control, CSV, flags, directory and article review, audit trail, release gate.
- Cost metering with dated price versions, budget caps with admission control, planning calculator, sandbox donations with signed idempotent webhooks, transparency page.
- Country packs with an activation gate, four UI languages, ten sourced Hebrew article drafts with a review workflow.
- Private staging on Render with real OpenAI providers under a USD 10 monthly cap.

## Simulated, externally blocked or awaiting review

| Item | State |
|---|---|
| Local, CI and browser tests | fake providers (simulation); never counted as live validation |
| Live validation done | adapter contract calls (OpenAI, Anthropic, xAI), one 12-sample voice benchmark, staging smoke test, one staging voice turn |
| Live model evaluation at scale | not run (`pnpm eval:live`) |
| Voice latency | live p50 2.5 s; target 1.2 s not met |
| Load | 100 and 1,000 virtual users locally; 10,000 and 100,000 not run |
| Physical devices, real assistive technology | not tested (headless Chromium emulation only) |
| Help directory | all entries `pending_review`; needs a named human reviewer |
| Arabic and Russian | machine drafts, hidden in production |
| Articles | drafts, none reviewed |
| Trusted-contact e-mail | sending domain verified in Resend; no real message was sent; messaging stays off |
| Payments | sandbox only; live locked off |
| Clinical, legal, security reviews | all pending ([PRODUCTION_READINESS](PRODUCTION_READINESS.md)) |

## Checks

Command: `TEST_DATABASE_URL=… pnpm check` on Linux x64, Node.js 22, headless Chromium (emulation). Report with exact commands, exit codes and durations: `reports/check-latest.json`.

| Step | Result | Detail |
|---|---|---|
| typecheck | passed | `tsc --noEmit` |
| lint | passed | ESLint with the Next.js rules |
| secret scan | passed | no credential-shaped strings in tracked or untracked files |
| task ledger | passed | 52 tasks, every section of the brief covered |
| unit | passed | 61 tests |
| integration | passed | 29 tests (in-process PostgreSQL; the migration cycle also on a real PostgreSQL 16) |
| scenarios | passed | 300 synthetic conversation and flow cases plus 12 structure checks, no known gaps |
| build | passed | production build |
| browser (e2e) | passed | 33 tests against the production build with fake providers |

Failed: none. Skipped: none in this run (the real-PostgreSQL migration test is skipped when `TEST_DATABASE_URL` is unset).

Not part of `pnpm check`, run separately:

| Check | Result |
|---|---|
| Staging smoke test (`pnpm smoke`) | 17 of 17 passed against the deployed service, including denial of unauthenticated clients |
| Live voice benchmark | 12 samples; p50 2,502 ms: latency target not met ([VOICE](VOICE.md)) |
| Load profiles | 100 and 1,000 users run locally with zero errors; 10,000 and 100,000 not run ([LOAD](LOAD.md)) |
| Live model evaluation | not run |
| GitHub Actions | passed on revision `30fdf43` (the full `pnpm check`, including browser tests, on a clean runner) |
| Docker image build | not built in this environment |

## Spend

| | Estimate in the brief | Actual in this session |
|---|---|---|
| AI provider testing | up to USD 10 per key allowed by the owner | well under USD 1 in total across OpenAI, Anthropic and xAI: a handful of short contract calls, one 12-sample voice benchmark, two staging conversations. Exact figures are on each provider's usage page; the app's own meter starts with the staging deploy. |
| Hosting | USD 155–530 per month planning example | USD 0: Render free web service and free PostgreSQL |
| Domain, DNS, e-mail | — | no new purchase; records added to the existing domain |

Safeguards in force on staging: USD 10 monthly cap enforced by the app (`MONTHLY_BUDGET_USD`), voice restricted at 90%, no new sessions at 100%, live payments and messaging locked off.

## Owner actions (one list)

1. **Rotate every key that was pasted in chat** (Render, Resend, xAI, Spaceship, Anthropic, OpenAI) once this session ends, and put the new OpenAI key in the Render dashboard (service `ezranafshit-staging` → Environment → `OPENAI_API_KEY`). Impact: the pasted keys must be treated as exposed. Everything already works with the current ones.
2. **Decide whether the GitHub repository should be private.** It is currently public. No secret is in it, but the code is visible. Location: GitHub → Settings → General → Danger zone.
3. **Read the staging password** in the Render dashboard (`STAGING_BASIC_AUTH`, user `reviewer`) and share it only with testers.
4. **Create your admin user** with the command in [DEPLOYMENT](DEPLOYMENT.md) ("Create your admin user"). Default if skipped: the admin console stays unused; the site works without it.
5. **Have a Hebrew speaker test a call** on staging and send notes; then start the professional reviews listed in [PRODUCTION_READINESS](PRODUCTION_READINESS.md) and the legal packet in [LEGAL_REVIEW](LEGAL_REVIEW.md). The name "עזרה נפשית" is flagged there because it is close to the name of an existing human crisis line.
6. **Staging database expires on 2027-01-16** (Render free plan, no backups). Default: let it expire; staging holds no real data. Alternative: upgrade it in the Render dashboard.

## Next executable task

`VOICE-4` in [NEXT_TASKS](NEXT_TASKS.md): stream synthesis to the browser and re-run the voice benchmark.

Resume prompt: "Read CLAUDE.md, docs/STATUS.md and tasks.json, reconcile with git and `pnpm check`, then continue with the first unblocked task in docs/NEXT_TASKS.md."
