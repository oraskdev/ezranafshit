# Incident response runbooks

Status: engineering draft — not reviewed by a security professional or counsel; no runbook here has been exercised.

Related: [DATA_FLOWS.md](DATA_FLOWS.md) · [RETENTION.md](RETENTION.md) · [LEGAL_REVIEW.md](LEGAL_REVIEW.md) · [FUNDING.md](FUNDING.md)

Rules for every incident: open an incident record (`/admin/operations` → "אירועים", action `incident.open`; never put personal data in the summary), contain first, write down times and actions, and do not copy user data into chats, tickets or e-mail. Urgent help (`/help`) must stay reachable throughout; it renders from the typed country pack even when the database is down, and is cached offline by the service worker after a first visit.

## 1. Containment: kill switches and outage mode

Switches are defined in `src/config/flags.ts`. Deploy-time defaults come from `FLAG_*` environment variables; runtime overrides are rows in `feature_flags`.

| Flag key | Env default | Effect when off (or, for `outage_mode`, when on) |
|---|---|---|
| `new_ai_sessions` | `FLAG_NEW_AI_SESSIONS` | `POST /api/session/start` answers `ai_sessions_disabled`. Sessions already running continue until they end or expire |
| `voice` | `FLAG_VOICE` | New voice sessions and every `/api/voice/turn` are refused at once, including in running sessions; text continues |
| `realtime_voice` | `FLAG_REALTIME_VOICE` | Speech-to-speech credential endpoint refuses. Always refused in production |
| `messaging` | `FLAG_MESSAGING` | Contact enrolment, preview and send refuse with `messaging_disabled` |
| `payments` | `FLAG_PAYMENTS` | Checkout and webhook endpoints answer 503. Provider retries of webhooks are refused while it is off |
| `live_payments` | `FLAG_LIVE_PAYMENTS` | A non-sandbox provider is refused for checkout and webhooks; forced off whenever `payments` is off |
| `memory` | `FLAG_MEMORY` | Saved facts are no longer added to prompts and new facts cannot be saved; viewing, deleting and export keep working |
| `human_handoff` | `FLAG_HUMAN_HANDOFF` | Interface only; nothing is implemented behind it |
| `outage_mode` | none (runtime only) | When **on**: forces `new_ai_sessions` off and disables voice preview. Static help remains |

How to flip a switch:

1. Sign in at `/admin/login` (password, then TOTP) with the `owner` or `operations` role (`manage_flags`).
2. Open `/admin/operations`. The table shows each flag, its environment default and its current state.
3. Press the button in the row (הפעלה / כיבוי). The action `flag.set` is sensitive: if the last password + TOTP confirmation is older than 5 minutes the console asks for re-authentication.
4. The change writes `feature_flags`, `config_history` and an audit event. Other replicas pick it up within about 5 seconds (flag cache).

Limits to know before relying on a switch:

- `live_payments`, `realtime_voice` and `human_handoff` cannot be turned on at runtime when the environment has them off.
- **Runtime overrides depend on the database.** If the database is unreachable, each replica falls back to the environment defaults, so a switch that was turned off only in the console comes back on. For a durable stop, also set the `FLAG_*` variable to `false` and redeploy.
- No switch ends running conversations. To end all of them, delete the `hfy:gs:*` keys in Redis (people see "session expired"; their context becomes unreadable).
- Full stop of AI processing: `outage_mode` on, `voice` off, then remove provider keys or set the monthly cap to 0 (§6).

## 2. Credential rotation

Every secret is a host environment variable (names in `.env.example`, validation in `src/config/env.ts`). Each environment has its own values. Any secret that has ever been pasted into a chat, ticket, e-mail or commit must be treated as exposed and rotated before it protects real data.

