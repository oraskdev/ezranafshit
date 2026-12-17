# Funding model

Status: engineering draft — sandbox only; no legal, tax or accounting review; no live payment has been made and no funder has been approached.

Related: [DATA_FLOWS.md](DATA_FLOWS.md) · [RETENTION.md](RETENTION.md) · [LEGAL_REVIEW.md](LEGAL_REVIEW.md) §11 · [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md) §6 · templates: [grant summary](templates/GRANT_SUMMARY.md), [sponsorship proposal](templates/SPONSORSHIP_PROPOSAL.md), [impact report](templates/IMPACT_REPORT.md)

## 1. What exists

| Capability | Implementation | State |
|---|---|---|
| One-time and monthly donations | `POST /api/donate/checkout` → `PaymentProvider.createCheckout` → provider-hosted page | Sandbox works end to end; live path is locked off |
| Signed, idempotent webhooks | `POST /api/payments/webhook` → `verifyWebhook` → `applyEvent` | Built |
| Sandbox provider | `SandboxProvider` in `src/payments/index.ts`; its "hosted" page is `/donate/sandbox/<ref>` and takes no card fields at all | Built |
| Live provider adapter | `StripeProvider` (hosted Checkout, `payment` or `subscription` mode) | Written, never run against a live account |
| Sponsored minutes | `finance.sponsorships`, admin action `sponsorship.add` | Recording only |
| Grants pipeline | `finance.grants`, admin action `grant.add`; stages prospect → drafting → submitted → awarded / declined → reporting → closed | Recording only |
| Funding goals, allocations | Tables `finance.funding_goals`, `finance.allocations` | Schema only; no admin action or screen writes them yet |
| Consumption ledger | `finance.consumption`, admin action `consumption.set` (per month and currency) | Manual entry by the finance role |
| Funding summary | `fundingSummary(currency, includeSandbox)` | Built |
| Funded minutes | `fundedMinutes(availableUsdMicro, measuredCostPerMinuteMicroUsd)` | Function built; not yet fed with a real available amount (see §8) |
| Public aggregates | `/transparency` | Built |
| Cost planning | `src/payments/calculator.ts` (`calculate`, `ILLUSTRATIVE_DEFAULTS`, `SCENARIO_CALLS_PER_DAY`) | Built; every number is an input |

Limits accepted by the checkout endpoint: currencies `ILS`, `USD`, `EUR` (`SUPPORTED_CURRENCIES`); amount between `MIN_AMOUNT_MINOR` (500) and `MAX_AMOUNT_MINOR` (5,000,000) minor units; rate limit 10 requests per 10 minutes per client.

## 2. Donation flow

1. The donor chooses one-time or monthly, an amount and a currency on `/donate`. The browser generates an idempotency key.
2. `POST /api/donate/checkout` checks same-origin, the `payments` flag, the rate limit and, for a non-sandbox provider, the `live_payments` flag. The request carries no account, no session and no cookie-derived identifier.
3. `createCheckout` returns a URL on the provider. Card details and donor identity are entered there and never reach this application.
4. The provider calls the webhook. `verifySignature` checks a `t=<unix>,v1=<hex>` HMAC-SHA256 over `<t>.<raw body>` with `PAYMENT_WEBHOOK_SECRET` and rejects timestamps more than `WEBHOOK_TOLERANCE_SEC` (300 s) away. Failures raise `WebhookError` (`missing_signature`, `bad_signature`, `stale_timestamp`, `bad_payload`).
5. `applyEvent` updates the ledger inside one transaction.

What is stored for a donation: provider id, provider reference, kind, amount, currency, status, refunded amount, sandbox flag, time of last event. No name, e-mail, card data or link to a user.

## 3. Idempotency and out-of-order delivery

