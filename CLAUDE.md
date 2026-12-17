# HERE FOR YOU / כאן בשבילך

Free AI listening service, Israel first, Hebrew RTL. Not therapy, not a medical service, not a monitored rescue service.

## Resume procedure (read this first in every session)

1. Read `docs/STATUS.md` (current checkpoint), then `tasks.json` (task states), then `docs/DECISIONS.md`.
2. Reconcile with reality: `git status`, `git log --oneline | head -20`, `pnpm check`.
3. Continue with the "Next executable task" in `docs/STATUS.md`. Do not ask the owner for a recap.
4. The full mandate is `docs/MASTER_BUILD.md`. Reply to the owner in concise Hebrew; code, docs and test names stay in English.

## Commands

- `pnpm bootstrap` – install, validate env, migrate and seed the local database
- `pnpm check` – the one verification command (typecheck, lint, unit, integration, scenarios, build, e2e, secret scan)
- `pnpm dev` – development server (fake providers, in-process PGlite unless `DATABASE_URL` is set)

## Rules that must hold in every change

- No guest conversation content in the database, logs, URLs, analytics or the service worker cache.
- Model output is untrusted. The model has no tools and triggers no actions.
- Never invent phone numbers, hours, partnerships, measurements or impact figures.
- Fake providers are simulations: label them, never count them as live validation, production rejects them.
- No secrets in the repository. `.env.example` lists names only.
- Never weaken a test to make it pass. Record blockers in `tasks.json` and move on.
- Brand strings live only in `src/config/brand.ts`.
