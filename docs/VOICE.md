# Voice

Status: engineering documentation of the current build. Native-speaker and clinical review pending.

## Two paths

| | Pipeline (default) | Native realtime |
|---|---|---|
| Flow | browser VAD → utterance upload → transcription → safety → language model → sentence-level output screen → synthesis per sentence | browser ↔ provider speech-to-speech over WebRTC with a short-lived client secret |
| Output screened before it is heard | Yes, every sentence | **No** |
| Interruptible with stale audio dropped | Yes (epoch + sequence numbers, `/api/voice/interrupt`) | Provider-dependent |
| Status | On (`FLAG_VOICE`) | Off (`FLAG_REALTIME_VOICE=false`), rejected by production config, refused for any session with an elevated safety state. Restricted to synthetic testing. |

Decision: the pipeline stays the default until the realtime path can demonstrate equivalent safeguards (see [DECISIONS](DECISIONS.md) D5).

## Client behaviour (`src/voice/client.ts`, `src/components/Conversation.tsx`)

- One tap starts the call: the tap unlocks audio playback, starts the session and requests the microphone.
- Capture uses echo cancellation, noise suppression and auto gain. Voice activity detection is energy-based with an adaptive noise floor; a turn ends after 1.2 s of silence (tolerates pauses, stutters and crying), and a manual "send" control exists for noisy rooms.
- Barge-in: speech detected for 280 ms while the assistant is audible flushes playback, aborts the request and bumps the epoch. The detection threshold is raised while the assistant speaks to resist echo.
- Controls: stop speaking, mute, pause, switch to writing, end. States shown: listening, thinking, speaking, muted, paused, disconnected, reconnecting.
- Microphone refused or unsupported: the conversation continues in writing; help stays visible.
- Tab hidden or device locked: playback stops and the microphone is muted (paused state).
- Risk is never inferred from voice: only the transcript text reaches the safety engine.
- "עצור", "שקט" and other clear stop requests end speech at once (see [SAFETY](SAFETY.md)).
- Voices: four options (warm feminine, calm masculine, young adult, mature) mapped to provider voices in `voiceMap()`; the mapping is provisional until native listeners approve it. Voice is independent of listening style. Speed is adjustable 0.7–1.5×.
- Not implemented: microphone device picker (the active device label is shown), streaming synthesis (each sentence is synthesised whole).

## Measurements

All files are in `reports/`. Nothing below is a user-facing latency: it excludes the phone's network, microphone capture, the 1.2 s end-of-turn silence window and playback start.

| Run | File | Providers | Samples | End of turn → first audio (server side) | Target 1.2 s median |
|---|---|---|---|---|---|
| Live, 2026-12-17 | `reports/voice-bench-live.json` | OpenAI: gpt-4.1, gpt-4o-mini-transcribe, gpt-4o-mini-tts | 12 (6 Hebrew scenarios × 2) | p50 2,502 ms, p95 4,449 ms | **Not met** |
| Simulated | `reports/voice-bench-simulated.json` | fake | 6 | p50 51 ms | not meaningful |

Breakdown of the live run (averages): transcription 465 ms, language model to first full sentence 722 ms, synthesis of the first sentence 1,463 ms. Synthesis dominates because each sentence is synthesised whole before any audio is sent.

Recognition: 10 of 12 transcripts matched the text exactly. The input was synthetic speech, so this says nothing about real Hebrew speakers, accents, noise or crying.

Realtime path: credential minting was verified live against the provider (a client secret valid for about a minute). No latency benchmark was run for it, because it needs a WebRTC client and a human listener.

Not measured: interruption delay on real devices, native-speaker feedback, recognition errors for real speakers, cost per minute.

## Live call mode (speech to speech), added 2026-12-17

The owner compared the sentence-by-sentence call with a commercial voice assistant and asked for the same
naturalness. A second voice path was built: the browser connects straight to a speech-to-speech model over
WebRTC (`src/voice/realtime.ts`), using a one-minute credential minted by the server
(`/api/voice/realtime-credential`).

**Switch:** `FLAG_REALTIME_VOICE` (environment-locked) plus `OPENAI_REALTIME_MODEL`. On for the private staging
site, off everywhere else, refused in production. If the live connection cannot be made, the call silently uses
the sentence-by-sentence path.

**How safety works in this mode**

1. The speech model never answers by itself (`create_response: false`). When the caller stops talking, the
   provider's live transcript of their words goes to `/api/voice/realtime-turn`.
2. The gate (`src/conversation/realtime-gate.ts`) answers in two steps: the deterministic engine at once, then
   the structured evaluator, which can only raise. Its routing is the engine's routing; `tests/scenarios/realtime-gate.test.ts`
   replays 221 scenario conversations through both and requires the same reviewed text, state and panel.
3. Ordinary speech: the browser asks the model to answer. Possible harm, danger, a disclosed minor, a stop word:
   the model is told to read the reviewed text exactly (measured once against the provider: an exact match),
   and the help list opens on the call screen. A later, stricter decision cuts the model off mid-sentence.
4. The transcript of the model's own speech is screened sentence by sentence in the browser with the same rules
   as elsewhere; a prohibited sentence cuts the audio and a reviewed line replaces it.
5. A transcript that never arrives means no reply to that turn. The gate being unreachable means the reviewed
   "temporarily unavailable" line.

**What this mode cannot do.** Words are heard as they are produced. The screen of the model's speech usually,
but not always, acts before a sentence is heard. In the default path nothing is heard before it was screened.
That difference is why the brief restricted this mode, and it needs the safety reviewers' explicit acceptance
before any public use ([PRODUCTION_READINESS](PRODUCTION_READINESS.md)).

**Privacy.** Audio travels between the browser and the speech provider; the site's server sees only the
transcript of each caller turn, assesses it and drops it. Nothing of a call is stored.

**Cost.** Speech tokens cost far more than text. One short exchange measured about 100 audio tokens in and
160–260 out (list prices on 2026-12-17: USD 32 and 64 per million); the audio of the whole call is re-read on
each turn, at a lower cached rate. Expect a live call to cost many times a sentence-by-sentence call. Usage is
reported by the caller's browser (an estimate that feeds the monthly cap); the provider's invoice is the authority.

**Not verified.** No WebRTC call could be placed from the build machine. Session settings, Hebrew transcription,
exact reading, cancel and the usage format were confirmed over the provider's WebSocket interface; the first
real calls are the owner's on the staging site.

## Measurements on 2026-12-17 after the changes of this day

| Path | Measured | Result |
|---|---|---|
| Sentence by sentence, streamed synthesis (desktop browsers) | staging, 3 samples, from the build machine, request sent to first audio | median 2.6 s |
| Sentence by sentence, one clip per sentence (phones) | same | median 3.2 s |
| Speech model alone | one probe over WebSocket | caller transcript 0.44 s after end of speech; first audio 0.8–0.9 s after the reply is requested |

Changes behind the first two rows: the wait for end of speech is 700 ms instead of 1,200 ms, sentences are
synthesised in parallel, the model starts while the evaluator is still deciding, and desktop browsers play
audio as it is synthesised. Phones use whole clips because Web Audio output can be inaudible there.
The 1.2 s target is not met on either path.

## Next steps toward the latency target

1. Stream synthesis to the browser so playback starts with the first audio bytes.
2. Synthesize a short opening clause first.
3. Compare a faster synthesis model and the realtime path with a human listener session.
4. Re-run `pnpm bench:voice` after each change and record p50/p95 here.