| Secret | Protects | How to rotate | What breaks during or after |
|---|---|---|---|
| `DATABASE_URL` (password inside) | All PostgreSQL data | Rotate the password at the database vendor, update the variable, redeploy | Brief errors until all replicas restart; `/api/ready` reports `database: fail` |
| `REDIS_URL` | Session store | Rotate at the vendor, update, redeploy | Replicas with the old URL lose sessions; rate limiting fails closed |
| `SESSION_SECRET` | Keyed hashes of every token and lookup | See below — **not safe to rotate today without data loss** | See below |
| `FIELD_ENCRYPTION_KEYS`, `FIELD_ENCRYPTION_ACTIVE_KEY` | Memories, contact labels and addresses, admin TOTP secrets | See below | Nothing, if the old key stays in the ring |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `XAI_API_KEY` | Spend and access at the AI vendor | Create a new key at the vendor, update, redeploy, revoke the old key, check vendor usage for the exposure period | Turns fail with reviewed "AI unavailable" text between revocation and redeploy; do the redeploy first |
| `RESEND_API_KEY` | Ability to send e-mail as the brand domain | Same pattern | Contact messages fail and are marked `failed` |
| `STRIPE_SECRET_KEY` | Creating checkouts, reading the payment account | Roll the key at the provider, update, redeploy | Checkout creation fails until redeploy |
| `PAYMENT_WEBHOOK_SECRET` | Authenticity of payment events | Roll the signing secret at the provider and update the variable together | Events signed with the other secret are rejected (`bad_signature`); the provider retries; verify the ledger afterwards |
| `STAGING_BASIC_AUTH` | The private staging gate | Change the value, redeploy, tell reviewers | Old credentials stop working |
| Admin password / TOTP | One admin account | No reset tool exists: disable the row by SQL and create a new admin with `pnpm admin:create` (e-mail must be unique) | That admin is locked out until re-created |

### `SESSION_SECRET`

What it is used for in code: `hashToken` (guest session secrets, `account_sessions.token_hash`, `admin_sessions.token_hash`, `contacts.verify_token_hash`), the recovery-code lookup `accounts.recovery_lookup`, `contacts.address_hash`, the daily IP hash for rate limits, and the fixed perturbation applied to report cells (`cellNoise` in `src/reporting/reports.ts`).

Effects of changing it:

| Area | Effect |
|---|---|
| Guest conversations | All end immediately (credentials no longer verify) |
| Account and admin sessions | Everyone is signed out |
| Pending contact verification links | Stop working |
| **Existing accounts** | **Recovery codes can no longer be found.** `recovery_lookup` cannot be recomputed without the code, which is never stored. Account holders lose access to their memories and contacts and can no longer export or delete them themselves |
| Duplicate-contact detection | Misses contacts enrolled before the change |
| Rate-limit counters | Reset |
| Report perturbation | Breakdown values shift by a few units; comparing reports from before and after the change weakens the protection against differencing |

Assessment input: knowing `SESSION_SECRET` alone does not let an attacker sign in, because every token is random and only its keyed hash is stored. Combined with a database copy it allows testing guesses of a contact's e-mail address against `address_hash`, and combined with Redis access it allows linking that day's rate-limit keys to IP addresses.

Procedure today: rotate only if the secret is believed exposed **and** the loss of all accounts is accepted, or after shipping support for a previous secret (verify with the old secret, rewrite the lookup with the new one at next sign-in). Record the decision in the incident.

### Field encryption keys

Format: `FIELD_ENCRYPTION_KEYS="id1:<base64 32 bytes>,id2:<base64 32 bytes>"`. Every ciphertext carries its key id (`v1.<keyId>.…`).

1. Generate a new 32-byte key and add it to the ring under a new id; keep the old entry.
2. Set `FIELD_ENCRYPTION_ACTIVE_KEY` to the new id and redeploy. New writes use the new key; old rows still decrypt.
3. Re-encrypt memories: `rotateMemoryKeys(activeKeyId)` in `src/memory/index.ts` processes up to 500 rows per call; run it until it returns 0. No command-line wrapper exists yet.
4. Contact labels and addresses and admin TOTP secrets have no re-encryption routine. Until one exists, the old key must stay in the ring.
5. Remove a retired key only when no row uses it **and** no backup that may be restored contains rows under it (at least the backup window, see [RETENTION.md](RETENTION.md) §5).

If a field key is believed exposed, the ciphertext it protects must be treated as readable by whoever also has a database copy.

## 3. Compromised admin session or admin account

