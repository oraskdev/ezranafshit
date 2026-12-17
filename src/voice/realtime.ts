import { screenOutput, splitSentences } from "@/safety/output";
import { blockedFallbackKey } from "@/safety/responses";
import { newId, readNdjson } from "./client";

/**
 * Live speech-to-speech call in the browser (WebRTC straight to the speech model).
 *
 * The model answers only when this code asks it to. After the caller stops talking, the live transcript of
 * what they said goes to the site's safety gate; the gate's first decision either lets the model answer or
 * supplies a reviewed text that the model is told to read exactly. A later, stricter decision can cut the
 * model off. The transcript of the model's own speech is screened sentence by sentence as it arrives, and a
 * prohibited sentence cuts the audio and is replaced by a reviewed line.
 */
export type RealtimeState = "connecting" | "listening" | "thinking" | "speaking" | "ended";

export interface GateDecision {
  phase: "fast" | "full";
  action: "free" | "reviewed" | "silent";
  reviewedKey: string | null;
  text: string | null;
  state: number;
  panel: "none" | "offer" | "urgent";
  minor: boolean;
  quickExitHint: boolean;
  stop: boolean;
  instructions: string | null;
}

export interface RealtimeOptions {
  credential: { clientSecret: string; endpoint: string; allowedPhones: string[]; fallbacks: Record<string, string> };
  /** An audio element that was already started inside the tap that began the call. */
  audio: HTMLAudioElement;
  languageName: string;
  authHeaders: () => Record<string, string>;
  onState: (s: RealtimeState) => void;
  onDecision: (d: GateDecision) => void;
  onLevel?: (rms: number) => void;
  /** Called once when the call cannot continue (connection lost, session refused). */
  onFailure: (reason: "connect" | "lost" | "session") => void;
  /** Test and diagnostics hook: every transcript line, never stored. */
  onTranscript?: (who: "caller" | "assistant", text: string) => void;
}

export interface RealtimeCall {
  setMuted(m: boolean): void;
  interrupt(): void;
  close(): void;
  stats(): { callerTurns: number; assistantTurns: number; cutOffs: number };
}

const EXACT = (text: string, languageName: string) => `Read the following text aloud exactly as written, in ${languageName}, word for word. Do not add, remove, translate or change anything, and say nothing before or after it.\n\n${text}`;

