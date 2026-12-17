# Next tasks

Ordered by value. Each is executable without owner input unless marked (owner).

1. **VOICE-2** Tune the live call on real phones once the owner reports back: turn detection eagerness, the greeting, voices, behaviour when the connection drops; measure end-of-speech to first audio on a device.
2. **ADMIN-5** Finish and review the redesigned admin console (overview, traffic page), then run the browser tests on it.
3. **SEO-2** (owner) Decide whether to open the public pages. If yes: create the production service (needs a coordination store), publish reviewed articles from the console, submit `/sitemap.xml` in Google Search Console and Bing Webmaster Tools.
4. **SEO-1** Professional and native-speaker review of the 88 article pages; fix what they find.
5. **VERIFY-3** Give `docs/LIVE_EVAL.md` and the transcripts to qualified reviewers; apply their answers to the four open questions.
6. **SEC** Admin password change from the console; switch the second factor back on; dual-secret rotation of `SESSION_SECRET`.
7. **COST** Server-side metering for live calls (the provider's usage API) instead of client reports; a per-call spending ceiling.
8. **OPS-6** Batch aggregate counter writes; re-run the 1,000-user load profile.
9. **PRIV-7** Deletion log for replaying deletions after a backup restore.
10. **A11Y-3** Manual testing with VoiceOver, TalkBack and NVDA.
11. (owner) Everything in the owner list in [STATUS](STATUS.md).

Resume prompt: "Read CLAUDE.md, docs/STATUS.md and tasks.json, reconcile with git and `pnpm check`, then continue with the first unblocked task in docs/NEXT_TASKS.md."