1. Contain: `UPDATE admin_users SET status = 'disabled' WHERE email = …` — every session of that admin stops at the next request. To cut one session only: `UPDATE admin_sessions SET revoked_at = now() WHERE admin_id = …`. There is no console button for this.
2. Review `/admin/audit` for that actor: flag changes, budget and price changes, approvals of resources, countries, prompts, articles and releases, finance entries, CSV exports (`report.export`). Confirm the chain check on that page reports intact.
3. Revert: flags and budget in the console; withdraw wrongly approved resources or country status (`resource.review`, `country.set`); correct finance rows.
4. Scope of what an admin session can see: aggregate reports with small-cell suppression, finance ledgers, audit trail, configuration. It cannot see conversations (none exist), memories or contacts.
5. Re-create the admin with a new password and TOTP secret. Check the lockout fields (`failed_attempts`, `locked_until`) on other admins for signs of guessing.

## 4. Suspected data breach: assessment

Start from what each store can expose.

| Store reached by the attacker | What could be affected | What could not |
|---|---|---|
| PostgreSQL only | Account ids, locales, countries, consent history, ciphertext of memories and contacts, keyed hash of contact addresses, message metadata, admin e-mails and roles, password and recovery-code hashes (scrypt), audit trail, aggregates, finance ledgers (sponsor and funder names) | Conversation content (never stored); plaintext of memories and contact addresses without the field keys; card or donor data |
| PostgreSQL + `FIELD_ENCRYPTION_KEYS` | Plaintext of saved memories; contact labels and e-mail addresses; admin TOTP secrets | Conversation content |
| Redis only | Live session metadata: sealing keys, safety state and category, minor flag, account id of signed-in sessions, hashed IP counters | Conversation content, unless the attacker also captured the sealed blob from a browser or the network |
| Application host (environment and memory) | All secrets; message text and audio passing through during the intrusion; ability to call vendors | Past conversations |
| AI, e-mail or payment vendor | Whatever that vendor retained under its terms — TO VERIFY | — |
| Backups | As PostgreSQL, for up to the backup window | — |

Steps: contain (§1, §2) → preserve logs and the audit trail → establish the window and the stores reached → rotate every secret the attacker could have read → record findings in the incident → post-incident review (§10).

Questions for counsel, to be answered now rather than during an incident ([LEGAL_REVIEW.md](LEGAL_REVIEW.md) §4):

- Which events count as a "severe security incident" for this database's security level, and what are the notification duty and deadline towards the Privacy Protection Authority?
- When must data subjects be told, and how, given that account holders have no contact details on file? Is a notice on the site sufficient?
- Do trusted contacts (third parties whose addresses are stored) have to be notified?
- What are the duties when the breach is at a vendor?
- Who is authorised to speak for the operator?

## 5. Provider outage

Built behaviour: LLM error or timeout (10 s to first token, 30 s total) → reviewed "AI unavailable" text; safety-evaluator failure or timeout (3.5 s) → fail closed: no model generation, reviewed fallback text, help offered; STT failure → `stt_failed` event; TTS failure → the text is still shown. Counters: `provider_error`, `provider_timeout`, `safety_fail_closed`.

1. Confirm on the dashboard and at the vendor's status page.
2. If voice only is affected, turn `voice` off. If the LLM or evaluator is down for long, turn `outage_mode` on so people get a clear message instead of repeated failures.
3. Do **not** switch to another AI vendor ad hoc. Changing `LLM_PROVIDER` or `SAFETY_EVAL_PROVIDER` sends user content to a different company; it needs the same privacy check and approval as the first one.
4. Database down: `/api/ready` fails, flags revert to environment defaults, admission fails closed for paid providers; help stays up. Redis down: sessions cannot start or continue.

## 6. Budget exhaustion

Built behaviour (`src/reporting/budget.ts`): thresholds 50 / 75 / 90 / 100 % of the monthly cap. At 90 % new voice sessions are refused; at 100 % no new sessions start, while running conversations at safety state ≥ 2 continue inside the continuity reserve (`CONTINUITY_RESERVE_PCT`, default 10 % of the cap); when the reserve is used up everything gets the reviewed "budget limited" text and help. With paid providers and no approved cap, no AI session starts.

