# Israeli legal review packet

Status: engineering draft for counsel — contains no legal conclusions and has not been reviewed by a lawyer, a clinician or a security professional.

Purpose: give Israeli counsel the system facts needed to assess applicability of each area below. Every item is a question. Statute names are given for orientation; section and regulation numbers marked TO VERIFY must be confirmed by counsel. Facts are taken from the code as of 2026-12-17; see [DATA_FLOWS.md](DATA_FLOWS.md), [RETENTION.md](RETENTION.md), [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md), [FUNDING.md](FUNDING.md) and [DECISIONS.md](DECISIONS.md).

## 0. Facts counsel should have first

| Topic | Fact |
|---|---|
| Service | Free AI listening conversation by text or voice, brand "עזרה נפשית / Ezra Nafshit", domain `ezranafshit.com`. Presented as not therapy, not a medical service, not an emergency or monitored service; no human reads or joins conversations |
| Operator | Legal entity not yet named in the repository: [LEGAL ENTITY — TO PROVIDE] |
| Pilot scope | Adults (18+) in Israel by self-declaration; the help page with human services is open to everyone |
| Status | Private testing. The admin console shows public release as blocked until nine approval areas are recorded (`release_approvals`). That table is a record, not a technical lock; the technical locks are environment validation (`src/config/env.ts`) and the country approval gate ([COUNTRY_EXPANSION.md](COUNTRY_EXPANSION.md)) |
| Guest data | Conversation text and audio are not stored by the application. Text and audio are sent to external AI providers for processing |
| Optional account | Created only by explicit action; identified by a generated recovery code; no name, e-mail or phone |
| Stored about account holders | Locale, country, consents, facts they chose to save (encrypted), trusted-contact labels and e-mail addresses (encrypted), message metadata without body |
| Third parties in the code | AI: OpenAI, Anthropic, xAI adapters (which one is used is configuration). E-mail: Resend. Payments: Stripe (hosted checkout). Hosting: Render per D1. Contracts, regions and retention terms: TO VERIFY |
| Hebrew brand name | "עזרה נפשית" is close in wording to the name of an existing Israeli emotional first-aid organisation that appears in the help directory. Question for counsel under trademark, passing-off and consumer-deception rules: is the name usable, and with what disclaimers? |

## 1. Privacy Protection Law, 5741-1981, including Amendment 13

| # | Question for counsel | Relevant system facts |
|---|---|---|
| 1.1 | Is the operator a "controller of a database" for (a) account data, (b) admin user data, (c) aggregate usage data, (d) the finance ledger? Do the volatile session entries count as a database? | Tables listed in [DATA_FLOWS.md](DATA_FLOWS.md) §2 rows 12–19 |
| 1.2 | Is conversation content "personal information" held by the operator when it is processed in memory, sent to a processor and never stored? Does the transient safety state (0–4, category, "minor disclosed") in the session store count? | Sealed-context design (D3); session entry fields in `src/session/store.ts` |
| 1.3 | Are pseudonymous account records (random id + recovery-code hash) personal information when combined with saved facts the person wrote about themselves? | `accounts`, `memories` |
| 1.4 | Which Amendment 13 duties apply at pilot scale and at larger scale: appointment of a privacy protection officer, documentation, notification to the Privacy Protection Authority, administrative-fine exposure? | Processing concerns emotional and mental state; scale is unknown and budget-capped |
| 1.5 | Are the AI, e-mail, payment and hosting vendors "holders"/processors, and what must the written agreements contain (purpose limitation, security, deletion, audit, sub-processors)? | No vendor agreement is in the repository |
| 1.6 | Does any Authority guidance on AI systems, chatbots or automated processing apply? | TO VERIFY current guidance |

## 2. Collection notices and consent

