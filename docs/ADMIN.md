# Admin console

Status: engineering documentation of the current build — professional reviews pending

The console is a Hebrew, right-to-left set of server-rendered pages under `/admin`. It shows
aggregates and configuration only. There is no screen, query or export that can show a guest
conversation, because conversations are not stored ([ARCHITECTURE](ARCHITECTURE.md) §4).
Related: [API](API.md) · [SECURITY](SECURITY.md) · [COST_MODEL](COST_MODEL.md) · [SAFETY](SAFETY.md) ·
[INCIDENT_RESPONSE](INCIDENT_RESPONSE.md) · [FUNDING](FUNDING.md) · [DEPLOYMENT](DEPLOYMENT.md)

## 1. Roles and permissions (`src/admin/auth.ts`)

| Permission | owner | operations | finance | content reviewer | safety reviewer | auditor | Re-auth |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| `view_dashboard` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | |
| `export_csv` | ✓ | ✓ | ✓ | | | ✓ | |
| `view_finance` | ✓ | | ✓ | | | ✓ | |
| `manage_finance` | ✓ | | ✓ | | | | ✓ |
| `manage_budget` | ✓ | | ✓ | | | | ✓ |
| `manage_flags` | ✓ | ✓ | | | | | ✓ |
| `manage_incidents` | ✓ | ✓ | | | | | |
| `review_content` | ✓ | | | ✓ | | | |
| `review_resources` | ✓ | | | | ✓ | | ✓ |
| `review_prompts` | ✓ | | | | ✓ | | ✓ |
| `approve_country` | ✓ | | | | | | ✓ |
| `approve_release` | ✓ | | | | | | ✓ |
| `view_audit` | ✓ | | | | | ✓ | |
| `manage_admins` | ✓ | | | | | | ✓ |

Roles are checked on the server for every page (`requireAdminPage`) and every mutation
(`requireAdminApi`); the navigation only hides links. "Re-auth" marks the `SENSITIVE` permissions.

## 2. Identity

| Topic | Behaviour |
|---|---|
| Creating an admin | CLI only: `pnpm admin:create <email> <role>` (`scripts/admin-create.ts`) with `DATABASE_URL`. The password comes from `ADMIN_PASSWORD` (≥ 14 characters) or is generated and printed once, together with the authenticator setup key and URI. There are no default accounts and no self-registration. The creation is audited with actor `cli`. |
| Stored secrets | password as a scrypt hash; TOTP secret encrypted with the field key ring, bound to the e-mail address |
| Login step 1 | e-mail + password → cookie `hfy_admin` for a session that is useless until step 2. Every failure gets the same `401`. An unknown e-mail still costs one hash. |
| Lockout | 5 wrong passwords lock the account for 15 minutes (`MAX_FAILED`, `LOCK_MINUTES`); also rate-limited to 8 attempts per 15 minutes per client |
| Login step 2 | TOTP (RFC 6238: SHA-1, 30 s, 6 digits, one step of drift either way). Success marks the session MFA-passed and counts as a fresh re-authentication. |
| Re-authentication | sensitive actions need password + TOTP within the last 5 minutes (`REAUTH_WINDOW_MS`); otherwise `403 reauth_required` and the form asks for both |
| Session | 8 hours; logout revokes it; disabling an admin revokes all of that admin's sessions |

Gaps: the TOTP step increments the failure counter but does not itself check the lock, so guessing
at step 2 is limited only by the rate limit; a code can be reused inside its validity window; there
is no screen to create, re-enable, change the role of, or reset the password or authenticator of an
admin (disabling exists as an action without a form).

## 3. Pages

| Page | Permission to open | Shows |
|---|---|---|
| `/admin/login` | — | two-step sign-in |
| `/admin` | `view_dashboard` | now: active sessions, average duration of ended sessions, voice/text split by turns, database and session-store health; counters for day / week / 30 days with trend against the previous period and simulated data shown separately; latency p50 / p95; spend, forecast, cap, remaining, measured cost per minute and per session; flag states; last-updated time |
| `/admin/metric/[metric]` | `view_dashboard` | one metric broken down by day, country, language or channel; one optional filter on a different dimension; sortable both ways; paginated; CSV export for roles with `export_csv` |
| `/admin/finance` | `view_finance` | month budget and level, alerts fired, usage and cost per provider and unit, dated price list, invoice reconciliations, funding in ILS (pledged, received net, allocated, consumed, sandbox shown apart), funded minutes, grants, sponsorships, planning calculator |
| `/admin/operations` | `manage_flags` | every flag with its environment default and current state, incidents, configuration history |
| `/admin/safety` | `review_resources` | versions of the safety components, prompt fingerprint and review status, the Israeli directory with per-entry review form, country statuses |
| `/admin/content` | `review_content` | articles with revision, status, reviewer, source count and the allowed transition |
| `/admin/audit` | `view_audit` | hash-chain verification result and the trail, 50 rows per page |
| `/admin/release` | `view_dashboard` (recording a decision: `approve_release`) | the nine review areas of release `pilot-1` with status, reviewer and evidence link |

Pages state when data is unavailable, zero or simulated, and never show secret values.

## 4. Actions (`src/admin/actions.ts`)

Every mutation is `POST /api/admin/action` with a name from this table: one zod schema, one
permission, one audit entry. Flag and budget changes also write `config_history`.

