# Deployment runbook

Status: private staging is deployed on Render free plans. Production is not defined and not authorised.

## Environments

| | Local | Private staging | Production |
|---|---|---|---|
| Where | your machine | Render service `ezranafshit-staging` (Frankfurt) | not created |
| Access | localhost | HTTP Basic gate (`STAGING_BASIC_AUTH`) + `noindex`; health endpoints open | requires every item in [PRODUCTION_READINESS](PRODUCTION_READINESS.md) |
| Database | in-process PostgreSQL or Docker Compose | Render PostgreSQL free plan (expires 30 days after creation, no backups) | managed PostgreSQL with encrypted backups |
| Session store | memory or Redis | **in-memory** (the workspace's single free key-value slot is taken); sessions end when the instance restarts or sleeps | Redis without persistence (required by config) |
| Providers | fake | OpenAI (chat, transcription, speech, safety evaluator) under a USD 10 monthly cap | approved providers only |
| Secrets | `.env.local` (generated) | Render dashboard environment | separate set |

## Local

```bash
pnpm install --frozen-lockfile
```

```bash
pnpm bootstrap
```

```bash
pnpm dev
```

```bash
pnpm check
```

With Docker: `docker compose up -d db cache`, then set `DATABASE_URL` and `REDIS_URL` as shown in the generated `.env.local`.

## Staging (Render)

`render.yaml` is the blueprint. The running staging service was created through the Render API with the same settings.

- Build: `npm install -g pnpm@10.28.0 && pnpm install --frozen-lockfile --prod=false && pnpm build`
- Start: `pnpm db:migrate && pnpm db:seed && pnpm start` (migrations are idempotent; free plans have no pre-deploy step)
- Health check: `/api/health`. Readiness: `/api/ready` (database, session store, configuration; turns to `draining` on SIGTERM).
- Auto-deploy is off. Deploy a revision from the Render dashboard ("Manual Deploy → Deploy latest commit") or the API.

Verify after every deploy:

```bash
BASE_URL=https://ezranafshit-staging.onrender.com BASIC_AUTH='reviewer:<password from the Render dashboard>' pnpm smoke
```

The smoke test first proves that an unauthenticated client is refused.

### Create your admin user

There are no default accounts. On a host without a shell (Render free plan), set `ADMIN_BOOTSTRAP_EMAIL` and
`ADMIN_BOOTSTRAP_PASSWORD` (12 characters or more) in the service environment and redeploy: while the admin
table is empty, the start-up seed creates one owner account. Remove both variables afterwards. With a shell,
`pnpm admin:create you@example.org owner` does the same and prints a generated password.

At the first sign-in the console shows a QR code for an authenticator app, and a six-digit code is required from
then on. `ADMIN_MFA_REQUIRED=false` switches the second factor off (staging only: production refuses to start
with it). On the staging site it is currently off at the owner's instruction.

### Sign-in to the private staging site

Browsers get a sign-in page; the user name and password are the two halves of `STAGING_BASIC_AUTH`
(`user:password`). Tools can still use HTTP Basic.

### Live calls, model order, traffic

- `FLAG_REALTIME_VOICE=true` and `OPENAI_REALTIME_MODEL` switch on live speech-to-speech calls ([VOICE](VOICE.md)). Not accepted in production.
- A second or third conversation model appears in the console (Models) once its key and model name are set (`ANTHROPIC_API_KEY` + `ANTHROPIC_MODEL`, `XAI_API_KEY` + `XAI_MODEL`).
- Visitors and page views are counted by the site itself; nothing needs configuring. Search impressions are read in Google Search Console and Bing Webmaster Tools; the sitemap to submit there is `/sitemap.xml` once the site is public.

## Rollback

1. Application: in Render, open the service's Deploys list and choose "Rollback" on the last good deploy (or redeploy the previous commit). The app keeps working with a newer schema because migrations only add.
2. Schema, only if a migration itself must be undone: `pnpm db:rollback` reverts the newest migration. Tests prove a one-step rollback keeps unrelated data (`tests/integration/reports-migrations.test.ts`).
3. Configuration: flags changed in the console are listed in `/admin/operations` history; flip them back there.
4. Emergency: turn on `outage_mode` in `/admin/operations`. AI stops; help pages keep working.

## Outage mode and kill switches

Independent switches: `new_ai_sessions`, `voice`, `realtime_voice`, `messaging`, `payments`, `live_payments`, `memory`, `human_handoff`, `outage_mode`. See [INCIDENT_RESPONSE](INCIDENT_RESPONSE.md). Emergency information stays available in every combination.

## Domain

`ezranafshit.com` is registered at Spaceship (nameservers `launch1/launch2.spaceship.net`). Records currently set: Google site verification (TXT at the apex) and Bing verification (CNAME). Verification proves ownership only; every page still sends `noindex` and the staging gate refuses crawlers.

## Before production

Do not reuse staging. Create a separate service, database (with backups), Redis (persistence off), secrets and provider keys; set `APP_ENV=production`; configuration validation then rejects fake providers, a missing safety evaluator, realtime voice and a missing cache. AI sessions additionally stay closed until the country, its resources and all nine review areas are approved in the console.
