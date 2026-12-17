# Country expansion

Status: engineering draft — Israel is a review candidate, not approved; every other country is a placeholder with no resources, no legal assessment and no partners.

Related: [LEGAL_REVIEW.md](LEGAL_REVIEW.md) · [DATA_FLOWS.md](DATA_FLOWS.md) · [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md) §7 · [DECISIONS.md](DECISIONS.md) D12, D13 · evidence: [il-resources-research.json](evidence/il-resources-research.json)

## 1. How country packs work

A country is a typed, versioned object (`CountryPack` in `src/countries/types.ts`) registered in `COUNTRY_PACKS` (`src/countries/index.ts`). Israel lives in `src/countries/packs/il.ts`; the other seven are created by the `planned(...)` helper with an empty resource list.

| Field | Meaning |
|---|---|
| `code`, `version` | ISO country code; pack version recorded in `country_policies.pack_version` |
| `status` | `planned`, `review_candidate`, `approved` or `suspended` (typed default; the database can overlay it) |
| `name` | Country name in he, en, ar, ru |
| `defaultLocale`, `supportedLocales` | Language suggestions for the country; they do not restrict what a person may choose |
| `currency`, `timezone` | Display and donation defaults; one timezone per pack |
| `minAge` | Minimum age for AI conversations (18 everywhere today) |
| `dataResidency` | Free-text statement of where stored account data should live |
| `legalStatus` | Free-text statement of the legal review position |
| `culturalGuidance` | Notes for prompt and copy authors |
| `consent` | Versions of the AI disclosure, memory consent and contacts consent texts that apply |
| `localPartners` | Name, agreement state (`none`, `in_discussion`, `signed`) and evidence link |
| `approval` | Who approved the country, when, and the evidence link |
| `resources` | `ResourceEntry[]`: the emergency and support directory |

Each `ResourceEntry` carries: id, version, country, region, category (`ambulance`, `police`, `fire`, `emotional_support`, `trauma`, `welfare`, `domestic_violence`, `sexual_assault`, `elderly`, `soldiers_veterans`, `children_youth`), `urgent`, `minorAppropriate`, service name and description per language, phone exactly as dialled, other channels, languages served, hours as stated by the source, `sourceUrl`, `verifiedOn`, `expiresOn`, `reviewer`, `status` (`draft`, `pending_review`, `approved`, `withdrawn`) and an optional note.

The typed pack is the source of truth, so the help page renders without the database. Review decisions (resource status and reviewer, country status) are stored in `resource_entries` and `country_policies` and overlaid at read time (`src/resources/overlay.ts`). If the database is unreachable the overlay is empty and the typed values apply.

## 2. Country and language are independent

- A session start carries `country` and `locale` as separate fields (`startSchema` in `src/session/service.ts`). Usage counters keep them as separate dimensions.
- Country comes only from the person's choice (selector on the help page, the conversation gate and Settings; cookie `hfy_country`). There is no geolocation and no IP lookup. Hebrew does not imply Israel; Arabic or Russian does not imply anywhere.
- The selector pre-selects Israel because the pilot is Israel-only (D13), and offers "another country" (`ZZ`), which shows general guidance and does not start an AI session.
- A traveller who picks a country sees that country's directory in whichever interface language they use. Entries whose service name has no translation in the chosen language fall back to English.
- Interface languages today: he, ar, ru, en (`LOCALES` in `src/i18n/index.ts`). The planned packs name fr, de and es as default locales, but no catalogs exist for them and the session API does not accept them yet.

## 3. Activation gate

`countryActivation(code, overlay, today, appEnv)` decides whether an AI session may start. It fails closed.

| Condition | Result |
|---|---|
| Unknown country code | `unknown_country` |
| Status `planned` or `suspended` | `country_planned` / `country_suspended` |
| Production and status is not `approved` | `country_not_approved` |
| No displayable, non-expired entry in each of `ambulance`, `police` and `emotional_support` | `verified_resources_missing_or_stale` |
| Otherwise | Active |

"Displayable" means `approved` in production; outside production `pending_review` is also shown so reviewers can exercise the flow (`displayableStatuses`). An entry past `expiresOn` is never displayable, so an expired directory switches the country off by itself. A refused start returns `country_unavailable` and increments the `country_denied` counter. The help page is never gated.

## 4. What must exist before each status change

Status is changed with the admin action `country.set` (permission `approve_country`, held by the `owner` role; requires fresh password + TOTP; audited). The code enforces only part of the list below; the rest is process and must be evidenced in the review file linked as `evidenceUrl`.