| Action | Permission | Effect |
|---|---|---|
| `flag.set` | `manage_flags` | sets a runtime override for one flag |
| `budget.set` | `manage_budget` | sets the monthly cap (overall `*` or one provider); clears that month's fired alerts |
| `price.add` | `manage_budget` | adds a dated price version with a source URL; closes the previous open version |
| `reconcile.add` | `manage_finance` | records an invoice total next to the metered total and marks that month's cost rows `reconciled` |
| `resource.review` | `review_resources` | appends a review version for a directory entry: `approved`, `pending_review` or `withdrawn`, with verification and expiry dates |
| `country.set` | `approve_country` | sets a country status; `approved` needs an evidence URL; a pack without entries cannot be approved or made a review candidate |
| `article.transition` | `review_content` | draft → in_review → approved → published → withdrawn (and the allowed steps back) |
| `prompt.review` | `review_prompts` | records `reviewed`, `active` or `retired` for the current prompt fingerprint |
| `incident.open`, `incident.update` | `manage_incidents` | opens an incident; marks it contained or closed |
| `grant.add`, `sponsorship.add` | `manage_finance` | adds a grant-pipeline row or a sponsorship row |
| `consumption.set` | `manage_finance` | sets the consumed amount for a month and currency (no form in the UI) |
| `admin.disable` | `manage_admins` | disables another admin and revokes their sessions (no form in the UI) |
| `release.decide` | `approve_release` | records `approved` or `rejected` for one review area with a reviewer name and evidence URL |

## 5. Disclosure control and exports (`src/reporting/reports.ts`)

- **Small cells.** In any breakdown or filtered view a non-zero count below 5 (`K_THRESHOLD`) is
  shown as suppressed, never as a number.
- **Perturbation.** Every other value in a breakdown or filtered view is shifted by a deterministic
  amount between −2 and +2, derived from an HMAC of the cell's identity. The same cell always gets
  the same shift, so repeating a query cannot average it out, and subtracting published parts from a
  published total does not recover a suppressed cell. A shown value is never below 5.
- **Shape limit.** A report combines at most one filter dimension with one breakdown dimension.
- **Exact totals.** Unfiltered top-level totals on the dashboard are exact.
- Counters are events and sessions. The system has no notion of unique people and does not estimate one.

CSV export uses the same report function, so suppression and perturbation are identical to the
screen. Cells starting with `=`, `+`, `-`, `@`, tab or carriage return are prefixed with `'` against
spreadsheet formula injection; the file ends with a comment line stating metric, grouping and the
protection parameters; each export writes a `report.export` audit entry.

## 6. Audit trail (`src/admin/audit.ts`)

Each entry stores actor, role, action, target, a small detail object, a timestamp, the previous
entry's hash and its own SHA-256 over all of these. Detail keys matching
`pass|secret|token|key|transcript|message_body|content|code` are stored as `[redacted]`. The audit
page recomputes the chain and reports the first broken row. Limits: append-only is a convention (no
database trigger or privilege separation enforces it); two entries written at the same moment by
different replicas can read the same previous hash, which the verifier would report as a break; the
chain is not anchored outside the database.

## 7. What admins can never see

Guest conversations, transcripts or audio (not stored anywhere); guest session identifiers or
client addresses (not in the database); saved notes and contact addresses of accounts (encrypted, and no
admin screen or action reads them); recovery codes, passwords and API keys. Finance rows carry no
link to accounts, sessions or usage.

## 8. Kill switches

Nine flags are listed on `/admin/operations` (`new_ai_sessions`, `voice`, `realtime_voice`,
`messaging`, `payments`, `live_payments`, `memory`, `human_handoff`, `outage_mode`). A change needs
re-authentication, is written to `feature_flags`, `config_history` and the audit trail, and reaches
each replica within about 5 seconds. `live_payments`, `realtime_voice` and `human_handoff` are
environment-locked: a stored override has no effect while the environment default is off. `voice`, `messaging` and `payments` are not locked, so turning one on at runtime does
not repeat the start-up check that rejects fake providers in production
([ARCHITECTURE](ARCHITECTURE.md) §7). The help page stays available in every state.

## 9. Release approvals gate

In production `startSession` calls `releaseApproved()` (`src/session/service.ts`): AI sessions open
only when all nine areas of release `pilot-1` are `approved` in `release_approvals`
(`mental_health`, `crisis_prevention`, `social_work`, `security`, `legal`, `privacy`, `operations`,
`funding`, `owner_launch`). The result is cached for 30 seconds per replica and a database error
counts as not approved. A green build never opens the service. The gate records what the owner
enters: the reviewer's name and an evidence link are typed by the owner (the action requires both;
the schema requires a reviewer and a decision time), and reviewers do not sign in themselves.

## 10. Limitations

- Directory review is wired to the Israeli pack only. The verification and expiry dates a reviewer
  enters are stored but not read back: the public pages and this console use the dates in the pack
  file, so entries expire on the pack's date regardless of a newer review.
- `prompt.review` records a status; nothing at runtime refuses an unreviewed prompt.
- Finance: `finance.funding_goals` and `finance.allocations` have no action or form; grants and
  sponsorships can be added but not edited or removed; donations change only through webhooks.
- The console is Hebrew only, and its strings are not in the translation catalogues.
- Verifying the audit chain reads the whole table on every visit to the audit page.
