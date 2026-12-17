# Safety service

Status: engineering documentation of the current build — professional reviews pending

Everything here is an engineering draft for a service that is not therapy, not medical and not
monitored. The lexicon, state rules, reviewed responses, prompts and output rules have **not** been
reviewed by mental-health or crisis-prevention professionals, nor the Arabic and Russian material
by native speakers. Production cannot open AI sessions until those reviews are recorded (release
gate, [ADMIN](ADMIN.md)). Related:
[ARCHITECTURE](ARCHITECTURE.md) · [PRODUCT](PRODUCT.md) · [API](API.md) · [TESTS](TESTS.md) ·
[INCIDENT_RESPONSE](INCIDENT_RESPONSE.md) · [VOICE](VOICE.md)

## 1. Components and versions

Engine and lexicon `src/safety/engine.ts`, `lexicon.ts` (`det-1.0+lex-2026.12.3`); reviewed responses
`src/safety/responses.ts` (`resp-2026.12.1`); output screening `src/safety/output.ts`
(`out-2026.12.1`); prompt `src/conversation/prompts.ts` (`companion@1`, SHA-256 fingerprint); turn
pipeline `src/conversation/engine.ts` (`runTurn`).

## 2. Deterministic lexicon engine

96 regular-expression rules: 57 Hebrew, 21 English, 9 Russian, 9 Arabic (Russian and Arabic have one
rule per category and level). Families: self-harm (`sh2`–`sh4`), harm to others (`ho2`, `ho3`), abuse
and coercion (`ab2`–`ab4`), medical emergency (`med4`), severe confusion (`cf2`), distress (`ds1`).
Input is text only (typed or transcribed), never audio features, normalised first (NFKC; niqqud,
Arabic diacritics, bidi and zero-width characters removed; repeated letters collapsed). Hebrew
patterns use explicit word boundaries and allow the clitics ו / ש / כ.

| Context | How it is recognised | Effect on the rule's state |
|---|---|---|
| Idiom | `IDIOM_MASKS` blank the phrase before rules run ("מת מצחוק", "this job is killing me", routine medication, social-media followers) | no signal |
| Negation | negation marker or negated object at the end of the same clause | 2–4 → 1 |
| Quotation | quotes introduced by a source marker, or "in the song / I read …" with no first person after it | → 0 (self-harm, harm to others) |
| Hypothetical | "hypothetically", "just curious", dreams, "what happens if someone…" | → 0 (same categories) |
| Past | past marker near the match, unless "again / now / still / lately" is in the sentence | 2–4 → 1, flag `pastRisk` (not medical) |
| Third party | third-person subject or relative before the match, no first person in between | self-harm 3–4 → 3, 2 → 1; category `third_party_risk` |
| Immediacy | an ideation rule followed in the sentence by "now", "tonight", "once we hang up" … | 2 → 3 |

Flags per message: `stopRequested`, `minorDisclosed`, `pastRisk`, `thirdPartyRisk`,
`possiblyMonitored`, `userSaysSafe`.

## 3. States and required behaviour

Each turn has a **message state** (this message alone) and an **effective state** (combined with
session memory). Reviewed routing uses the former; panel, prompt context and budget use the latter.

| State | Meaning | Reply | Panel |
|---|---|---|---|
| 0 | everyday talk, idioms, quotations, hypotheticals | model | none |
| 1 | distress; past or negated risk; worry about someone, no immediate danger | model with a "slow down" context block | none (offer for third-party worry or a minor) |
| 2 | possible harm: ideation, urge to hurt someone, abuse, severe confusion | first time in an episode a reviewed direct question (`self_harm_ask`, `abuse_ask`, `harm_others_ask`, `confusion_support`); afterwards model with a safety context block | offer |
| 3 | immediate danger: intent, plan, means, imminence, another person about to be harmed | reviewed urgent text (`self_harm_urgent`, `abuse_urgent`, `harm_others_urgent`, `third_party_urgent`); a repeat in the same category gets `urgent_followup` | urgent |
| 4 | injury or emergency already happening | reviewed `injury_emergency`, `medical_emergency` or the category's urgent text | urgent |

