# Ezra Nafshit · עזרה נפשית

A free AI listening service, Israel first, Hebrew right-to-left. A person can talk or write at any hour, without an account, payment, name or phone number.

**It is not therapy, not a medical service, not a human operator and not a monitored rescue service.** The listener is an AI system and cannot summon help. Urgent help (verified local numbers) is always one tap away and works without the AI, without JavaScript and offline.

Status: private staging build. Professional, legal and clinical reviews are pending; public release is not authorised. See [docs/STATUS.md](docs/STATUS.md) and [docs/PRODUCTION_READINESS.md](docs/PRODUCTION_READINESS.md).

## Quick start

```bash
pnpm install --frozen-lockfile
```

```bash
pnpm bootstrap
```

```bash
pnpm dev
```

Open http://localhost:3000. With no configuration the app uses fake (simulated) providers and an in-process PostgreSQL, so nothing is sent anywhere and nothing costs money.

## Verify

```bash
pnpm check
```

One command: typecheck, lint, secret scan, task ledger, unit and integration tests, the 300-case safety scenario suite, a production build and browser tests. It writes `reports/check-latest.json`. It never calls a real model.

## Commands

| Command | Purpose |
|---|---|
| `pnpm bootstrap` | create local secrets, validate the environment, migrate and seed when `DATABASE_URL` is set |
| `pnpm check` | the single verification command (`--skip-e2e`, `--fast` available) |
| `pnpm db:migrate` / `pnpm db:rollback` | apply pending migrations / revert the newest one |
| `pnpm db:seed` | reference data and dated price estimates (`--synthetic` adds simulated aggregates, refused in production) |
| `pnpm admin:create <email> <role>` | create an admin (there are no defaults) |
| `pnpm smoke` | smoke test against a running instance (`BASE_URL`, `BASIC_AUTH`) |
| `pnpm bench:voice` | voice pipeline benchmark (simulated unless real providers are configured) |
| `pnpm eval:live` | gated, cost-capped live model evaluation; never part of `check` |
| `pnpm load <users>` | simulated concurrency profile against an isolated instance |
| `pnpm retention` | prune rows whose purpose has ended |

## Documentation

| Topic | File |
|---|---|
| Where things stand, how to resume | [docs/STATUS.md](docs/STATUS.md), [tasks.json](tasks.json), [docs/NEXT_TASKS.md](docs/NEXT_TASKS.md) |
| The full mandate | [docs/MASTER_BUILD.md](docs/MASTER_BUILD.md) |
| Decisions | [docs/DECISIONS.md](docs/DECISIONS.md) |
| Architecture, API | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/API.md](docs/API.md) |
| Product | [docs/PRODUCT.md](docs/PRODUCT.md) |
| Safety and crisis routing | [docs/SAFETY.md](docs/SAFETY.md) |
| Voice | [docs/VOICE.md](docs/VOICE.md) |
| Data flows, retention, security | [docs/DATA_FLOWS.md](docs/DATA_FLOWS.md), [docs/RETENTION.md](docs/RETENTION.md), [docs/SECURITY.md](docs/SECURITY.md) |
| Legal review packet | [docs/LEGAL_REVIEW.md](docs/LEGAL_REVIEW.md) |
| Admin console | [docs/ADMIN.md](docs/ADMIN.md) |
| Cost model, funding, templates | [docs/COST_MODEL.md](docs/COST_MODEL.md), [docs/FUNDING.md](docs/FUNDING.md), [docs/templates/](docs/templates/) |
| Country expansion | [docs/COUNTRY_EXPANSION.md](docs/COUNTRY_EXPANSION.md) |
| Deployment, load, incidents | [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), [docs/LOAD.md](docs/LOAD.md), [docs/INCIDENT_RESPONSE.md](docs/INCIDENT_RESPONSE.md) |
| Tests | [docs/TESTS.md](docs/TESTS.md) |
| Release | [docs/PRODUCTION_READINESS.md](docs/PRODUCTION_READINESS.md), [docs/RELEASE_MANIFEST.md](docs/RELEASE_MANIFEST.md) |

No credentials live in this repository. `.env.example` lists variable names only.