| # | Question | Facts |
|---|---|---|
| 2.1 | Does the pre-conversation disclosure plus the privacy page satisfy the notice duty when information is requested from a person (section 11, as amended — TO VERIFY required elements: purpose, recipients, whether supplying it is mandatory, controller identity and contact, access and correction rights)? | Draft texts: `src/content/pages.ts` (privacy, about), disclosure strings in `src/i18n/catalogs/he.ts`. The privacy page carries a "draft awaiting legal review" notice and does not yet name the controller or the provider |
| 2.2 | Is a self-declared tick box sufficient consent for processing by foreign AI providers? Must consent be separate for voice? | Session start requires `adultConfirmed` and `disclosureAccepted`; disclosure version is recorded in the session, not per person |
| 2.3 | Are the separately revocable consents adequate, and is the stored evidence sufficient? | `consents` rows (kind, version, granted/revoked time) for `memory`, `contacts`, `location_share`; `consent_versions` holds a version and a hash. The seed currently hashes a placeholder string, not the displayed consent text |
| 2.4 | Are Arabic and Russian notices required for the pilot population, and may machine-drafted translations be shown? | `ar` and `ru` catalogs are machine drafts pending native review; long-form pages fall back to English |

## 3. Especially sensitive information

| # | Question | Facts |
|---|---|---|
| 3.1 | Does the service process "information of special sensitivity" (health, mental state, sexual life, criminal past and similar) given that people may say anything? Does it matter that the operator does not store it? | Free-text and voice input; saved memory facts are user-selected free text up to 300 characters |
| 3.2 | Are the aggregate safety counters sensitive information? | `usage_buckets` metrics `safety_state_1…4`, `minor_transition` per hour, country, language, channel; in breakdowns and filtered reports small cells are suppressed and other values slightly perturbed |
| 3.3 | Does saving a fact to memory require a heightened form of consent? | Explicit action, `memory` consent, view/edit/delete/export |

## 4. Database registration, notification and data-security obligations

| # | Question | Facts |
|---|---|---|
| 4.1 | After Amendment 13, is registration or notification to the Authority required for any of the databases, now or above a size threshold? | See 1.1 |
| 4.2 | Which security level under the Privacy Protection (Data Security) Regulations, 5777-2017 applies, and which documents are then mandatory (database definition document, security procedure, risk survey, penetration tests, access logs, periodic audits)? | Controls built: TLS, AES-256-GCM field encryption with key ids, hashed credentials, admin TOTP and re-authentication, role checks, hash-chained audit trail, rate limits, CSP. Not yet done: independent security review, penetration test, restore exercise |
| 4.3 | What are the breach-notification duties (to the Authority, to data subjects) and timelines for a "severe security incident"? | Runbook: [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md) §4. There is no contact channel to account holders |
| 4.4 | Is the absence of a deletion log, and therefore the possibility that a restore revives deleted data, acceptable with the documented procedure? | [RETENTION.md](RETENTION.md) §7 |
| 4.5 | How long may or must audit, admin and finance records be kept? | [RETENTION.md](RETENTION.md) §3: several tables have no end date |

## 5. Cross-border transfers

| # | Question | Facts |
|---|---|---|
| 5.1 | Do the Privacy Protection (Transfer of Data to Databases Abroad) Regulations, 5761-2001 permit sending conversation text and voice to the AI providers, and on which ground (consent, contractual undertakings, destination country)? | Providers are foreign companies; processing region TO VERIFY per contract |
| 5.2 | Where should account data be hosted (Israel, EU, elsewhere), and what follows from each choice? | Country pack note: "Account data region to be decided with counsel (EU or IL)" |
| 5.3 | Same questions for e-mail (recipient address, message body), payments and backups | [DATA_FLOWS.md](DATA_FLOWS.md) rows 22–25 |

## 6. Minors