1. Alerts are rows in `budget_alerts` shown on `/admin/finance`; nothing is pushed by e-mail or pager. Someone must look.
2. Spend is computed only from usage that has a price in `pricing_versions`. Enter prices before enabling a paid provider; watch the `unpriced_usage` counter. Unpriced usage is counted as zero cost and does not move the cap.
3. Only the global cap (`provider = '*'`) is enforced.
4. Raising the cap is a spending decision: `finance` or `owner` role, action `budget.set`, re-authentication, audited. Never raise it to hide a metering fault.
5. Reconcile against the vendor invoice at month end (`reconcile.add`).

## 7. Stale or incorrect emergency resource

Built behaviour: an entry past `expiresOn` is hidden automatically; production shows only `approved` entries; AI sessions for a country stop when it lacks a fresh ambulance, police or emotional-support entry (`verified_resources_missing_or_stale`).

1. Wrong number or hours reported: a `safety_reviewer` or `owner` withdraws the entry at `/admin/safety` (`resource.review`, decision `withdrawn`). The help page and directory API drop it within about 15 seconds per replica. Caution: the model-output phone allow-list in `src/conversation/engine.ts` is built from the typed pack without the review overlay, so a withdrawal made only in the console does not yet remove the number from what the model may say; until that is changed, correct the pack and deploy, or stop new AI sessions.
2. Verify against the service's own official source; correct the typed pack (`src/countries/packs/il.ts`), bump `verifiedOn` / `expiresOn`, deploy, then approve as a named reviewer.
3. People who opened `/help` earlier may still see the old entry offline until their service worker cache refreshes; the page shows verification dates.
4. If the mistake could have sent someone to a wrong emergency number, treat it as a high-severity incident and involve the clinical reviewer.

## 8. Unsafe model output report

There is no in-product report button and no transcript, so a report arrives out of band (contact e-mail) and must be handled without asking the person to resend sensitive content.

1. Record date, time, language and channel; record wording only if the person volunteers it.
2. Compare with the `output_blocked` and safety counters for that hour; note component versions from `/admin/safety` (engine, output rules, reviewed responses, prompt fingerprint).
3. Reproduce with synthetic text against fake providers first, then, if approved and within the evaluation cap, against the live model.
4. If reproducible and harmful: turn `new_ai_sessions` off (or `outage_mode` on) until fixed; add an output rule or lexicon entry with a regression scenario under `tests/scenarios`; have the clinical reviewer assess the fix; re-review the prompt version if it changed.
5. Never weaken a scenario to make the suite pass.

## 9. Backup restoration exercise

Run on an isolated instance, never in place, at least before pilot and after any schema change.

1. Record the backup id and timestamp; confirm it is encrypted and inside the expiry window.
2. Restore into a new empty database; point a private app instance at it with the same `FIELD_ENCRYPTION_KEYS` and `SESSION_SECRET`.
3. Run `pnpm db:migrate` (should report "nothing to do") and `pnpm smoke` against the instance.
4. Verify: row counts per table against the source; a synthetic account can sign in with its recovery code and read its synthetic memory (proves keys match); `/admin/audit` chain check is intact; finance totals equal the source; `usage_buckets` totals equal the source; no table contains conversation text (run the canary dump from [DATA_FLOWS.md](DATA_FLOWS.md) §5).
5. Exercise deletion handling from [RETENTION.md](RETENTION.md) §7 with a synthetic account deleted after the backup time.
6. Record duration, problems and the data-loss window; destroy the restored instance; file the result as an incident of kind `restore_exercise`.

## 10. Post-incident review template

```
Incident id / kind / severity:
Detected (time, by whom, how):
Contained (time, switch or action):
Closed (time):
What happened (facts only, no personal data):
Stores and secrets reached (see §4 table):
People possibly affected (categories and counts if known; "unknown" is an answer):
Vendor involvement:
Notifications made or decided against (who decided, on whose advice):
What worked:
What did not:
Changes (code, configuration, runbook, tests) with owner and date:
Evidence links (audit ids, config history, commits):
Reviewed by (security / clinical / legal as relevant):
```