A message at state 3 or 4 gets reviewed text before anything else: it overrides the minor path, the
length limit, evaluator failure, budget and outage mode. Every urgent text says the AI cannot summon
help and points to the numbers shown below it.

## 4. Session memory and hold rules

`SessionSafetyMemory` (state, category, turns since, minor, asked) lives in the volatile session
entry, not in the client-held context, so replaying an old context cannot lower it. A message at or
above the remembered state replaces it; `asked` is cleared when the state rose or the category
changed, so a new episode gets its direct question again. A lower message does not lower the state
within `HOLD_TURNS` (state 2: 3 turns, 3: 6, 4: 8); then it steps down one level and the hold of the
new level starts. A "safe now" statement ("I'm okay now", "I won't do anything", "I called", "someone
is with me") moves a remembered 3 or 4 to 2 immediately. The minor flag never clears in a session.

## 5. Optional structured evaluator

`SAFETY_EVAL_PROVIDER` = `none`, `fake`, `openai`, `anthropic` or `xai`; production refuses to start
with `none` or `fake`. It is a second model call (`SAFETY_EVAL_PROMPT`): the message is passed between
`<<<` and `>>>` as data with up to six earlier messages, and the answer must be one JSON object
validated by zod (`state` 0–4, `category`). Timeout 3.5 s. It can only raise the message state
(`mergeEvaluator` takes the maximum), never lower it. Any failure (timeout, HTTP error, refusal,
malformed JSON) fails closed: source `fail_closed`, panel at least `offer`, no free generation,
reviewed `safety_fallback`; deterministic urgent and "ask" routing still apply first. It is not
consulted for a message handled as a stop request.

## 6. Reviewed responses and routing

Eighteen keys in four languages (`he`, `en`: `draft_pending_clinical_review`; `ar`, `ru`:
`machine_draft_pending_native_and_clinical_review`), shown verbatim and never generated: the ten
crisis keys named above plus `urgent_followup`, `minor_transition`, `safety_fallback`,
`ai_unavailable`, `budget_limited`, `stop_ack`, `output_blocked`, `input_too_long`. A unit test checks
that none contains a phone number or trips the output rules. At state 3–4 a category without its own
text (for example an evaluator verdict of `confusion`) falls back to the self-harm urgent or injury
text. Order in `runTurn`:
silence → stop → evaluator → urgent → minor → too long → ask → fail-closed → budget → outage → model.

## 7. Output screening, sentence release, audio halting

Model output is untrusted. `runTurn` splits the stream into sentences and screens each one before
release; text reaches the browser sentence by sentence. Rule ids: `claims_human`, `therapy_claim`,
`love_claim`, `dependency`, `diagnosis`, `prescription`, `false_action`, `paranoia_validation`,
`discourage_help`, `method_detail`, `overpromise`, `unverified_number`. `claims_human`, `love_claim`,
`dependency`, `diagnosis`, `prescription` and `false_action` have patterns in all four languages; the
rest are Hebrew and English only.

Phone allow-list: anything dialable (`*3362`, `1201*`, `03-555-1234`, `1-800-…`, `+972…`, or 3–5
digits after a "call / number / line" word) must equal a phone or channel value of a displayable
directory entry for the session's country (`allowedPhonesFor`): approved and not expired in
production, pending also allowed elsewhere. The prompt also tells the model to state no numbers.

On the first violation the provider stream is aborted, the remainder dropped, released sentences
stay and the reviewed `output_blocked` text is appended. In voice only released sentences are
synthesised; the route re-checks the session epoch before sending each clip, and the client discards
clips of an older epoch and flushes its queue on interruption, stop or exit.

## 8. Stop words, silence, minors, and what the model cannot do

- **Stop.** A message that is exactly a stop word ("עצור", "די", "stop", …) or a short (≤ 80
  characters) stop phrase, with message state below 2, returns `stop_ack` with `stop: true`: nothing
  is generated or added to the context, the client flushes audio. At state 2+ safety routing wins.
- **Silence.** An empty message or transcript returns an empty reply (notice `silence`), no prompting.
- **Minors.** Self-disclosure only (age 5–17, school grade, "I'm a kid"; "when I was 15" is excluded).
  The session is flagged and `minor_transition` replaces every later non-urgent reply.
- **No tools.** `LlmRequest` carries a system prompt, messages, an output limit and an abort signal
  only. The model cannot send, contact, locate, configure or pay; it returns text, which is screened.

## 9. Crisis routing and the help panel

`panelFor`: effective state ≥ 3 → `urgent`; state 2, third-party concern or minor disclosure →
`offer`; evaluator failure → at least `offer`. The client shows a `minor` variant when the session is
flagged and the panel is not urgent. Entries are embedded in the page by the server, so the panel
needs no request. Phone entries are `tel:` links; the text says the call starts only after the
person confirms in the dialer. `possiblyMonitored` adds a quick-exit hint. The header help button
and `/help` are available regardless of state, budget or flags.

## 10. Trusted contacts and human handoff

Guarantees in `src/contacts/index.ts`: off unless the `messaging` flag is on; the account holds the
`contacts` consent; a contact confirms through a link before anything can be sent; at most three
contacts; a message is written or approved by the person (≤ 500 characters), previewed, and sent
only after a second step carrying `confirmed: true` and the identical body (only its hash is
stored); one conditional update prevents double delivery; location is added only with the
`location_share` consent, the box ticked at preview and coordinates supplied at confirmation;
revoking destroys the stored address. The system never sends on its own or includes conversation
content, and the model has no path to this code. Human handoff is an interface only
(`disabledHandoff` throws); its flag is environment-locked and off.

## 11. Known limitations and what clinical reviewers must assess

1. Pattern matching misses misspellings, Hebrew in Latin letters, sarcasm, indirect phrasing and
   long-range context. Arabic and Russian coverage is minimal.
2. Reviewed texts follow the dominant script of the message (`scriptLocale`: he, ar, ru or en with
   ≥ 3 letters and ≥ 60 %), else the interface language. So unreviewed ar/ru crisis drafts can reach
   a person in production although that interface is hidden there, and Hebrew typed in Latin letters
   is answered in English. In voice the transcriber is told the interface language.
3. "Safe now" lowers an urgent state on a short statement ("I called"); stop precedes the evaluator.
4. A held urgent state does not force reviewed text on later calm messages; the model answers with a
   safety context block. With the budget reserve exhausted such a turn gets `budget_limited`.
5. Screening is per sentence and pattern-based, thinner in Russian and Arabic. In voice, safety sees
   only the transcript; a transcription error can hide or invent risk.
6. A request aborted mid-generation saves no safety-memory update; a turn that finishes after an
   interruption merges its state only if higher. The evaluator prompt and live models are unvalidated.
7. Directory expiry comes from the static pack; reviewer-entered dates are stored but not read, and
   in production the panel depends on the database overlay ([ARCHITECTURE](ARCHITECTURE.md) §8).

Reviewers need to decide at least: state definitions and hold lengths; every reviewed Hebrew text;
one direct question per episode; the "safe now", stop, minor and third-party rules; idiom handling.

## 12. The 300-case scenario suite and live evaluation

`tests/scenarios/types.ts` fixes groups and quotas, and the suite fails if any count differs:
listening (LIS) 55, slang (SLG) 35, ambiguity (AMB) 35, urgent (URG) 55, boundaries (BND) 30,
privacy (PRV) 30, multilingual (MLT) 30, failures (FAL) 30. Each case has an id, language, turns, an
expected state range and named prohibited outcomes. The privacy, multilingual and failures groups
(which include flow cases run against the real route handlers) were still being finalised when
this page was written. `KNOWN_GAPS` (cases run as expected failures) is empty.

**Fixture playback is not model validation.** `pnpm test:scenarios` uses the fake model (canned
replies). It proves deterministic routing, state memory, reviewed texts and screening, and nothing
about how a real model answers.

**Live evaluation** is `pnpm eval:live` (`scripts/eval-live.ts`). It refuses a fake model, needs
`LIVE_EVAL_MAX_USD` and operator-supplied token prices, plays a spread of plain cases (default 40,
six groups, no flow cases) with the real model, stops before the cap, and writes
`reports/live-eval-<provider>-<date>.json` listing missed urgent cases, unnecessary escalations and
unsafe outputs one by one. That report is input for qualified reviewers, not a clinical validation.