| Requirement | planned → review_candidate | review_candidate → approved | Enforced by code? |
|---|---|---|---|
| Typed pack with all fields filled, no "Not assessed" text | Required | Required | No |
| Emergency and support entries taken from authoritative local sources (the service's own site or a government source), each with `sourceUrl`, `verifiedOn`, `expiresOn` | At least ambulance, police and one human emotional-support service | Full category coverage agreed with the clinical reviewer | Partly: pack must have at least one resource; the gate needs the three categories |
| Human approval of each entry by a named reviewer | Not yet | Required (`resource.review`; an approved row must have verification date, expiry and reviewer) | Yes, by database constraint and the production display rule |
| Evidence file for the directory, like the Israeli one | Required | Required | No |
| Legal status assessed by local counsel (privacy, professional practice, liability, medical-device and consumer rules, reporting duties) | Counsel engaged, questions listed | Written advice on file | No |
| Data residency decision and cross-border transfer basis | Proposed | Decided and implemented | No |
| Minimum age and age-gate wording | Proposed | Confirmed by counsel | No |
| Consent and disclosure texts in the country's languages, versioned | Drafted | Reviewed by counsel and a native speaker | No |
| Reviewed safety responses and lexicon coverage for the languages offered | Drafted | Clinically reviewed; scenario suite extended and passing | No |
| Local partners | Listed with honest agreement state | Any partnership claimed is signed, with evidence | No |
| Approval evidence | — | `evidenceUrl` mandatory; `approved_by` and `approved_at` recorded | Yes |
| Release approvals for the launch | — | Recorded in `/admin/release` | Recorded, not enforced |

Suspension (`approved` → `suspended`) is immediate and needs no evidence. Use it when a directory or legal problem is found.

Current tooling limits to resolve before a second country: the `resource.review` action and the `/admin/safety` screen look up entries in the Israeli pack only; the reviewed safety responses exist in he, en, ar and ru only; the model-output phone allow-list is built from the typed pack without the review overlay.

## 5. Israel today

| Item | State |
|---|---|
| Pack status | `review_candidate` |
| Directory | Entries in `src/countries/packs/il.ts`, all `pending_review`, verified by an automated source check on the date in the file and expiring three months later. Not human-approved |
| Evidence | [il-resources-research.json](evidence/il-resources-research.json), including weak-source notes that a human reviewer must resolve |
| Legal status | Pending counsel ([LEGAL_REVIEW.md](LEGAL_REVIEW.md)) |
| Data residency | Undecided (EU or Israel) |
| Partners | None |
| Production | Would refuse AI sessions for Israel until the country is approved and the three core entries are approved and fresh |

## 6. Plan for later countries

No phone number, service name, hour, law or partner is listed here on purpose: each must be verified from authoritative local sources at the time of review, by a person, with evidence. Order and timing are not decided.

| Country | Pack defaults today | Open questions before `review_candidate` |
|---|---|---|
| USA | en (also es), USD, one Eastern timezone | Several timezones and state-level differences in services and law: is one pack enough, or are regions needed (`region` exists on entries, there is no region selector)? Which national and state resources, verified how? Health-privacy, consumer-protection and state AI or mental-health chatbot rules — counsel to identify. Minimum age and parental-consent rules. Spanish catalog and reviewed safety texts |
| UK | en, GBP | Which nations' services differ? Data-protection regime and transfer basis; online-safety and medical-device regulators' positions; charity fundraising rules |
| France | fr, EUR | French catalog, safety lexicon and reviewed responses do not exist. EU data-protection and AI rules; hosting of health-related data; consumer-language requirements |
| Germany | de, EUR | German catalog, lexicon and responses do not exist. EU rules as above; national rules on health and tele-services; data residency expectations |
| Spain | es, EUR | Spanish catalog, lexicon and responses do not exist. Regional services and co-official languages; EU rules as above |
| Canada | en (also fr), CAD, one Eastern timezone | Federal and provincial privacy laws; French-language obligations; provincial services and timezones; minimum age by province |
| Australia | en, AUD, one Eastern timezone | State and territory services and timezones; privacy and online-safety regulators; therapeutic-goods classification |

Questions common to every country:

1. Who is the local legal entity or partner, and who carries liability and insurance?
2. Which regulator, if any, treats an AI listening service as a health, medical-device or regulated online service?
3. Where must stored data live, and on what basis may conversation content be sent to the AI providers?
4. Who are the local clinical and crisis-prevention reviewers, and who re-verifies the directory before each expiry?
5. What is the minimum age, and what must happen when a minor discloses their age?
6. Which human services agree to be listed, and is any agreement needed to list them?
7. Which currencies and donation rules apply, and may donations be accepted at all?
8. Has the scenario suite been extended with native-language cases, including slang and code-switching, and reviewed by native speakers?

## 7. Translation review status

| Locale | Interface catalog (`LOCALE_META.review`) | Reviewed safety responses (`REVIEW_STATUS`) | Long-form pages | Articles |
|---|---|---|---|---|
| he | `source` | `draft_pending_clinical_review` | Draft, pending legal review | Hebrew drafts under `content/articles/he`; review state per slug and locale in `article_reviews` |
| en | `author_reviewed` | `draft_pending_clinical_review` | Draft, pending legal review | None yet |
| ar | `machine_draft_pending_human_review` | `machine_draft_pending_native_and_clinical_review` | Falls back to English | None yet |
| ru | `machine_draft_pending_human_review` | `machine_draft_pending_native_and_clinical_review` | Falls back to English | None yet |

Process for moving a locale forward:

1. Run `missingKeys(locale)` (`src/i18n/index.ts`); missing keys fall back to English, then Hebrew. Fill them.
2. A native speaker with no part in the drafting reviews the whole catalog in context (running app, both directions, mobile), with attention to gendered forms, register and anything that could read as clinical advice.
3. A native-speaking clinician or crisis-line professional reviews the safety responses, the disclosure and the consent texts separately. These are never accepted on a general translator's review alone.
4. Extend the deterministic lexicon and the scenario suite for the language; all scenarios must pass without weakening any.
5. Record reviewer name, role, date and evidence link; only then change the status string in code. Statuses are metadata today: nothing in the code blocks a machine-draft locale from being selected, so offering ar or ru to the public before review is a release decision, not something the software prevents.
6. Articles follow their own workflow per slug and locale (`article_reviews`: draft → in review → approved → published → withdrawn), and only published articles are indexable.
