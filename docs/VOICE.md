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

## Next steps toward the latency target

1. Stream synthesis to the browser so playback starts with the first audio bytes.
2. Synthesize a short opening clause first.
3. Compare a faster synthesis model and the realtime path with a human listener session.
4. Re-run `pnpm bench:voice` after each change and record p50/p95 here.
