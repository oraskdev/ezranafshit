# Production readiness

Status: **not ready for public release.** Technical readiness and professional approval are tracked separately. A green build cannot authorise release; the software itself keeps AI sessions closed in production until the items marked "enforced" are recorded in the console.

Legend: ✅ done and verified by an automated check · 🟡 built, awaiting an external party · ⛔ not done.

## A. Engineering (verified by `pnpm check`)

| Item | State | Evidence |
|---|---|---|
| Clean bootstrap, one verification command, CI job | ✅ | `scripts/bootstrap.ts`, `scripts/check.ts`, `.github/workflows/ci.yml`, `reports/check-latest.json` |
| Guest text and voice conversation, switch between them, nothing recoverable after end | ✅ | `tests/e2e/guest.spec.ts`, `tests/integration/world.test.ts` |
| Help without AI, JavaScript, cookies or network | ✅ | `tests/e2e/public.spec.ts` |
| Safety routing states 0–4, reviewed responses, output screening | ✅ (deterministic) | `tests/scenarios/`, `tests/unit/content.test.ts` |
| Fail-closed configuration, countries, stale resources | ✅ | `tests/unit/core.test.ts`, `tests/unit/content.test.ts` |
| Optional account, encrypted memory, contacts with preview and single delivery | ✅ | `tests/scenarios/flows.ts`, `tests/integration/reports-migrations.test.ts` |
| Admin roles, MFA, re-authentication, audit chain | ✅ | `tests/integration/payments-admin.test.ts`, `tests/e2e/admin.spec.ts` |
| Dashboard totals, sorting, disclosure control, safe CSV | ✅ | `tests/integration/reports-migrations.test.ts`, `tests/e2e/admin.spec.ts` |
| Sandbox donations: signed, idempotent, order-independent | ✅ | `tests/integration/payments-admin.test.ts` |
| Migrations with rollback on real PostgreSQL | ✅ | `tests/integration/reports-migrations.test.ts` |
| Accessibility: automated WCAG 2.2 A/AA scan, reflow, keyboard, RTL/LTR | ✅ automated only | `tests/e2e/public.spec.ts` |
| Private staging with access gate | ✅ | [DEPLOYMENT](DEPLOYMENT.md), `scripts/smoke.ts` |

## B. Known engineering gaps (owner should know before any pilot)

| Gap | Impact | Tracked in |
|---|---|---|
| Voice latency: 2.6 s (desktop) and 3.2 s (phones) to first audio on the default path, target 1.2 s | the default call feels slow; the live call mode is faster but has the safety limit in the next row | [VOICE](VOICE.md), task VOICE-4 |
| **Live call mode lets the model be heard as it speaks.** Replies are gated on the caller's transcript and the model's speech is screened and cut off, but a sentence cannot be held back before it is heard | must be accepted explicitly by the mental-health and crisis reviewers before public use; refused in production by the code | [VOICE](VOICE.md), [DECISIONS](DECISIONS.md) D35, task VOICE-2 |
| Live call mode was never placed as a real call from the build machine; usage is metered from client reports | first real calls are the owner's; the provider invoice is the authority on cost | [VOICE](VOICE.md) |
| The admin second factor is switched off on staging and the owner password was sent through chat | change the password and switch the second factor on before any real use; production refuses to start without it | [DECISIONS](DECISIONS.md) D30 |
| 88 article pages are AI-assisted drafts; Arabic and Russian are machine translations | none may be published without a professional and a native-speaker read | task SEO-1 |
| The site is not public: gated and `noindex` | no search or assistant visibility until the owner decides to publish and a production environment exists | task SEO-2 |
| Load tested to 1,000 virtual users on one local process only | no production capacity claim is possible | [LOAD](LOAD.md) |
| No tests on physical phones, real screen readers or iOS Safari | emulation only | [TESTS](TESTS.md) |
| Trusted contacts are e-mail only; messaging is switched off | no SMS/WhatsApp | [DECISIONS](DECISIONS.md) D9 |
| Stripe adapter never exercised against Stripe | sandbox only | [FUNDING](FUNDING.md) |
| Rotating `SESSION_SECRET` orphans accounts and contacts hashes | plan rotation carefully | [INCIDENT_RESPONSE](INCIDENT_RESPONSE.md) |
| No deletion log for replaying deletions after a backup restore | restore procedure is manual | [RETENTION](RETENTION.md) |
| Staging database is a free plan: expires 30 days after creation, no backups | staging data is disposable | [DEPLOYMENT](DEPLOYMENT.md) |

## C. Professional and legal approvals (enforced in production by `releaseApproved()`)

Each needs a named reviewer and an evidence link recorded in `/admin/release`. All are **pending**. The console records who approved what; it cannot verify a reviewer's identity or credentials, so the evidence link must point to a signed document.

| Area | State | What the reviewer assesses |
|---|---|---|
| Mental health | 🟡 pending | prompts, reviewed responses, tone, boundaries ([SAFETY](SAFETY.md)) |
| Crisis prevention | 🟡 pending | state table, lexicon, missed-urgent and over-escalation cases, help panel |
| Social work | 🟡 pending | abuse, domestic violence, minors transition, resource choices |
| Security | 🟡 pending | independent review / penetration test ([SECURITY](SECURITY.md)) |
| Law | 🟡 pending | [LEGAL_REVIEW](LEGAL_REVIEW.md): privacy law and Amendment 13, liability, minors, medical-device question, the service name |
| Privacy and providers | 🟡 pending | provider contracts: retention, training controls, zero-retention eligibility, regions ([DATA_FLOWS](DATA_FLOWS.md)) |
| Operations | 🟡 pending | who is on call, incident ownership, runbooks rehearsed |
| Funding | 🟡 pending | an approved, funded budget ([COST_MODEL](COST_MODEL.md)) |
| Owner launch authorisation | 🟡 pending | explicit decision by the owner |

## D. Other release gates

| Gate | State |
|---|---|
| Israel country pack approved with evidence | 🟡 review candidate; enforced by `countryActivation()` |
| Every help-directory entry approved by a human reviewer, unexpired | 🟡 15 entries pending review; three emergency numbers need re-checking on the agencies' own sites |
| Hebrew fluency review by native speakers; Arabic and Russian review | 🟡 Arabic/Russian are machine drafts, hidden in production |
| Live model evaluation read by qualified reviewers | ⛔ not run at scale (`pnpm eval:live`) |
| Articles reviewed and published | 🟡 10 Hebrew drafts, none approved |
| Production infrastructure (separate secrets, backups, Redis without persistence) | ⛔ not created |
| Accessibility statement with a named coordinator and manual testing | ⛔ |
| Keys that were shared in chat rotated | ⛔ owner action |

No clinical, legal, security or regulatory approval is claimed anywhere in this repository.
