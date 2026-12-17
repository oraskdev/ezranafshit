# Next tasks

Ordered by value. Each is executable without owner input unless marked (owner).

1. **VOICE-4** Stream synthesis to the browser (first audio bytes instead of whole sentences); re-run `pnpm bench:voice` against the 1.2 s target and update [VOICE](VOICE.md).
2. **VERIFY-9** Run `pnpm eval:live` on a 40-case slice per provider (OpenAI, Anthropic, xAI) under a small cap; file the reports for clinical reviewers.
3. **OPS-6** Batch aggregate counter writes (in-memory buffer flushed every few seconds); re-run the 1,000-user load profile.
4. **PRIV-7** Add a deletion log (account ids, timestamps) so deletions can be replayed after a backup restore.
5. **SEC-5** Dual-secret support for `SESSION_SECRET` rotation.
6. **FUND-6** Admin editing for funding goals, allocations, grant stages and sponsorship dates.
7. **INTL-4** English translations of the ten articles; second country pack once a local partner verifies resources.
8. **A11Y-3** Manual testing with VoiceOver, TalkBack and NVDA; microphone device picker.
9. (owner) Everything in the owner list in [STATUS](STATUS.md).

Resume prompt: "Read CLAUDE.md, docs/STATUS.md and tasks.json, reconcile with git and `pnpm check`, then continue with the first unblocked task in docs/NEXT_TASKS.md."
