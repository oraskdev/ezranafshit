# Retention schedule

Status: engineering draft — not reviewed by counsel. Periods below are what the code does today, not legally validated periods.

Related: [DATA_FLOWS.md](DATA_FLOWS.md) · [LEGAL_REVIEW.md](LEGAL_REVIEW.md) · [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md)

## 1. Principles as built

- Guest conversation content is never persisted, so it has no retention period on our side. Provider-side retention is separate and TO VERIFY.
- Account data lives until the person deletes it. There is no inactivity expiry for accounts today.
- Operations data is aggregate-only and pruned on a fixed schedule.
- Records that prove who approved or changed something (audit, approvals, configuration history, finance) are kept; their legally required minimum and maximum periods are TO VERIFY with counsel and an accountant.

## 2. Volatile stores

| Store / key | Content | Lifetime | Ends early when |
|---|---|---|---|
| Browser tab memory | Credential, sealed context, visible messages | Until refresh or tab close | End, quick exit, expiry |
| `hfy:gs:<id>` (Redis; process memory in dev) | Session metadata and sealing key, no content | TTL = min(`GUEST_INACTIVITY_MINUTES`, time left to the hard cap). Defaults: 30 minutes of inactivity, hard cap `GUEST_MAX_SESSION_MINUTES` = 180. Allowed ranges 1–240 and 5–720 | `POST /api/session/end`, quick exit |
| Inactivity warning | — | The client warns 5 minutes before idle expiry; `POST /api/session/extend` resets the idle timer, never beyond the hard cap | — |
| `hfy:lock:<sessionId>` | Turn lock | 90 seconds | Turn completes, interruption |
| `hfy:rl:<rule>:<subject>:<window>` | Rate-limit counter; subject is a daily-rotating keyed hash of the IP address, a session id or an account id | One window: 60 s (turns, events), 600 s (session start, auth, donate, voice preview), 900 s (admin login), 3,600 s (contact send) | — |
| In-process caches | Flags (5 s), budget status (10 s), resource overlay (15 s), prices (60 s) | As stated | Admin action invalidates on the same replica |

Redis must run without disk persistence and without backups, otherwise sealing keys and session metadata would outlive their TTL in snapshots. This is a deployment setting — TO VERIFY.

Sessions that simply expire are removed by the store's TTL. They are not counted in `session_ended` or `session_seconds`, which are recorded only on an explicit end.

## 3. PostgreSQL

| Table | Holds | Retention today | Removed by |
|---|---|---|---|
| `accounts` | Recovery-code hash and lookup, locale, country | Until the person deletes the account | `DELETE /api/account` (hard delete, cascade) |
| `account_sessions` | Token hash, expiry | Valid 30 days; row deleted 1 day after expiry or revocation | Retention job |
| `consents` | Kind, version, granted/revoked timestamps | Until account deletion (revoked rows are kept as history) | Cascade |
| `consent_versions` | Version register | Kept | — |
| `memories` | Encrypted facts | Until deleted | Per item; all on `memory` consent revocation; cascade |
| `contacts` | Encrypted label and address, address hash, status | `pending` rows deleted when the 7-day verification window ends; `verified` until revoked; `revoked` rows keep the label and the keyed hash of the address (the address itself is overwritten) until consent revocation or account deletion | Retention job; `revokeConsent`; cascade |
| `contact_messages` | Status, body hash, flags, provider reference | `previewed` older than 1 day deleted; `sent` / `failed` / `canceled` deleted after 90 days; a row left in `pending` by a crash is not pruned | Retention job; cascade |
| `usage_buckets` | Hourly aggregate counters | 25 months | Retention job |
| `latency_histograms` | Hourly latency buckets | 13 months | Retention job |
| `cost_buckets`, `pricing_versions`, `budgets`, `budget_alerts`, `invoice_reconciliations` | Metered units, prices, caps, alert markers, reconciliations | Kept (no pruning) | — |
| `admin_users` | E-mail, password hash, encrypted TOTP secret, role | Kept until removed by hand | Manual SQL |
| `admin_sessions` | Token hash, MFA and re-auth timestamps | Valid 8 hours; row deleted 7 days after expiry or revocation | Retention job |
| `audit_events` | Hash-chained audit trail | Kept indefinitely. Deleting old rows would break chain verification, which starts from the first row | — (period TO VERIFY) |
| `feature_flags`, `config_history`, `prompt_versions`, `release_approvals`, `incidents` | Operational state and history | Kept | — |
| `resource_entries`, `country_policies`, `article_reviews` | Review decisions with reviewer identity | Kept (version history is the evidence) | — |
| `finance.donations` | Donation ledger (no donor identity) | Kept; statutory bookkeeping period TO VERIFY | — |
| `finance.webhook_events` | Event id + payload hash for de-duplication | 180 days | Retention job |
| `finance.sponsorships`, `finance.grants`, `finance.funding_goals`, `finance.allocations`, `finance.consumption` | Funding ledgers | Kept; period TO VERIFY | — |

## 4. Logs, vendors and the browser

