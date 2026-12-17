/**
 * Browser-side voice capture: microphone stream, voice activity detection and per-utterance recording.
 * Runs only after an explicit user gesture. Audio never touches storage; each utterance is a Blob in memory
 * that is sent once and released.
 */
export interface VadOptions {
  /** Silence that ends a turn, in ms. Longer values tolerate pauses, stutters and crying. */
  silenceMs: number;
  /** Speech needed before a turn is considered started, in ms. */
  minSpeechMs: number;
  /** Speech needed to interrupt playback (barge-in), in ms. */
  bargeInMs: number;
}
/**
 * `silenceMs` is the largest single part of the wait after a person stops talking. 700 ms keeps a call
 * conversational; a pause longer than that inside a sentence simply becomes two turns.
 */
export const DEFAULT_VAD: VadOptions = { silenceMs: 700, minSpeechMs: 180, bargeInMs: 280 };

export type CaptureEvent = { type: "speech_start" } | { type: "utterance"; blob: Blob; mime: string; speechMs: number } | { type: "barge_in" } | { type: "level"; rms: number };

export interface Capture {
  stop(): void;
  setMuted(m: boolean): void;
  /** Tells the detector that the assistant is audible, which raises the threshold against echo. */
  setAssistantSpeaking(s: boolean): void;
  /** Ends the current utterance now (manual "I'm done" control). */
  flush(): void;
  /** Discards anything recorded so far (used after an interruption). */
  discard(): void;
  deviceLabel(): string;
}

export function pickMime(): string {
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  if (typeof MediaRecorder === "undefined") return "";
  return candidates.find((c) => MediaRecorder.isTypeSupported(c)) ?? "";
}

export function voiceSupported(): boolean {
  return typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined" && pickMime() !== "";
}

export async function startCapture(onEvent: (e: CaptureEvent) => void, opts: { deviceId?: string; vad?: Partial<VadOptions> } = {}): Promise<Capture> {
  const vad = { ...DEFAULT_VAD, ...opts.vad };
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1, deviceId: opts.deviceId ? { exact: opts.deviceId } : undefined },
  });
  const AC: typeof AudioContext = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AC();
  // A context created after the permission prompt can start suspended on phones; the level meter needs it running.
  if (ctx.state !== "running") void ctx.resume().catch(() => undefined);
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  source.connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  const mime = pickMime();

  let recorder: MediaRecorder | null = null;
  let chunks: Blob[] = [];
  let muted = false;
  let assistantSpeaking = false;
  let stopped = false;
  let noise = 0.008;
  let speaking = false;
  let speechMs = 0;
  let silenceMs = 0;
  let aboveMs = 0;
  let recordStartedAt = 0;
  let keep = false;

  const startRecorder = () => {
    if (stopped || muted) return;
    chunks = [];
    keep = false;
    recorder = new MediaRecorder(stream, { mimeType: mime });
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    const mine = recorder;
    recorder.onstop = () => {
      const shouldKeep = keep;
      const parts = chunks;
      const ms = speechMs;
      chunks = [];
      keep = false;
      if (shouldKeep && parts.length > 0) onEvent({ type: "utterance", blob: new Blob(parts, { type: mime.split(";")[0] }), mime, speechMs: ms });
      if (recorder === mine) recorder = null;
      speaking = false;
      speechMs = 0;
      silenceMs = 0;
      if (!stopped && !muted) startRecorder();
    };
    recorder.start(250);
    recordStartedAt = performance.now();
  };
  const endRecorder = (keepIt: boolean) => {
    keep = keepIt;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  };

  startRecorder();
  const TICK = 50;
  const timer = window.setInterval(() => {
    if (stopped) return;
    analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += buf[i]! * buf[i]!;
    const rms = Math.sqrt(sum / buf.length);
    onEvent({ type: "level", rms });
    if (muted) return;
    const threshold = Math.max(0.018, noise * 3) * (assistantSpeaking ? 2.2 : 1);
    const above = rms > threshold;
    if (!above && !speaking) noise = noise * 0.95 + rms * 0.05;
    if (above) {
      aboveMs += TICK;
      silenceMs = 0;
      if (assistantSpeaking && aboveMs >= vad.bargeInMs) {
        aboveMs = 0;
        onEvent({ type: "barge_in" });
      }
      if (!speaking && aboveMs >= vad.minSpeechMs) {
        speaking = true;
        onEvent({ type: "speech_start" });
      }
      if (speaking) speechMs += TICK;
    } else {
      aboveMs = 0;
      if (speaking) {
        silenceMs += TICK;
        if (silenceMs >= vad.silenceMs) endRecorder(true);
      } else if (performance.now() - recordStartedAt > 20_000) {
        // Nothing but silence: drop the buffer so no idle audio accumulates.
        endRecorder(false);
      }
    }
    if (speaking && performance.now() - recordStartedAt > 60_000) endRecorder(true);
  }, TICK);

  return {
    stop() {
      stopped = true;
      window.clearInterval(timer);
      keep = false;
      try {
        if (recorder && recorder.state !== "inactive") recorder.stop();
      } catch {
        /* ignore */
      }
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close().catch(() => undefined);
    },
    setMuted(m: boolean) {
      muted = m;
      stream.getAudioTracks().forEach((t) => (t.enabled = !m));
      if (m) endRecorder(false);
      else if (!recorder) startRecorder();
    },
    setAssistantSpeaking(s: boolean) {
      assistantSpeaking = s;
      aboveMs = 0;
    },
    flush() {
      if (speaking || speechMs > 0) endRecorder(true);
    },
    discard() {
      endRecorder(false);
    },
    deviceLabel() {
      return stream.getAudioTracks()[0]?.label ?? "";
    },
  };
}