| # | Question | Facts |
|---|---|---|
| 6.1 | Is 18+ self-declaration without date of birth an adequate gate for this kind of service? | No birth date collected |
| 6.2 | When a person states they are under 18, the system stops open-ended generation and shows a reviewed transition text with age-appropriate services, while urgent help stays available. Is that response legally adequate? What may or must be done with the knowledge? | Rule in `src/conversation/engine.ts` step 5; resources flagged `minorAppropriate`; only an aggregate counter is kept |
| 6.3 | What consent and safeguarding regime would a future minors service need? | Deferred; not built |

## 7. Reporting duties and emergency disclosures

| # | Question | Facts |
|---|---|---|
| 7.1 | Does the mandatory duty to report offences against minors and helpless persons (Penal Law, commonly cited as section 368D — TO VERIFY) attach to the operator of an automated service whose staff never see the content? | No human access to conversations; nothing stored; the system cannot identify or locate a user |
| 7.2 | Does the duty to assist a person in danger (the "Do not stand on your neighbour's blood" law, 5758-1998 — TO VERIFY applicability) reach an operator in this position? | The system shows urgent local numbers at safety states 3–4 and never dispatches, calls or notifies anyone |
| 7.3 | Is there any duty to warn third parties when harm to others is expressed? | Reviewed responses for `harm_to_others`; no outreach capability |
| 7.4 | If police or a court request data about a user, what exists to disclose and what process applies? | For guests: nothing content-bearing; hosting request logs may hold IP addresses (TO VERIFY). For accounts: rows in [DATA_FLOWS.md](DATA_FLOWS.md) rows 14–16 |
| 7.5 | Would a future human-handoff feature change answers 7.1–7.3? | Interface exists, permanently disabled (`human_handoff` flag locked off) |

## 8. Professional liability, practice rules and insurance

| # | Question | Facts |
|---|---|---|
| 8.1 | Could the service be regarded as practising psychology, psychotherapy, social work or medicine without a licence (Psychologists Law, Social Workers Law, Physicians Ordinance — TO VERIFY which apply)? Which wording must be avoided? | Output screening blocks model sentences that claim to be human or a professional, call the conversation therapy, diagnose, give medication instructions, claim to have called help, discourage professional help or over-promise confidentiality (`src/safety/output.ts`). Screening is pattern-based and can miss cases |
| 8.2 | What is the operator's exposure if the AI misses a risk statement or responds harmfully, and how should terms of use, disclaimers and limitation of liability be drafted for a free service? | Deterministic lexicon + optional model evaluator; failures fall back to reviewed text; no terms-of-use document exists yet |
| 8.3 | Must crisis responses and the safety design be approved by licensed professionals before pilot, and who qualifies? | Reviewed responses are marked `draft_pending_clinical_review` (Hebrew, English) and machine drafts (Arabic, Russian) |
| 8.4 | Which insurance is needed before pilot and before public launch (professional liability, cyber, directors and officers, general liability)? Will insurers cover an AI listening service? | None in place — TO VERIFY with a broker |
| 8.5 | Volunteer or staff reviewers: employment, confidentiality and liability terms? | Admin roles exist; no HR documents |

## 9. Possible medical-device classification

| # | Question | Facts |
|---|---|---|
| 9.1 | Could the software be "medical equipment" under the Medical Equipment Law, 5772-2012 or Ministry of Health medical-device rules (TO VERIFY), given its intended purpose and claims? | Intended purpose as stated in product copy: listening and general conversation. No diagnosis, treatment, monitoring or clinical claims; diagnosis and medication advice are blocked in output |
| 9.2 | Which statements in marketing, grant applications or sponsor material could change that classification? | Templates in [templates/](templates/) carry explicit limitations |
| 9.3 | Does risk detection that routes to emergency numbers count as a clinical function? | Safety states 0–4 are routing states, described in [MASTER_BUILD.md](MASTER_BUILD.md) §06 as requiring professional validation |

## 10. Consumer and accessibility law