| Case | Mechanism in `applyEvent` | Result |
|---|---|---|
| Same event delivered twice | `(provider, event_id)` is the primary key of `finance.webhook_events`; the second insert conflicts | Acknowledged with `duplicate: true`; ledger unchanged |
| Same checkout submitted twice | Idempotency key is sent to the provider; the sandbox derives the reference from it | One checkout |
| Events arrive out of order | A status only moves forward in rank: `pledged` < `failed` < `received` < `canceled` < `refunded`; the row is locked `FOR UPDATE` | A late `received` cannot undo a refund; a late `pledged` cannot undo a payment |
| First event seen is not `pledged` | The row is created directly in the event's status | No dependency on order |
| Partial refund | `refunded_minor` is capped at the donation amount | Net received = received − refunded |
| Replay of an old signed body | Timestamp tolerance, then the event-id check | Rejected or ignored |

`finance.webhook_events` rows are pruned after 180 days ([RETENTION.md](RETENTION.md) §6). The timestamp tolerance, not the table, is what stops very old replays.

## 4. Sandbox and live

| Property | Sandbox | Live |
|---|---|---|
| Provider | `PAYMENT_PROVIDER=sandbox` | `PAYMENT_PROVIDER=stripe` |
| Money moves | No | Yes |
| Ledger marking | `finance.donations.sandbox = true` | `false` (a Stripe test-mode key is also marked sandbox) |
| Completion | `POST /api/payments/sandbox/complete` builds a signed event with `SandboxProvider.buildEvent` and runs it through the same verification and `applyEvent` path | Provider webhook |
| Shown to the public | Never: `/transparency` calls `fundingSummary("ILS", false)` | Yes |
| Shown to admins | Separately, labelled, via `fundingSummary("ILS", true)` | Yes |

Configuration guards in `src/config/env.ts`: `FLAG_PAYMENTS` requires `PAYMENT_WEBHOOK_SECRET`; production rejects the sandbox provider while payments are enabled; staging rejects `FLAG_LIVE_PAYMENTS`; `FLAG_LIVE_PAYMENTS` with the sandbox provider is rejected.

## 5. Kill switches

| Flag | Effect | Runtime control |
|---|---|---|
| `payments` | Off: checkout and webhook endpoints answer 503 and `/donate` shows "not switched on yet" | Can be toggled in `/admin/operations` |
| `live_payments` | Off: any non-sandbox provider is refused for checkout and webhooks. Forced off when `payments` is off | Environment-locked: cannot be turned on at runtime if `FLAG_LIVE_PAYMENTS` is false |

Both default to off. Turning on live payments needs a legal entity able to receive donations, counsel's answers in [LEGAL_REVIEW.md](LEGAL_REVIEW.md) §11, the funding approval area in `/admin/release`, and explicit owner authorisation. While `payments` is off, provider webhook retries are refused; reconcile the ledger with the provider's records after re-enabling.

## 6. Four ledgers that are never merged

`fundingSummary` returns separate figures per currency. No exchange rates are applied anywhere.

| Figure | Meaning | Source |
|---|---|---|
| `pledgedMinor` | Promised, not yet paid | Donations in `pledged`; sponsorships in `pledged` |
| `receivedMinor` | Paid in | Donations in `received`, `refunded` or `canceled`; sponsorships in `received`; grants in `awarded`, `reporting` or `closed` |
| `refundedMinor` / `netReceivedMinor` | Returned / received minus refunded | `refunded_minor` of refunded donations |
| `allocatedMinor` | Earmarked for a named purpose | `finance.allocations` |
| `consumedMinor` | Actually spent | `finance.consumption`, entered monthly |
| `availableMinor` | `max(0, net received − consumed)` | Derived |
| `sandboxOnly` | True when every donation counted is a sandbox row | Derived |

Allocation is informational: it does not reduce `availableMinor`.

## 7. Funded minutes come only from measured cost