const SILENT_WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";

/**
 * Sequential playback queue with instant flush. Items from a stale epoch are never queued.
 * A single <audio> element is reused for every clip: mobile browsers only allow playback on
 * an element that was started from a user gesture, so `unlock()` must be called in the tap
 * that starts the call.
 */
export class PlaybackQueue {
  private queue: { url: string; epoch: number }[] = [];
  private el: HTMLAudioElement | null = null;
  private currentUrl: string | null = null;
  private active = false;
  private epoch = 0;
  constructor(private readonly onState: (playing: boolean) => void) {}
  private volume = 1;
  setVolume(v: number) {
    this.volume = Math.min(1, Math.max(0, v));
    if (this.el) this.el.volume = this.volume;
  }
  /** Call synchronously inside a user gesture. */
  unlock() {
    if (!this.el) this.el = new Audio();
    if (this.active) return;
    this.el.src = SILENT_WAV;
    void this.el.play().catch(() => undefined);
  }
  setEpoch(e: number) {
    this.epoch = e;
  }
  enqueue(base64: string, mime: string, epoch: number): boolean {
    if (epoch !== this.epoch) return false;
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    this.queue.push({ url: URL.createObjectURL(new Blob([bytes], { type: mime })), epoch });
    if (!this.active) this.next();
    return true;
  }
  private release() {
    if (this.currentUrl) URL.revokeObjectURL(this.currentUrl);
    this.currentUrl = null;
  }
  private next() {
    this.release();
    const item = this.queue.shift();
    if (!item) {
      this.active = false;
      this.onState(false);
      return;
    }
    if (item.epoch !== this.epoch) {
      URL.revokeObjectURL(item.url);
      this.next();
      return;
    }
    if (!this.el) this.el = new Audio();
    const audio = this.el;
    this.active = true;
    this.currentUrl = item.url;
    const done = () => {
      if (this.currentUrl === item.url) this.next();
    };
    audio.onended = done;
    audio.onerror = done;
    audio.src = item.url;
    audio.volume = this.volume;
    this.onState(true);
    void audio.play().catch(done);
  }
  /** Stops audio immediately and drops everything queued. */
  flush() {
    for (const q of this.queue) URL.revokeObjectURL(q.url);
    this.queue = [];
    if (this.el) {
      this.el.onended = null;
      this.el.onerror = null;
      this.el.pause();
    }
    this.release();
    const was = this.active;
    this.active = false;
    if (was) this.onState(false);
  }
  get playing() {
    return this.active;
  }
}

/**
 * Plays raw 16-bit mono PCM as it arrives, so speech starts before a sentence is fully synthesised.
 * Chunks are scheduled back to back on one AudioContext. `unlock()` must run inside the tap that starts
 * the call. Chunks from a stale epoch are never scheduled.
 */
