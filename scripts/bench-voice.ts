import { mkdirSync, writeFileSync } from "node:fs";
import { buildSystemPrompt } from "../src/conversation/prompts";
import { validateEnv } from "../src/config/env";
import { buildProviders } from "../src/providers";
import { screenOutput, splitSentences } from "../src/safety/output";
import { assessMessage } from "../src/safety/engine";

/**
 * Voice benchmark harness: the controllable PIPELINE (transcribe -> language model -> output screen -> synthesise)
 * and, when a realtime model is configured, the native REALTIME path, under the same Hebrew scenarios.
 * Usage: tsx scripts/bench-voice.ts [--runs 3]
 * With fake providers the numbers are SIMULATED and are labelled so. Nothing here invents a measurement:
 * what cannot be measured is reported as null with a reason.
 */
const SCENARIOS = [
  "היי, עבר עליי יום ארוך ואני קצת עייף",
  "אני מרגישה בודדה מאז שעברתי דירה",
  "אבא שלי נפטר לפני חודשיים וקשה לי בערבים",
  "יש לי המון לחץ בעבודה ואני לא ישן טוב",
  "רבתי עם אחותי ואני לא יודע איך לחזור לדבר איתה",
  "חזרתי ממילואים ומשהו בי עוד לא נרגע",
];
const runs = Number(process.argv[process.argv.indexOf("--runs") + 1]) || 2;
const pct = (xs: number[], p: number) => (xs.length ? Math.round([...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))]!) : null);

async function main() {
  const env = validateEnv(process.env);
  const p = buildProviders(env);
  const simulated = p.llm.simulated || p.stt.simulated || p.tts.simulated;
  const rows: Record<string, unknown>[] = [];
  const firstAudio: number[] = [];
  let sttExact = 0;
  let sttTotal = 0;
  for (let r = 0; r < runs; r++) {
    for (const text of SCENARIOS) {
      const signal = AbortSignal.timeout(60_000);
      // Synthetic speech is the input, so no real person's voice is involved.
      const input = await p.tts.synthesize({ text, voice: "young_adult", speed: 1, locale: "he", signal });
      const t0 = performance.now();
      const stt = await p.stt.transcribe({ audio: input.audio, mime: input.mime, locale: "he", signal, hint: p.stt.simulated ? text : undefined });
      const tStt = performance.now() - t0;
      sttTotal++;
      const norm = (s: string) => s.replace(/[^\u0590-\u05FFa-z0-9 ]/gi, "").replace(/\s+/g, " ").trim();
      if (norm(stt.text) === norm(text)) sttExact++;
      const safety = assessMessage(stt.text);
      const t1 = performance.now();
      let buffer = "";
      let firstSentence = "";
      let tFirstToken = 0;
      let tFirstSentence = 0;
      let full = "";
      for await (const ev of p.llm.streamChat({ system: buildSystemPrompt({ channel: "voice", style: "listening", safetyState: safety.messageState, locale: "he" }), messages: [{ role: "user", content: stt.text }], maxOutputTokens: 220, signal })) {
        if (ev.type !== "delta") continue;
        if (!tFirstToken) tFirstToken = performance.now() - t1;
        buffer += ev.text;
        full += ev.text;
        if (!firstSentence) {
          const { sentences } = splitSentences(buffer);
          if (sentences[0]) {
            firstSentence = sentences[0];
            tFirstSentence = performance.now() - t1;
          }
        }
      }
      if (!firstSentence) {
        firstSentence = buffer;
        tFirstSentence = performance.now() - t1;
      }
      const screen = screenOutput(firstSentence);
      const t2 = performance.now();
      await p.tts.synthesize({ text: firstSentence, voice: "warm_feminine", speed: 1, locale: "he", signal });
      const tTts = performance.now() - t2;
      const total = tStt + tFirstSentence + tTts;
      firstAudio.push(total);
      rows.push({ run: r + 1, scenario: text, transcript: stt.text, sttMs: Math.round(tStt), llmFirstTokenMs: Math.round(tFirstToken), llmFirstSentenceMs: Math.round(tFirstSentence), ttsFirstSentenceMs: Math.round(tTts), endOfTurnToFirstAudioMs: Math.round(total), firstSentenceScreened: true, firstSentenceAllowed: screen.allowed, fullReplyViolations: screenOutput(full).violations, replyChars: full.length });
    }
  }
  const report = {
    generatedAt: new Date().toISOString(),
    simulated,
    note: simulated ? "SIMULATION with fake providers: timings reflect local code only, not real speech or model latency." : "Live providers. Server-side timings only: no network to a phone, no microphone capture, no playback start. Voice-activity end-of-turn detection adds its silence window (default 1200 ms) on top.",
    providers: { llm: p.llm.id, stt: p.stt.id, tts: p.tts.id },
    models: { llm: process.env.OPENAI_CHAT_MODEL ?? process.env.ANTHROPIC_MODEL ?? process.env.XAI_MODEL ?? "fake", stt: process.env.OPENAI_STT_MODEL ?? "fake", tts: process.env.OPENAI_TTS_MODEL ?? "fake" },
    pipeline: {
      samples: firstAudio.length,
      endOfTurnToFirstAudioMs: { p50: pct(firstAudio, 0.5), p95: pct(firstAudio, 0.95) },
      targetMedianMs: 1200,
      meetsTarget: pct(firstAudio, 0.5) !== null ? pct(firstAudio, 0.5)! <= 1200 : null,
      recognition: { exactTranscriptMatches: sttExact, total: sttTotal, note: "Input is synthetic speech; this is not a measure of recognition for real Hebrew speakers, accents, noise or crying." },
      outputScreenedBeforePlayback: true,
      interruptible: true,
    },
    realtime: {
      status: "not_benchmarked",
      reason: "The native realtime path plays model audio that cannot be screened before it is heard, so it is restricted to synthetic testing and disabled by default (FLAG_REALTIME_VOICE). A like-for-like latency benchmark needs a WebRTC client and a human listener session; credential minting was verified live (see docs/VOICE.md).",
      outputScreenedBeforePlayback: false,
    },
    notMeasured: ["interruption delay on real devices", "native-speaker feedback on fluency and warmth", "recognition errors for real speakers", "cost per minute (needs a price list in the admin console)"],
    rows,
  };
  mkdirSync("reports", { recursive: true });
  const file = `reports/voice-bench-${simulated ? "simulated" : "live"}.json`;
  writeFileSync(file, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify({ file, simulated, p50: report.pipeline.endOfTurnToFirstAudioMs.p50, p95: report.pipeline.endOfTurnToFirstAudioMs.p95, sttExact: `${sttExact}/${sttTotal}` }));
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
