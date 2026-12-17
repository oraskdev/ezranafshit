# Cost model

Status: engineering documentation of the current build — professional reviews pending

How usage is metered, priced and capped in the code, and how the planning calculator works. No
figure on this page is a vendor price, a measurement or a spending authorisation unless it says so.
Related: [ADMIN](ADMIN.md) · [FUNDING](FUNDING.md) · [ARCHITECTURE](ARCHITECTURE.md) · [API](API.md) ·
[LOAD](LOAD.md) · [VOICE](VOICE.md) · [STATUS](STATUS.md) · [DEPLOYMENT](DEPLOYMENT.md)

## 1. Principles in the code

- **No vendor price in code.** Adapters report usage units; prices are rows in `pricing_versions`,
  entered by an admin with a source URL or loaded from the dated data file `config/pricing-seed.json`.
- **Unpriced usage is counted and flagged, never guessed** (`recordUsage`, `src/reporting/metrics.ts`).
- **Default is zero paid spend.** `MONTHLY_BUDGET_USD` defaults to 0; with a paid provider and no cap,
  no AI session starts.
- **Simulated usage is separate.** Fake providers record quantities with `simulated = true` and cost
  0; they never count toward spend, caps or public figures.
- Nothing in the cost tables carries a session, account or client identifier.

## 2. Metering

`UsageUnit` (`src/providers/types.ts`):

| Unit | Emitted by | Status |
|---|---|---|
| `llm_input_tokens`, `llm_output_tokens` | chat adapters, from the provider's usage report (the Anthropic adapter adds cache-read and cache-creation tokens to input) | emitted |
| `safety_eval_input_tokens`, `safety_eval_output_tokens` | safety evaluator adapters | emitted |
| `stt_audio_seconds`, `stt_input_tokens`, `stt_output_tokens` | transcription adapter, whichever the provider returns | emitted |
| `tts_characters` | speech adapter: length of the synthesised text (the speech endpoint returns no usage) | emitted |
| `realtime_session_minutes`, `retry`, `email_message` | — | defined, not emitted by any code path |

Usage is written to `cost_buckets`: one row per hour, provider, unit and simulated flag, holding
the summed quantity, the estimated cost in micro-USD, the price version used and a status
(`estimate` or `reconciled`). Not metered: provider-side retries as a separate line (the Anthropic
client may retry once; only the final usage is seen), e-mail, and all infrastructure (hosting,
database, cache, monitoring), which is entered by hand as monthly consumption or in the calculator.

## 3. Prices

`pricing_versions`: `provider`, `unit`, `price_micro_usd` per `per_units`, `currency` (USD),
`effective_from`, `effective_to`, `source_url`, `status` (`estimate` | `reconciled`), `created_by`.
The price in force on the day of the usage is applied (lookups cached for 60 seconds). Adding a
version closes the previous open one the day before.

| Source | How | Notes |
|---|---|---|
| Admin console | `price.add` on `/admin/finance` (re-authentication required, audited) | the reviewed path |
| Seed file | `pnpm db:seed` loads `config/pricing-seed.json` for any provider/unit that has no version yet (`created_by = pricing-seed`, status `estimate`) | seven OpenAI units, dated, marked "automated page read; human confirmation pending"; the speech price is a deliberately high derived figure. No entries for Anthropic or xAI. The staging start command runs the seed. |

When a unit has no price on the day: the quantity is stored with cost 0 and no price version, and the
`unpriced_usage` counter is incremented (shown on the dashboard and as "no price" on the finance
page). Usage recorded before a price existed is not re-costed when the price is added later.

## 4. Budget levels and admission (`src/reporting/budget.ts`)

Monthly cap = the `budgets` row for the month and provider `*`, else `MONTHLY_BUDGET_USD`. Spend =
sum of non-simulated `cost_micro_usd` in the month. Reserve = cap × `CONTINUITY_RESERVE_PCT` (default
10 %, maximum 50 %).

| Level | Condition | New text session | New voice session | Ongoing turn | Ongoing turn, effective safety state ≥ 2 |
|---|---|:-:|:-:|:-:|:-:|
| `simulated` | no paid provider configured | allowed | allowed | allowed | allowed |
| `no_budget` | paid provider and cap = 0, or no price version at all | refused | refused | refused | refused |
| `ok` | spend < 50 % | allowed | allowed | allowed | allowed |
| `notice_50` | ≥ 50 % | allowed | allowed | allowed | allowed |
| `economy_75` | ≥ 75 % | allowed, `preferEconomy` | allowed, `preferEconomy` | allowed | allowed |
| `restricted_90` | ≥ 90 % | allowed | refused (`voice_restricted`) | allowed | allowed |
| `exhausted` | ≥ 100 %, or any per-provider cap reached, while spend < cap + reserve | refused | refused | refused (`budget_limited` text) | allowed inside the reserve |
| `reserve_exhausted` | spend ≥ cap + reserve | refused | refused | refused | refused |