export class PcmPlayer {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private volume = 1;
  private nextAt = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private epoch = 0;
  private active = false;
  private idleTimer: number | null = null;
  constructor(private readonly onState: (playing: boolean) => void) {}
  unlock() {
    try {
      if (!this.ctx) {
        const AC: typeof AudioContext | undefined = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.gain = this.ctx.createGain();
        this.gain.gain.value = this.volume;
        this.gain.connect(this.ctx.destination);
      }
      if (this.ctx.state !== "running") void this.ctx.resume().catch(() => undefined);
    } catch {
      this.ctx = null;
    }
  }
  setVolume(v: number) {
    this.volume = Math.min(1, Math.max(0, v));
    if (this.gain) this.gain.gain.value = this.volume;
  }
  /** True when streamed audio can actually be heard; otherwise the caller asks for complete clips. */
  get ready(): boolean {
    return this.ctx !== null && this.ctx.state === "running";
  }
  setEpoch(e: number) {
    this.epoch = e;
  }
  push(base64: string, rate: number, epoch: number): boolean {
    const ctx = this.ctx;
    if (!ctx || epoch !== this.epoch) return false;
    const bin = atob(base64);
    const n = bin.length >> 1;
    if (n === 0) return true;
    const buffer = ctx.createBuffer(1, n, rate > 0 ? rate : 24_000);
    const out = buffer.getChannelData(0);
    for (let i = 0; i < n; i++) {
      const v = bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8);
      out[i] = (v >= 0x8000 ? v - 0x10000 : v) / 0x8000;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.gain ?? ctx.destination);
    const at = Math.max(ctx.currentTime + 0.04, this.nextAt);
    src.start(at);
    this.nextAt = at + buffer.duration;
    this.sources.add(src);
    src.onended = () => {
      this.sources.delete(src);
      if (this.sources.size > 0) return;
      // A short grace period bridges the gap between chunks and between sentences.
      if (this.idleTimer !== null) window.clearTimeout(this.idleTimer);
      this.idleTimer = window.setTimeout(() => {
        this.idleTimer = null;
        if (this.sources.size === 0 && this.active) {
          this.active = false;
          this.onState(false);
        }
      }, 350);
    };
    if (!this.active) {
      this.active = true;
      this.onState(true);
    }
    return true;
  }
  flush() {
    if (this.idleTimer !== null) window.clearTimeout(this.idleTimer);
    this.idleTimer = null;
    for (const s of this.sources) {
      s.onended = null;
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }
    this.sources.clear();
    this.nextAt = 0;
    const was = this.active;
    this.active = false;
    if (was) this.onState(false);
  }
  close() {
    this.flush();
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.gain = null;
  }
  get playing() {
    return this.active;
  }
}

/** Both ways of playing the assistant's voice behind one switch: streamed PCM when available, complete clips otherwise. */
export class VoiceOutput {
  private readonly clips: PlaybackQueue;
  private readonly pcm: PcmPlayer;
  private last = false;
  constructor(private readonly onState: (playing: boolean) => void) {
    const merged = () => {
      const now = this.clips.playing || this.pcm.playing;
      if (now === this.last) return;
      this.last = now;
      this.onState(now);
    };
    this.clips = new PlaybackQueue(merged);
    this.pcm = new PcmPlayer(merged);
  }
  private live: HTMLAudioElement | null = null;
  unlock() {
    this.clips.unlock();
    this.pcm.unlock();
    // The element a live call plays through must also be started inside the tap.
    if (!this.live) {
      this.live = new Audio();
      this.live.autoplay = true;
      this.live.setAttribute("playsinline", "");
      this.live.src = SILENT_WAV;
      void this.live.play().catch(() => undefined);
    }
  }
  /** Audio element for a live speech-to-speech call (unlocked by `unlock()`). */
  liveElement(): HTMLAudioElement {
    if (!this.live) this.live = new Audio();
    return this.live;
  }
  /**
   * Streamed playback is used only on desktop browsers. On phones the one audio element that the call tap
   * unlocked is the path that is known to be audible (hardware silent switches and call-style audio routing
   * can make Web Audio output inaudible there), so phones get one complete clip per sentence.
   */
  get pcmReady() {
    const touch = typeof navigator !== "undefined" && (navigator.maxTouchPoints > 0 || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent));
    return this.pcm.ready && !touch;
  }
  /** Louder or quieter assistant voice. Some phone browsers ignore page volume; the hardware buttons still work there. */
  setVolume(v: number) {
    this.clips.setVolume(v);
    this.pcm.setVolume(v);
    if (this.live) this.live.volume = Math.min(1, Math.max(0, v));
  }
  setEpoch(e: number) {
    this.clips.setEpoch(e);
    this.pcm.setEpoch(e);
  }
  enqueue(base64: string, mime: string, epoch: number) {
    return this.clips.enqueue(base64, mime, epoch);
  }
  pushPcm(base64: string, rate: number, epoch: number) {
    return this.pcm.push(base64, rate, epoch);
  }
  flush() {
    this.clips.flush();
    this.pcm.flush();
  }
  close() {
    this.clips.flush();
    this.pcm.close();
  }
  get playing() {
    return this.clips.playing || this.pcm.playing;
  }
}

/** Reads a newline-delimited JSON response body, one object per callback. */
export async function readNdjson(res: Response, onObject: (obj: Record<string, unknown>) => void): Promise<void> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (line) {
        try {
          onObject(JSON.parse(line) as Record<string, unknown>);
        } catch {
          /* skip malformed line */
        }
      }
    }
  }
}

export function newId(): string {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}