| Location | Retention | Status |
|---|---|---|
| Application stdout (event names and counts only) | Set by the hosting platform | TO VERIFY |
| Hosting platform request logs (IP, path, user agent) | Set by the hosting platform | TO VERIFY; minimise in platform settings |
| AI providers (LLM, safety evaluator, STT, TTS) | Per contract and endpoint | TO VERIFY, including training opt-out and Zero Data Retention eligibility |
| E-mail provider message logs | Per contract | TO VERIFY |
| Payment provider | Per contract and financial law | TO VERIFY |
| Preference cookies | 1 year | Built |
| Account cookie / admin cookie | 30 days / 8 hours | Built |
| Service worker cache | Until the cache version changes | Built; holds public help only |

## 5. Backups

| Property | Target | Status |
|---|---|---|
| Encryption at rest | Encrypted | TO VERIFY with the database vendor |
| Expiry | No backup older than 35 days. The privacy page states "within 35 days at most" | TO VERIFY: the vendor plan and settings must actually enforce it |
| Content | All PostgreSQL tables, including ciphertext of memories and contacts | — |
| Field keys | `FIELD_ENCRYPTION_KEYS` are held in the host's secret store, not in the database, so a database backup alone does not reveal memory or contact plaintext | Built |
| Redis | No backups, no persistence | TO VERIFY |
| Restore exercise | See [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md) §9 | Not yet performed |

## 6. The retention job

`scripts/retention.ts` (`pnpm retention`, needs `DATABASE_URL`). It prints one JSON line with the number of rows removed per rule and nothing else.

| Rule | SQL condition |
|---|---|
| `expired_account_sessions` | expired or revoked more than 1 day ago |
| `expired_admin_sessions` | expired or revoked more than 7 days ago |
| `unverified_contacts` | `status = 'pending'` and verification window passed (removes the stale verification token with the row) |
| `abandoned_previews` | `previewed` messages older than 1 day |
| `old_contact_messages` | `sent` / `failed` / `canceled` older than 90 days |
| `old_webhook_events` | older than 180 days |
| `old_usage_buckets` | older than 25 months |
| `old_latency` | older than 13 months |

Not handled by the job, by design or by omission:

- Guest sessions and rate-limit counters: they expire in Redis by TTL; there is no rate-limit table to prune.
- `contact_messages` stuck in `pending`, revoked `contacts` rows, `cost_buckets`, audit and finance tables.
- Scheduling: the script is meant to run daily. No scheduler definition (for example a cron entry in a deployment blueprint) is in the repository at the time of writing; it must be configured at deploy time and its last successful run monitored.

## 7. Deletion and backups: restore handling

### What happens today

1. A person deletes a memory, revokes a consent or deletes the account. The rows are removed from the live database immediately.
2. Backups taken before that moment still contain the rows (memories and contact addresses as ciphertext) until those backups expire.
3. **No deletion log is kept.** Account deletion leaves no record of the deleted account id; only the aggregate counter `account_deleted` increases.

### Consequence

If a backup taken at time T is restored, every deletion and revocation made between T and the restore is undone, and the system cannot tell which rows those were. Concretely: deleted accounts become usable again by whoever holds the recovery code, deleted memories reappear to their owner and would again be sent to the model if `memory` consent is active in the restored data, revoked contacts become sendable again, and revoked consents become active again.

### Procedure for any restore

1. Turn on `outage_mode`, and turn off `memory` and `messaging` ([INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md) §1) before the restored database receives traffic.
2. If the pre-restore database is still readable (corruption of some tables, operator error, migration rollback), export from it, ids only and no content: `accounts.id`; `memories.id`; `contacts(id, status)`; `consents(account_id, kind, revoked_at)`.
3. Restore the backup into a new instance. Record backup timestamp T.
4. Reconcile in the restored database: delete accounts, memories and contacts that existed at T but are absent from the step-2 export; re-apply contact revocations and consent revocations; when a `memory` or `contacts` consent is revoked, delete the dependent rows as `revokeConsent` does.
5. If the pre-restore database is not readable (true disaster), reconciliation is impossible. Record this in the incident, keep `memory` and `messaging` off, and decide with counsel whether affected people must be told. There is no contact channel to account holders, so a notice on the site may be the only route.
6. Revoke all account and admin sessions restored from the backup (`UPDATE … SET revoked_at = now()`), run the retention job, verify the audit chain on `/admin/audit`, then lift the switches.
7. Destroy the damaged instance and any ad-hoc dumps created during the work. Record the exercise as an incident.

### Mitigations in place

- The exposure window is bounded by backup expiry (target ≤ 35 days, TO VERIFY).
- Restored memories and contact addresses are ciphertext; plaintext needs `FIELD_ENCRYPTION_KEYS`. Retired field keys must stay in the key ring for at least the backup window, or restored rows become unreadable.
- Accounts carry no name, e-mail or phone, and can be opened only with the recovery code.
- Restoring after a `SESSION_SECRET` change makes restored token hashes and recovery-code lookups unusable (see [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md) §2).

### Recommended change (not built)

Add an append-only deletion log holding only `(row type, id, deleted_at)`, stored outside the primary database's backup set or exported daily, retained slightly longer than the backup window (36 days) and then purged. Restores would replay it automatically. The log would itself be pseudonymous personal data and needs to be listed in this schedule when added.
