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

There are no default accounts. The staging database accepts connections only from inside Render, so run this from the service's Shell tab in the Render dashboard (paid plans), or temporarily add your IP under the database's Access Control and run it locally with the external connection string:

```bash
DATABASE_URL='<connection string>' SESSION_SECRET='<same value as the service>' FIELD_ENCRYPTION_KEYS='<same value as the service>' APP_ENV=staging APP_BASE_URL=https://ezranafshit.com STAGING_BASIC_AUTH='<same value>' pnpm admin:create you@example.org owner
```

It prints a one-time password and an authenticator setup key once.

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