| # | Question | Facts |
|---|---|---|
| 10.1 | Does the Consumer Protection Law, 5741-1981 apply to a free service, in particular rules on misleading representations? | "Free", "at any hour" and budget limits are all stated; the About page says availability is not unlimited |
| 10.2 | Do the Equal Rights for Persons with Disabilities (Service Accessibility Adjustments) Regulations, 5773-2013 and Israeli Standard 5568 apply to this operator, and from when? (internet-service provision commonly cited as regulation 35 — TO VERIFY) | Built towards WCAG 2.2 AA with automated checks; no manual assistive-technology testing yet |
| 10.3 | Is the accessibility statement sufficient, and who is the accessibility coordinator? | `src/content/pages.ts` accessibility page says contact details and the coordinator's name will be published before public opening |

## 11. Donations and tax receipts

| # | Question | Facts |
|---|---|---|
| 11.1 | Which legal form should receive donations (registered amuta, public-benefit company, fiscal sponsor), and what registrations and proper-management approvals are needed before any live charge? | No entity recorded; live payments are locked off by environment flag |
| 11.2 | What is required to issue receipts and to qualify under section 46 of the Income Tax Ordinance? Until then, is the current wording sufficient? | Donate page: "At this stage we do not issue tax receipts and make no promise of tax deductibility" |
| 11.3 | Online and recurring donations: cancellation rights, refund rules, disclosures, foreign-currency donations, donations from abroad? | One-time and monthly; ILS, USD, EUR; refunds and cancellations handled by webhook |
| 11.4 | Sponsorship: tax treatment, sponsor credit wording, and limits so that a sponsor receives no user data and no advertising in conversations? | [FUNDING.md](FUNDING.md) §6 |
| 11.5 | Is a public transparency page with pledged, received and consumed totals subject to any reporting rule? | `/transparency` |

## 12. E-mail and anti-spam for trusted-contact messages

| # | Question | Facts |
|---|---|---|
| 12.1 | Is the verification e-mail to a prospective contact, sent at a user's request to a third party who has not opted in, permitted under the Communications (Telecommunications and Broadcasting) Law, 5742-1982, section 30A (TO VERIFY)? Is it an "advertisement"? | One message per enrolment; text explains who asked and that ignoring it stops everything; no marketing content; the link confirms the contact's own agreement |
| 12.2 | Are personal messages written and confirmed by the user, sent through the operator's domain, the operator's messages or the user's? What sender identification is needed? | Fixed footer states the message was written and approved by the sender and that the service is not an emergency service |
| 12.3 | The contact's e-mail address is personal information of a non-user. What notice and rights does the contact have? | Stored encrypted; a pending contact is deleted after 7 days; a revoked contact's address is overwritten, a keyed hash remains until the account is deleted |
| 12.4 | Sharing a location link by e-mail at the user's explicit request: any additional duty? | Coordinates are not stored; sent once; link points to a third-party map site |
| 12.5 | Could fundraising e-mail ever be sent? | No mailing list exists; no donor e-mail is collected by the application |

## 13. Sign-off table

All rows are pending. Decisions are recorded by the owner in `/admin/release` (`release_approvals`), which requires a reviewer name and an evidence link; the system cannot approve itself.

| Area | Reviewer name | Licence / role | Date | Decision | Evidence link |
|---|---|---|---|---|---|
| Mental health | — | — | — | Pending | — |
| Crisis prevention | — | — | — | Pending | — |
| Social work | — | — | — | Pending | — |
| Security | — | — | — | Pending | — |
| Law | — | — | — | Pending | — |

The console also tracks privacy and vendors, operations, funding and owner launch authorisation as separate areas.

## 14. Technical readiness is not professional approval

- **Technical readiness** means the software builds, its automated checks pass, and the behaviours described in the documentation are implemented. Engineering can state this, and only this.
- **Professional approval** means a named, qualified person outside the engineering work has reviewed the relevant material and recorded a decision with evidence. No such approval exists today for any area.
- Nothing in this repository is a legal opinion, a clinical validation, a security certification or a regulatory clearance. A passing build does not authorise a pilot or a public launch.