- Measured cost per minute is `spendReport().costPerMinuteMicroUsd` (`src/reporting/reports.ts`): this month's metered, priced, non-simulated provider cost divided by recorded session minutes. It is `null` until there is at least one recorded minute and a non-zero priced cost.
- Provider usage is metered per unit (`recordUsage` in `src/reporting/metrics.ts`) against dated rows in `pricing_versions` that an admin enters from the vendor's official price page with a source URL. No vendor price is hard-coded. Usage without a price is counted as unpriced, never estimated.
- `fundedMinutes` returns `null` ("unavailable") whenever measured cost is missing. The illustrative ranges in the planning calculator are never used for this figure.
- Session minutes are recorded only for conversations that were explicitly ended, so measured cost per minute is biased upward when many sessions simply expire.
- A sponsor's `minutes_pledged` is a recorded commitment. It does not reserve capacity and does not guarantee that number of minutes; delivered minutes depend on measured cost at the time.

## 8. Known gaps (fix before any live use or public figure)

| Gap | Consequence |
|---|---|
| No currency conversion between funding (ILS/USD/EUR) and metered cost (USD) | `/transparency` and `/admin/finance` call `fundedMinutes(0, …)`; the admin page shows "requires an exchange rate", and the public page would show 0 once a measured cost exists |
| A donation that goes `pledged` → `canceled` without a payment is counted in `receivedMinor` | Received total can be overstated |
| Stripe `customer.subscription.deleted` and each `invoice.paid` carry their own object ids | A cancellation can create a separate one-minor-unit row; monthly payments are separate rows not linked to the original checkout |
| Grants count as received from the `awarded` stage | Awarded but unpaid grants inflate `receivedMinor` |
| The Stripe adapter maps no provider event to `checkout.pledged` | With the live provider, donation pledges are always zero; only sponsorship pledges appear |
| No admin action for funding goals, allocations, grant stage changes or milestones, sponsor credit or sponsorship dates | These need SQL today |
| Only the global monthly cap is enforced | A per-provider cap can be stored but has no effect |
| Receipts | None are issued; the donate page says so |

## 9. Rules that hold regardless of funder

| Rule | How it is enforced or evidenced |
|---|---|
| No sponsor or donor access to user data | There is no conversation data to give. `finance.*` has no reference to accounts, sessions or usage. Sponsors have no login; admin roles see aggregates only, with small-cell suppression |
| No advertising in conversations | No third-party scripts or pixels (CSP `default-src 'self'`); the system prompt contains no sponsor content; sponsor names are not rendered in `/chat` or `/talk` |
| No solicitation during distress | The conversation component and the model prompts contain no donation request, and `/help` has none. The only donation entry point is a plain footer link in the site layout, which is also present under conversation pages. Whether that link should be hidden during a conversation is an open product and clinical question |
| No promise of tax deductibility | Donate page text: "At this stage we do not issue tax receipts and make no promise of tax deductibility." Changing it needs evidence of the entity's status ([LEGAL_REVIEW.md](LEGAL_REVIEW.md) §11) |
| No promise of unlimited service | Budget caps and admission control (`src/reporting/budget.ts`); stated on the About page |
| No fabricated or estimated impact | `/transparency` shows "No figure yet" when a number is unavailable and labels test-only data; help clicks are stated not to prove that help was received |
| Default is zero paid spend | `MONTHLY_BUDGET_USD` defaults to 0; with paid providers and no approved cap, AI sessions do not start |
| Crypto donations | Not integrated (D15 in [DECISIONS.md](DECISIONS.md)) |

## 10. Reconciliation routine (monthly, finance role)

1. Enter or confirm provider prices (`price.add`) with source URLs.
2. Compare metered cost with each vendor invoice and record it (`reconcile.add`); cost buckets for that provider and month become `reconciled`.
3. Compare `finance.donations` with the payment provider's own report; investigate any difference.
4. Record the month's actual spend (`consumption.set`).
5. Update grant and sponsorship records.
6. Check `/transparency` against `/admin/finance` before quoting any figure externally. Every action above is written to the audit trail.
