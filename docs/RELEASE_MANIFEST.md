# Release manifest

Status: private staging release `pilot-1` (not a public release).

| Field | Value |
|---|---|
| Release id | `pilot-1` (the id checked by `releaseApproved()` in `src/session/service.ts`) |
| Branch | `claude/gracious-mayer-p4z6cz` |
| Revision | see `reports/check-latest.json` (`revision`) and `git log -1` |
| Staging | Render service `ezranafshit-staging`, Frankfurt, free plan; URL `https://ezranafshit-staging.onrender.com`; custom domain `ezranafshit.com` attached |
| Access | HTTP Basic gate; credentials in the Render dashboard (`STAGING_BASIC_AUTH`) |
| Runtime | Node.js 22, Next.js 16, PostgreSQL 16 |

## Migrations (apply in order; each has a `.down.sql`)

| Version | Content |
|---|---|
| `0001_core` | accounts, account sessions, consent versions and consents, encrypted memories, contacts and contact messages, resource entries, country policies, article reviews |
| `0002_operations` | usage buckets, latency histograms, pricing versions, cost buckets, budgets and alerts, invoice reconciliations, admin users and sessions, audit events, feature flags, config history, prompt versions, release approvals, incidents |
| `0003_finance` | separate `finance` schema: donations, webhook events, sponsorships, grants, funding goals, allocations, consumption |

## Configuration names (values live only in the environment)

Required in staging and production: `APP_ENV`, `APP_BASE_URL`, `DATABASE_URL`, `SESSION_SECRET`, `FIELD_ENCRYPTION_KEYS`. Staging also: `STAGING_BASIC_AUTH`. Production also: `REDIS_URL`.
Providers: `LLM_PROVIDER`, `STT_PROVIDER`, `TTS_PROVIDER`, `SAFETY_EVAL_PROVIDER`, `EMAIL_PROVIDER`, `PAYMENT_PROVIDER`, with `OPENAI_API_KEY`, `OPENAI_CHAT_MODEL`, `OPENAI_STT_MODEL`, `OPENAI_TTS_MODEL`, `OPENAI_MODERATION_MODEL`, `OPENAI_REALTIME_MODEL`, `OPENAI_TTS_VOICES`, `OPENAI_REASONING_EFFORT`, `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `XAI_API_KEY`, `XAI_MODEL`, `RESEND_API_KEY`, `STRIPE_SECRET_KEY`, `PAYMENT_WEBHOOK_SECRET`.
Limits: `MONTHLY_BUDGET_USD`, `CONTINUITY_RESERVE_PCT`, `GUEST_INACTIVITY_MINUTES`, `GUEST_MAX_SESSION_MINUTES`, `LIVE_EVAL_MAX_USD`.
Other: `FIELD_ENCRYPTION_ACTIVE_KEY`, `ALLOW_INDEXING`, `LOG_LEVEL`, `BRAND_*`. The full list is `.env.example`.

## Feature flags in this release (staging)

| Flag | Value | Note |
|---|---|---|
| `new_ai_sessions` | on | |
| `voice` | on | pipeline path |
| `realtime_voice` | off | environment-locked; synthetic testing only |
| `messaging` | off | no real messages are sent |
| `payments` | on | sandbox provider only |
| `live_payments` | off | environment-locked |
| `memory` | on | |
| `human_handoff` | off | environment-locked; interface only |
| `outage_mode` | off | |

## External dependencies

| Dependency | Used for | State on staging |
|---|---|---|
| OpenAI API | chat, transcription, speech, safety evaluator | live, USD 10 monthly cap enforced by the app |
| Anthropic API, xAI API | alternative chat and evaluator adapters | adapters verified by one live contract call each; not configured on staging |
| Resend | trusted-contact e-mail | adapter built; sending domain verified; fake provider on staging, no real message sent |
| Payment provider | donations | sandbox only |
| Render | hosting, PostgreSQL | free plans |
| Spaceship | domain and DNS | apex A record and `www` CNAME to Render; Google and Bing ownership records |

## Rollback

1. Render dashboard → service → Deploys → Rollback to the previous live deploy.
2. If the schema must be reverted: `pnpm db:rollback` (one migration per run).
3. Runtime switches: `/admin/operations` history; `outage_mode` for an immediate stop of AI generation.
4. Detailed steps: [DEPLOYMENT](DEPLOYMENT.md), [INCIDENT_RESPONSE](INCIDENT_RESPONSE.md).