- The decision is the pure function `decideAdmission`, unit-tested for every level.
- A message at safety state 3 or 4 is answered with reviewed urgent text before the budget is
  consulted, at every level ([SAFETY](SAFETY.md) §3). The help page never consults the budget.
- **Per-provider caps**: a `budgets` row with a provider name. Reaching one sets the level to
  `exhausted` for everyone, whichever provider a session would use.
- **Unreadable spend**: a new session is refused when a paid model is configured (`admit`). An
  ongoing turn proceeds without a budget check (`conversation/turn-route.ts`).
- The voice preview in Settings is admitted like a new voice session.

Limits of the current implementation:

1. "Has a price list" is one global test (any row in `pricing_versions`). A provider or unit with no
   price of its own is metered at cost 0 and does not move the cap. With the seed file covering only
   OpenAI, selecting Anthropic or xAI needs their prices entered first, or the cap will not bind.
2. Caps are enforced from estimates. Reconciliation records the invoice next to the metered total
   but does not rescale stored costs.
3. Status is cached for 10 seconds per replica, so a cap can be passed by the traffic of that window.

## 5. Alerts

When a cap is set and paid providers are active, crossing 50, 75, 90 and 100 % of the overall cap
inserts one row per threshold per month in `budget_alerts` and writes one structured log line
(`event: budget_alert`). Each threshold fires once; changing the cap clears that month's alerts.
There is no e-mail or pager integration: alerting depends on a log-based alert at the host. Per-provider
caps do not have their own alerts.

## 6. Invoice reconciliation

`reconcile.add` (permission `manage_finance`): enter provider, month and invoice total. The action
stores the invoice next to the metered total for that provider and month in
`invoice_reconciliations` and marks that month's cost rows `reconciled`. It links nothing to
sessions or accounts. The difference between invoiced and metered is shown, not corrected.

## 7. Measured unit costs and funded minutes

`spendReport` derives cost per minute and cost per session from metered spend divided by measured
listening minutes and ended sessions, and returns `null` when either side is missing. Funded minutes
(`fundedMinutes`) are computed only from a measured cost per minute and funds held in USD; other
currencies are not converted, and without a measured cost the answer is "unavailable". Month-end
forecast is a linear projection of the month's spend so far.

## 8. Planning calculator (`src/payments/calculator.ts`)

Formula: minutes = calls per day × average minutes × days; AI cost = minutes × cost per minute (low
and high); total = AI cost + fixed monthly lines + variable monthly lines, scaled by days / 30. Every
number is an editable input on `/admin/finance`.

**The defaults are the brief's illustrative planning assumptions**: 15 minutes per call, 30 days,
USD 0.02–0.08 per minute of AI. They are not vendor prices and not measurements. The first voice
benchmark with live providers is reported in [VOICE](VOICE.md); it does not replace these
placeholders until cost per minute is measured from real usage.

| Calls per day | Minutes per month | AI cost at USD 0.02 / min | AI cost at USD 0.08 / min |
|---:|---:|---:|---:|
| 100 | 45,000 | 900 | 3,600 |
| 500 | 225,000 | 4,500 | 18,000 |
| 1,000 | 450,000 | 9,000 | 36,000 |
| 5,000 | 2,250,000 | 45,000 | 180,000 |
| 10,000 | 4,500,000 | 90,000 | 360,000 |
| 100,000 | 45,000,000 | 900,000 | 3,600,000 |

Under these assumptions a call costs USD 0.30–1.20 in AI usage. The rows are arithmetic on
assumptions; none of these volumes has been served or load-tested as real usage ([LOAD](LOAD.md)).

Separate editable lines, all defaulting to 0 so that nothing is implied:

| Fixed monthly | Variable monthly |
|---|---|
| hosting, database, cache, monitoring | staffing, moderation, legal, clinical, insurance, support |

**Initial testing envelope.** The brief mentions USD 155–530 per month across hosting, database,
cache, monitoring and AI for initial limited testing. That is a planning example and **not an
authorisation to spend**. It is not stored in the code: the calculator's fixed lines start at 0, the
budget cap starts at 0, and the staging blueprint uses free plans. Spending anything requires the
owner to set a cap (`budget.set`) and, for production, the `funding` release approval.

## 9. Actual spend so far

The code cannot state past spend on its own; the dashboard shows what was metered in the connected
database. Live provider calls made during the build were limited to small contract checks of the
adapters and one short voice benchmark (`reports/voice-bench-live.json`, 12 samples). Their amounts
are recorded in [STATUS](STATUS.md), not on this page. No production traffic has been served.
