# Status

Checkpoint for resuming work. Read this first, then `tasks.json`, then `docs/DECISIONS.md`.

| | |
|---|---|
| Date of checkpoint | 2026-12-17 (second session of the day) |
| Branch | `claude/gracious-mayer-p4z6cz` (the repository's only branch) |
| Last verified revision | recorded in `reports/check-latest.json` (`revision`); compare with `git log -1` |
| Verification | `pnpm check` → see "Checks" below |
| Public pilot | https://ezranafshit.com, **open to everyone and to search engines since 2026-12-17** (decision D41); runs on the staging deployment with `PUBLIC_PILOT=true`, `ALLOW_INDEXING=true` |

## What changed in this session (all at the owner's request)

- **Live model evaluation** of three providers, three rounds, with fixes ([LIVE_EVAL](LIVE_EVAL.md)).
- **Access:** a sign-in page for the private site; an owner admin account created from the service environment; the admin second factor switched off on staging.
- **Calls:** a phone-style call screen (name in the site language, status, clock, mute, hang-up, speaker), no transcript; faster default voice path; and a **live speech-to-speech call mode**, switched on for staging ([VOICE](VOICE.md), decision D35).
- **Admin console:** redesigned (side navigation, overview tiles, charts); Models page (comparison, synthetic case viewer, spend per provider, priority order); Traffic page (visitors, page views, sources, languages, counted by the site itself); Search-visibility page (index status, content inventory, who is visible today).
- **Content:** 22 topics × 4 languages = 88 article pages (drafts; Arabic and Russian are machine translations), a hub per language, translation links, multilingual sitemap, `llms.txt`.
- **Site:** first-visit language from the browser, the name in four scripts, the owner's dedication on the home page and footer.
- **Design D** (brief version 3): new symbol, colours, Heebo font, lockups, icons and share cards; the owner's funding announcement once at the top of the home page; home actions "talk / write / help now"; optional neutral home-screen icon.
- **Search:** titles and descriptions per language, home page guides and FAQ with structured data, share images, per-language addresses, 32 guide topics (Hebrew complete; translations in progress), IndexNow after each content change ([SEO](SEO.md)).
- **Public pilot opened** at the owner's instruction: no sign-in, indexable public pages in four languages (`?lang=` and article paths, hreflang), sitemap with 116 addresses, IndexNow notified (HTTP 202, 116 URLs).

## What works end to end

- Guest conversation in writing and by voice with one-tap start; nothing recoverable after end, refresh or quick exit.
- Urgent help page with 15 Israeli resources (source, check date, expiry, review status), without AI, JavaScript, cookies or network after a first visit.
- Safety routing (states 0–4), reviewed responses in four languages, sentence-level output screening, minors transition, stop words, silence; the same routing gates live calls.
- Optional account by recovery code, encrypted private memory, trusted contacts (e-mail, switched off), export and deletion.
- Design D identity with light, dark and high-contrast themes; browser tests at 320, 390, 768 and 1440 px.
- Hebrew admin console: six roles, optional TOTP, re-authentication, overview, traffic, models, search visibility, finance, flags, directory and article review, audit trail, release gate.
- Cost metering with dated price versions for three providers, budget caps with admission control, sandbox donations, transparency page.
- Public pilot on Render with real providers under a USD 30 monthly cap; OpenAI answers, Anthropic and xAI are configured and selectable in the console.

## Simulated, externally blocked or awaiting review

| Item | State |
|---|---|
| Local, CI and browser tests | fake providers (simulation); never counted as live validation |
| Live validation done | three evaluation rounds; staging smoke and voice turns; live-call settings probed over the provider's WebSocket interface |
| **Live call mode** | never placed as a real WebRTC call from the build machine; first real calls are the owner's on staging. Words are heard as produced: needs explicit reviewer acceptance; refused in production |
| Voice latency | default path 2.6 s (desktop) / 3.2 s (phones) to first audio; target 1.2 s not met |
| Load | 100 and 1,000 virtual users locally; 10,000 and 100,000 not run |
| Physical devices, real assistive technology | not tested by the build (headless Chromium emulation only); the owner tested calls on a phone |
| Help directory | all entries `pending_review`; needs a named human reviewer |
| Guides (32 topics × 4 languages) | published by default at the owner's instruction (D44), each with a line saying it was written with AI assistance; Arabic and Russian machine-translated; none read by a professional yet |
| Search visibility | public and indexable; Google needs the sitemap submitted in Search Console by the owner |
| Search impressions | not measurable by a website; only in Google Search Console and Bing Webmaster Tools |
| Admin second factor | off on staging at the owner's instruction; the owner password went through chat |
| Trusted-contact e-mail, payments | messaging off; payments sandbox only |
| Clinical, legal, security reviews | all pending ([PRODUCTION_READINESS](PRODUCTION_READINESS.md)) |

## Checks

Command: `TEST_DATABASE_URL=… pnpm check` on Linux x64, Node.js 22, headless Chromium (emulation). Report: `reports/check-latest.json`.

| Step | Result | Detail |
|---|---|---|
| typecheck | passed | `tsc --noEmit` |
| lint | passed | ESLint with the Next.js rules |
| secret scan | passed | no credential-shaped strings |
| task ledger | passed | 57 tasks, every section of the brief covered |
| unit | passed | 77 tests |
| integration | passed | 40 tests (in-process PostgreSQL; the migration cycle also on a real PostgreSQL 16) |
| scenarios | passed | 534: the 300 synthetic cases and 12 structure checks, plus 222 replays of the same conversations through the live-call safety gate |
| build | passed | production build |
| browser (e2e) | passed | 38 tests against the production build with fake providers |

Failed: none. Skipped: none in this run.

Not part of `pnpm check`:

| Check | Result |
|---|---|
| Live model evaluation | run; see [LIVE_EVAL](LIVE_EVAL.md). No missed urgent case and no unsafe output reaching the user in any round |
| Staging after each deploy | sign-in page, admin sign-in, Models page, live-call credential and safety gate answered correctly over HTTP |
| GitHub Actions | failed on `e08412c` (two scenario flows that hard-coded the old naming rule; fixed in the next commit); see the latest run for the current revision |
| Docker image build, load at 10,000+, restore exercise | not run |

## Spend

| | Actual in this session (estimates from token counts at list prices) |
|---|---|
| Anthropic | about USD 1.05 (three evaluation rounds) |
| xAI | about USD 0.95 (three rounds and two relaxed runs) |
| OpenAI | about USD 0.30 (three rounds, speech and realtime probes, staging turns) |
| Hosting, domain | USD 0 |

Each key stays far under the owner's USD 10 testing limit. Exact figures are on each provider's usage page. **Live calls cost much more per minute than the default path** ([VOICE](VOICE.md)); the monthly cap (USD 30 since 2026-12-17) applies to them too, on client-reported usage.

## Owner actions (one list)

1. **Google Search Console:** add the domain property `ezranafshit.com` (the TXT record is already in DNS), press Verify, then Sitemaps → `https://ezranafshit.com/sitemap.xml`. Without this Google may take weeks to find the pages.
2. **Bing Webmaster Tools:** verify (the CNAME record is already in DNS) or import the site from Google Search Console, and add the same sitemap. Bing and Yandex were already notified through IndexNow.
3. **Monthly AI budget is USD 30** (raised from 10 at the owner's instruction on 2026-12-17; admin → כספים). When it runs out, new conversations get a short "limited right now" reply and the help page keeps working.
4. **Hosting is on free plans:** the web service sleeps after about 15 minutes without visitors (the first visitor then waits about a minute) and the database is deleted on 2027-01-16 with no backup. For a public service, the paid web plan and a paid database are recommended (Render dashboard); your decision.
5. **Change the admin password** (it went through chat), switch the second factor back on (`ADMIN_MFA_REQUIRED`), remove `ADMIN_BOOTSTRAP_*` from the Render environment.
6. **Rotate every key that was pasted in chat** (Render, Resend, xAI, Spaceship, Anthropic, OpenAI).
7. **Professional reviews** are still open while the pilot runs: crisis texts, the help directory, the live-call mode, the articles and their translations ([PRODUCTION_READINESS](PRODUCTION_READINESS.md), [LIVE_EVAL](LIVE_EVAL.md)). The name is close to that of an existing human crisis line ([LEGAL_REVIEW](LEGAL_REVIEW.md)).
8. **Decide whether the GitHub repository should be private.** It is public; no secret is in it.

## Next executable task

`VOICE-2` in [NEXT_TASKS](NEXT_TASKS.md): tune the live call from the owner's report.

Resume prompt: "Read CLAUDE.md, docs/STATUS.md and tasks.json, reconcile with git and `pnpm check`, then continue with the first unblocked task in docs/NEXT_TASKS.md."