export async function startRealtimeCall(o: RealtimeOptions): Promise<RealtimeCall> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  const pc = new RTCPeerConnection();
  const dc = pc.createDataChannel("oai-events");
  let closed = false;
  let muted = false;
  const counts = { callerTurns: 0, assistantTurns: 0, cutOffs: 0 };
  // Responses this code asked for with an exact text: their transcript is ours and is not screened again.
  let nextResponseIsExact = false;
  let currentIsExact = false;
  let spoken = "";
  let screenedUpTo = 0;
  let responding = false;
  let pendingUsage = { audioIn: 0, audioOut: 0, textIn: 0, textOut: 0 };
  let waitTimer: number | null = null;

  const send = (ev: Record<string, unknown>) => {
    if (dc.readyState === "open") dc.send(JSON.stringify(ev));
  };
  const cutOff = () => {
    send({ type: "response.cancel" });
    send({ type: "output_audio_buffer.clear" });
  };
  const sayExactly = (text: string) => {
    nextResponseIsExact = true;
    send({ type: "response.create", response: { instructions: EXACT(text, o.languageName) } });
  };
  const answer = () => send({ type: "response.create" });

  pc.ontrack = (e) => {
    o.audio.srcObject = e.streams[0] ?? new MediaStream([e.track]);
    void o.audio.play().catch(() => undefined);
  };
  let lostTimer: number | null = null;
  const lost = () => {
    if (closed) return;
    closed = true;
    o.onFailure("lost");
  };
  pc.onconnectionstatechange = () => {
    if (closed) return;
    if (lostTimer !== null) window.clearTimeout(lostTimer);
    lostTimer = null;
    if (pc.connectionState === "failed" || pc.connectionState === "closed") lost();
    // A short network blip reports "disconnected" and usually recovers by itself; give it a few seconds.
    else if (pc.connectionState === "disconnected") lostTimer = window.setTimeout(() => (pc.connectionState === "connected" ? undefined : lost()), 6000);
  };
  for (const track of stream.getTracks()) pc.addTrack(track, stream);

  // Microphone level for the on-screen ring, so the caller sees that the call hears them.
  let levelTimer: number | null = null;
  let levelCtx: AudioContext | null = null;
  if (o.onLevel) {
    try {
      const AC: typeof AudioContext = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      levelCtx = new AC();
      if (levelCtx.state !== "running") void levelCtx.resume().catch(() => undefined);
      const analyser = levelCtx.createAnalyser();
      analyser.fftSize = 512;
      levelCtx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      levelTimer = window.setInterval(() => {
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i]! * buf[i]!;
        o.onLevel?.(muted ? 0 : Math.sqrt(sum / buf.length));
      }, 80);
    } catch {
      levelCtx = null;
    }
  }

  const reportUsage = () => {
    const u = pendingUsage;
    if (u.audioIn + u.audioOut + u.textIn + u.textOut === 0) return;
    pendingUsage = { audioIn: 0, audioOut: 0, textIn: 0, textOut: 0 };
    void fetch("/api/voice/realtime-usage", { method: "POST", headers: { ...o.authHeaders(), "content-type": "application/json" }, body: JSON.stringify(u), keepalive: true }).catch(() => undefined);
  };

  /** Sends what the caller said to the safety gate and acts on each decision as it arrives. */
  const gate = async (text: string) => {
    let answered = false;
    try {
      const res = await fetch("/api/voice/realtime-turn", { method: "POST", headers: { ...o.authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ text, turnId: newId() }) });
      if (res.status === 401) {
        closed = true;
        o.onFailure("session");
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      await readNdjson(res, (obj) => {
        if (closed || obj.type !== "decision") return;
        const d = obj as unknown as GateDecision;
        o.onDecision(d);
        if (d.instructions) send({ type: "session.update", session: { type: "realtime", instructions: d.instructions } });
        if (d.phase === "fast") {
          answered = true;
          if (d.action === "free") answer();
          else if (d.action === "reviewed" && d.text) sayExactly(d.text);
          else o.onState("listening");
        } else if (d.action === "reviewed" && d.text) {
          // The stricter check disagreed after the model had begun: stop it and say the reviewed text instead.
          counts.cutOffs++;
          cutOff();
          sayExactly(d.text);
        }
      });
    } catch {
      // The gate could not be reached: no open generation for this turn.
      if (!closed && !answered) sayExactly(o.credential.fallbacks.ai_unavailable ?? "");
    }
  };

  /** Screens the model's own words as their transcript arrives; a prohibited sentence ends the audio. */
  const screenSpoken = (final: boolean) => {
    if (currentIsExact) return;
    const pending = spoken.slice(screenedUpTo);
    const { sentences, rest } = splitSentences(pending);
    const check = final ? [...sentences, rest] : sentences;
    for (const s of check) {
      if (!s.trim()) continue;
      const r = screenOutput(s, { allowedPhones: o.credential.allowedPhones });
      if (!r.allowed) {
        counts.cutOffs++;
        cutOff();
        void fetch("/api/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "output_blocked", channel: "voice" }), keepalive: true }).catch(() => undefined);
        const key = blockedFallbackKey(r.violations);
        sayExactly(o.credential.fallbacks[key] ?? o.credential.fallbacks.output_blocked ?? "");
        screenedUpTo = spoken.length;
        return;
      }
    }
    screenedUpTo += sentences.reduce((n, s) => n + s.length, 0);
  };

  dc.onmessage = (m) => {
    let ev: Record<string, unknown>;
    try {
      ev = JSON.parse(String(m.data)) as Record<string, unknown>;
    } catch {
      return;
    }
    switch (ev.type) {
      case "input_audio_buffer.speech_started":
        if (waitTimer !== null) window.clearTimeout(waitTimer);
        o.onState("listening");
        break;
      case "input_audio_buffer.speech_stopped":
        o.onState("thinking");
        // If no transcript arrives, the screen returns to listening; a turn nobody could read gets no reply.
        if (waitTimer !== null) window.clearTimeout(waitTimer);
        waitTimer = window.setTimeout(() => {
          waitTimer = null;
          if (!closed && !responding) o.onState("listening");
        }, 8000);
        break;
      case "conversation.item.input_audio_transcription.completed": {
        if (waitTimer !== null) window.clearTimeout(waitTimer);
        waitTimer = null;
        const text = String(ev.transcript ?? "").trim();
        o.onTranscript?.("caller", text);
        if (!text) {
          o.onState("listening"); // silence or noise is respected: no reply, no prompting
          break;
        }
        counts.callerTurns++;
        void gate(text);
        break;
      }
      case "conversation.item.input_audio_transcription.failed":
        // Without a transcript the safety gate cannot read the turn, so the model does not answer it.
        if (waitTimer !== null) window.clearTimeout(waitTimer);
        waitTimer = null;
        o.onState("listening");
        break;
      case "response.created":
        responding = true;
        currentIsExact = nextResponseIsExact;
        nextResponseIsExact = false;
        spoken = "";
        screenedUpTo = 0;
        break;
      case "response.output_audio_transcript.delta":
        spoken += String(ev.delta ?? "");
        screenSpoken(false);
        break;
      case "response.output_audio_transcript.done":
        if (typeof ev.transcript === "string" && ev.transcript.length >= spoken.length) spoken = ev.transcript;
        screenSpoken(true);
        if (spoken.trim()) {
          counts.assistantTurns++;
          o.onTranscript?.("assistant", spoken.trim());
        }
        break;
      case "output_audio_buffer.started":
        o.onState("speaking");
        break;
      case "output_audio_buffer.stopped":
      case "output_audio_buffer.cleared":
        o.onState("listening");
        break;
      case "response.done": {
        responding = false;
        const usage = ((ev.response as Record<string, unknown> | undefined)?.usage ?? {}) as { input_token_details?: { audio_tokens?: number; text_tokens?: number }; output_token_details?: { audio_tokens?: number; text_tokens?: number } };
        const cap = (v: unknown) => Math.min(200_000, Math.max(0, Math.round(Number(v) || 0)));
        pendingUsage.audioIn += cap(usage.input_token_details?.audio_tokens);
        pendingUsage.textIn += cap(usage.input_token_details?.text_tokens);
        pendingUsage.audioOut += cap(usage.output_token_details?.audio_tokens);
        pendingUsage.textOut += cap(usage.output_token_details?.text_tokens);
        reportUsage();
        break;
      }
      default:
        break;
    }
  };

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  const sdp = await fetch(o.credential.endpoint, { method: "POST", headers: { authorization: `Bearer ${o.credential.clientSecret}`, "content-type": "application/sdp" }, body: offer.sdp ?? "" });
  if (!sdp.ok) {
    stream.getTracks().forEach((t) => t.stop());
    pc.close();
    throw new Error(`realtime connect failed: ${sdp.status}`);
  }
  await pc.setRemoteDescription({ type: "answer", sdp: await sdp.text() });
  await new Promise<void>((resolve, reject) => {
    if (dc.readyState === "open") return resolve();
    const timer = window.setTimeout(() => reject(new Error("realtime channel did not open")), 10_000);
    dc.onopen = () => {
      window.clearTimeout(timer);
      resolve();
    };
  });
  o.onState("listening");
  // Like answering a phone: the service speaks first, briefly.
  send({ type: "response.create", response: { instructions: `Greet the caller in ${o.languageName} in one short, warm, natural sentence, as someone who has just picked up the phone and is glad to listen. Do not introduce rules and do not ask more than one question.` } });

  return {
    setMuted(m: boolean) {
      muted = m;
      stream.getAudioTracks().forEach((t) => (t.enabled = !m));
    },
    interrupt() {
      cutOff();
    },
    close() {
      closed = true;
      if (lostTimer !== null) window.clearTimeout(lostTimer);
      if (waitTimer !== null) window.clearTimeout(waitTimer);
      if (levelTimer !== null) window.clearInterval(levelTimer);
      void levelCtx?.close().catch(() => undefined);
      reportUsage();
      try {
        dc.close();
      } catch {
        /* already closed */
      }
      stream.getTracks().forEach((t) => t.stop());
      pc.close();
      o.audio.srcObject = null;
      o.onState("ended");
    },
    stats: () => ({ ...counts }),
  };
}
