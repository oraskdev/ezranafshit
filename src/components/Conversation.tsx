"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { MessageKey } from "@/i18n";
import type { ResourceView } from "@/resources/view";
import { VoiceOutput, newId, readNdjson, startCapture, voiceSupported, type Capture } from "@/voice/client";
import { startRealtimeCall, type RealtimeCall } from "@/voice/realtime";
import { useI18n } from "./I18nProvider";

/**
 * One conversation surface for both writing and speaking. Switching between them keeps the
 * same volatile session and context. Nothing here is persisted: the credential, the sealed
 * context and the visible messages live in component state only, so a refresh, a quick exit
 * or closing the tab leaves nothing to recover.
 */
type Mode = "text" | "voice";
type Phase = "gate" | "active" | "ended" | "expired";
type Panel = "none" | "offer" | "urgent";
type VoiceState = "idle" | "listening" | "thinking" | "speaking" | "muted" | "paused" | "disconnected" | "reconnecting";
interface Msg {
  id: string;
  role: "user" | "ai" | "system";
  text: string;
}
interface CountryOption {
  code: string;
  name: string;
}

declare global {
  interface Window {
    /** Test seam: lets automated tests drive a voice turn without real speech. Only honoured by the fake transcriber. */
    __hfyTestVoice?: { say: (text: string) => void; bargeIn: () => void; state: () => string; audioPlayed: () => number; droppedStale: () => number; lastHeard: () => string; lastSpoken: () => string };
  }
}

const STYLES = ["listening", "practical", "grief", "loneliness", "stress"] as const;
const VOICES = ["warm_feminine", "calm_masculine", "young_adult", "mature"] as const;
const WARN_BEFORE_MS = 5 * 60_000;

function startErrorKey(code: string | undefined): MessageKey {
  switch (code) {
    case "country_unavailable":
      return "gate.countryUnavailable";
    case "budget_exhausted":
      return "chat.error.budget";
    case "voice_restricted":
    case "voice_disabled":
      return "voice.restricted";
    case "rate_limited":
      return "chat.error.rate";
    case "ai_sessions_disabled":
      return "chat.error.disabled";
    default:
      return "chat.error.generic";
  }
}

export function Conversation(props: {
  initialMode: Mode;
  countries: CountryOption[];
  defaultCountry: string;
  urgent: ResourceView[];
  offer: ResourceView[];
  minor: ResourceView[];
  simulated: boolean;
  voiceEnabled: boolean;
  /** Live speech-to-speech calls are switched on for this environment. */
  realtimeEnabled?: boolean;
  /** Home-page presentation: one large call button, everything else tucked away. */
  hero?: boolean;
}) {
  const { t, locale, brandName } = useI18n();
  const [mode, setMode] = useState<Mode>(props.initialMode);
  const [phase, setPhase] = useState<Phase>("gate");
  const [country, setCountry] = useState(props.defaultCountry);
  const [style, setStyle] = useState<(typeof STYLES)[number]>("listening");
  const [voice, setVoice] = useState<(typeof VOICES)[number]>("warm_feminine");
  const [speed, setSpeed] = useState(1);
  const [starting, setStarting] = useState(false);
  const [gateError, setGateError] = useState<MessageKey | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<Panel>("none");
  const [minor, setMinor] = useState(false);
  const [quickExitHint, setQuickExitHint] = useState(false);
  const [errorKey, setErrorKey] = useState<MessageKey | null>(null);
  const [warnMinutes, setWarnMinutes] = useState<number | null>(null);
  const [voiceState, setVoiceState] = useState<VoiceState>("idle");
  const [micError, setMicError] = useState<MessageKey | null>(null);
  const [callHelp, setCallHelp] = useState(false);
  const [speakerLoud, setSpeakerLoud] = useState(true);
  const [callSeconds, setCallSeconds] = useState(0);
  const ringRef = useRef<HTMLSpanElement | null>(null);

  const cred = useRef<string | null>(null);
  const context = useRef<string | null>(null);
  const epoch = useRef(0);
  const idleExpiresAt = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const capture = useRef<Capture | null>(null);
  const playback = useRef<VoiceOutput | null>(null);
  const live = useRef<RealtimeCall | null>(null);
  const lastSpoken = useRef("");
  const lastHeardRef = useRef("");
  const paused = useRef(false);
  const mutedRef = useRef(false);
  const speakingSince = useRef(0);
  const stats = useRef({ audioPlayed: 0, droppedStale: 0 });
  const logEnd = useRef<HTMLLIElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const voiceStateRef = useRef<VoiceState>("idle");
  const modeRef = useRef<Mode>(props.initialMode);
  const phaseRef = useRef<Phase>("gate");

  const setVS = useCallback((s: VoiceState) => {
    voiceStateRef.current = s;
    setVoiceState(s);
  }, []);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const authHeaders = useCallback((): Record<string, string> => ({ "x-session-credential": cred.current ?? "" }), []);

  const push = useCallback((role: Msg["role"], text: string): string => {
    const id = newId();
    setMessages((m) => [...m, { id, role, text }]);
    return id;
  }, []);
  const patch = useCallback((id: string, text: string) => setMessages((m) => m.map((x) => (x.id === id ? { ...x, text } : x))), []);

  // ----- teardown: used by end, expiry, quick exit and page hide -----
  const stopMedia = useCallback(() => {
    abort.current?.abort();
    abort.current = null;
    playback.current?.flush();
    capture.current?.stop();
    capture.current = null;
    live.current?.close();
    live.current = null;
  }, []);

  const wipe = useCallback(
    (next: Phase) => {
      stopMedia();
      const c = cred.current;
      cred.current = null;
      context.current = null;
      if (c) void fetch("/api/session/end", { method: "POST", headers: { "x-session-credential": c }, keepalive: true }).catch(() => undefined);
      setMessages([]);
      setDraft("");
      setPanel("none");
      setMinor(false);
      setCallHelp(false);
      lastSpoken.current = "";
      lastHeardRef.current = "";
      setWarnMinutes(null);
      setErrorKey(null);
      setVS("idle");
      setPhase(next);
    },
    [stopMedia, setVS],
  );

  useEffect(() => {
    const onExit = () => wipe("ended");
    const onHide = () => {
      // Tab closed or navigated away: end the session so the key is destroyed immediately.
      const c = cred.current;
      if (c) void fetch("/api/session/end", { method: "POST", headers: { "x-session-credential": c }, keepalive: true }).catch(() => undefined);
      stopMedia();
    };
    window.addEventListener("hfy:quick-exit", onExit);
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("hfy:quick-exit", onExit);
      window.removeEventListener("pagehide", onHide);
      onHide();
    };
  }, [wipe, stopMedia]);

  // Device lock / tab hidden: stop listening and speaking, keep the session.
  useEffect(() => {
    const onVis = () => {
      if (document.hidden && modeRef.current === "voice" && phaseRef.current === "active") {
        playback.current?.flush();
        capture.current?.setMuted(true);
        paused.current = true;
        setVS("paused");
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [setVS]);

  // Inactivity warning and expiry.
  useEffect(() => {
    if (phase !== "active") return;
    const timer = window.setInterval(() => {
      const left = idleExpiresAt.current - Date.now();
      if (left <= 0) wipe("expired");
      else if (left <= WARN_BEFORE_MS) setWarnMinutes(Math.max(1, Math.ceil(left / 60_000)));
      else setWarnMinutes(null);
    }, 5_000);
    return () => window.clearInterval(timer);
  }, [phase, wipe]);

  useEffect(() => {
    logEnd.current?.scrollIntoView({ block: "end" });
  }, [messages, busy]);

  const applyCommon = useCallback(
    (ev: Record<string, unknown>) => {
      if (ev.type === "safety") {
        setPanel(ev.panel as Panel);
        setMinor(Boolean(ev.minor));
        if (ev.quickExitHint) setQuickExitHint(true);
      } else if (ev.type === "context") {
        context.current = String(ev.context);
        if (typeof ev.idleExpiresAt === "number") idleExpiresAt.current = ev.idleExpiresAt;
      }
    },
    [],
  );

  const handleHttpFailure = useCallback(
    (status: number, code: string | undefined) => {
      if (status === 401) return wipe("expired");
      if (status === 429) return setErrorKey("chat.error.rate");
      if (code === "budget_exhausted") return setErrorKey("chat.error.budget");
      setErrorKey("chat.error.generic");
    },
    [wipe],
  );

  // ----- text turn -----
  const sendText = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text || busy || !cred.current) return;
      setErrorKey(null);
      setBusy(true);
      push("user", text);
      setDraft("");
      const ctrl = new AbortController();
      abort.current = ctrl;
      let aiId: string | null = null;
      let acc = "";
      try {
        const res = await fetch("/api/chat/turn", {
          method: "POST",
          headers: { "content-type": "application/json", ...authHeaders() },
          body: JSON.stringify({ text, context: context.current, turnId: newId() }),
          signal: ctrl.signal,
        });
        if (!res.ok) {
          const j = (await res.json().catch(() => ({}))) as { error?: { code?: string } };
          handleHttpFailure(res.status, j.error?.code);
          return;
        }
        await readNdjson(res, (ev) => {
          applyCommon(ev);
          if (ev.type === "delta") {
            acc += String(ev.text);
            if (!aiId) aiId = push("ai", acc);
            else patch(aiId, acc);
          } else if (ev.type === "final") {
            const finalText = String(ev.text ?? "");
            if (finalText) {
              if (!aiId) aiId = push("ai", finalText);
              else patch(aiId, finalText);
            }
          } else if (ev.type === "error") {
            setErrorKey("chat.error.generic");
          }
        });
      } catch {
        if (!ctrl.signal.aborted) setErrorKey(navigator.onLine ? "chat.error.generic" : "chat.error.network");
      } finally {
        setBusy(false);
        if (abort.current === ctrl) abort.current = null;
        inputRef.current?.focus();
      }
    },
    [applyCommon, authHeaders, busy, handleHttpFailure, patch, push],
  );

  // ----- voice turn -----
  const resumeListening = useCallback(() => {
    if (modeRef.current !== "voice" || phaseRef.current !== "active") return;
    if (paused.current) return setVS("paused");
    if (mutedRef.current) return setVS("muted");
    capture.current?.setAssistantSpeaking(false);
    setVS("listening");
  }, [setVS]);

  const interrupt = useCallback(
    async (reason: "barge_in" | "button" | "stop_word") => {
      const delay = speakingSince.current ? Math.round(performance.now() - speakingSince.current) : 0;
      abort.current?.abort();
      abort.current = null;
      playback.current?.flush();
      capture.current?.setAssistantSpeaking(false);
      if (reason !== "barge_in") capture.current?.discard();
      epoch.current += 1; // optimistic: anything still in flight is now stale
      playback.current?.setEpoch(epoch.current);
      try {
        const res = await fetch("/api/voice/interrupt", { method: "POST", headers: { ...authHeaders(), "x-interrupt-delay-ms": String(delay) } });
        if (res.ok) {
          const j = (await res.json()) as { epoch: number };
          epoch.current = j.epoch;
          playback.current?.setEpoch(j.epoch);
        }
      } catch {
        /* the next turn re-syncs the epoch */
      }
      setBusy(false);
      resumeListening();
    },
    [authHeaders, resumeListening],
  );

  const sendVoice = useCallback(
    async (blob: Blob, fakeTranscript?: string) => {
      if (!cred.current || paused.current) return;
      setErrorKey(null);
      setBusy(true);
      setVS("thinking");
      const myEpoch = epoch.current;
      const ctrl = new AbortController();
      abort.current = ctrl;
      const form = new FormData();
      form.set("audio", blob, "utterance");
      form.set("turnId", newId());
      form.set("epoch", String(myEpoch));
      if (context.current) form.set("context", context.current);
      if (fakeTranscript !== undefined) form.set("fakeTranscript", fakeTranscript);
      // Streamed audio starts sooner; ask for it only when this browser can actually play it.
      if (playback.current?.pcmReady) form.set("pcm", "1");
      // A call shows no transcript: what was heard and said is kept only for this turn, in memory.
      let spoken = "";
      lastSpoken.current = "";
      let attempt = 0;
      const run = async (): Promise<void> => {
        try {
          const res = await fetch("/api/voice/turn", { method: "POST", headers: authHeaders(), body: form, signal: ctrl.signal });
          if (res.status === 409) {
            const j = (await res.json().catch(() => ({}))) as { error?: { code?: string; epoch?: number } };
            if (j.error?.code === "stale_epoch" && typeof j.error.epoch === "number") {
              epoch.current = j.error.epoch;
              playback.current?.setEpoch(j.error.epoch);
            }
            return;
          }
          if (!res.ok) {
            const j = (await res.json().catch(() => ({}))) as { error?: { code?: string } };
            if (j.error?.code === "voice_disabled") {
              setMode("text");
              setErrorKey("voice.restricted");
              return;
            }
            handleHttpFailure(res.status, j.error?.code);
            return;
          }
          await readNdjson(res, (ev) => {
            // Stale packets from an interrupted turn are dropped, never shown or played.
            if (typeof ev.epoch === "number" && ev.epoch !== epoch.current) {
              stats.current.droppedStale += 1;
              return;
            }
            applyCommon(ev);
            if (ev.type === "transcript") {
              lastHeardRef.current = String(ev.text ?? "");
            } else if (ev.type === "audio") {
              const ok = playback.current?.enqueue(String(ev.data), String(ev.mime), Number(ev.epoch));
              if (ok) {
                stats.current.audioPlayed += 1;
                spoken += (spoken ? " " : "") + String(ev.text ?? "");
                lastSpoken.current = spoken;
              } else stats.current.droppedStale += 1;
            } else if (ev.type === "audio_chunk") {
              const ok = playback.current?.pushPcm(String(ev.data), Number(ev.rate), Number(ev.epoch));
              if (!ok) stats.current.droppedStale += 1;
              else if (typeof ev.text === "string") {
                // The first chunk of each sentence carries its text.
                stats.current.audioPlayed += 1;
                spoken += (spoken ? " " : "") + ev.text;
                lastSpoken.current = spoken;
              }
            } else if (ev.type === "final") {
              const finalText = String(ev.text ?? "");
              if (finalText) lastSpoken.current = finalText;
              if (ev.stop) playback.current?.flush();
            } else if (ev.type === "stt_failed" || ev.type === "error") {
              setErrorKey("chat.error.generic");
            }
          });
        } catch {
          if (ctrl.signal.aborted) return;
          // Network loss: one automatic retry, then offer text and help.
          if (attempt === 0) {
            attempt = 1;
            setVS("reconnecting");
            await new Promise((r) => setTimeout(r, 1200));
            if (!ctrl.signal.aborted) return run();
          }
          setVS("disconnected");
          setErrorKey(navigator.onLine ? "chat.error.generic" : "chat.error.network");
          void fetch("/api/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "disconnect", channel: "voice", language: locale }), keepalive: true }).catch(() => undefined);
        }
      };
      await run();
      setBusy(false);
      if (abort.current === ctrl) abort.current = null;
      if (voiceStateRef.current === "disconnected") return;
      if (!playback.current?.playing) resumeListening();
    },
    [applyCommon, authHeaders, handleHttpFailure, locale, resumeListening, setVS],
  );

  /** Creates the playback queue and unlocks audio. Must run synchronously inside the user's tap. */
  const primeAudio = useCallback(() => {
    if (!playback.current) {
      playback.current = new VoiceOutput((playing) => {
        if (playing) {
          speakingSince.current = performance.now();
          capture.current?.setAssistantSpeaking(true);
          setVS("speaking");
        } else {
          speakingSince.current = 0;
          if (voiceStateRef.current === "speaking") resumeListening();
        }
      });
    }
    playback.current.unlock();
  }, [resumeListening, setVS]);

  const startVoice = useCallback(async () => {
    setMicError(null);
    const toText = (key: MessageKey) => {
      // No microphone: the call screen closes and writing takes over, with the reason shown.
      setMicError(key);
      setVS("idle");
      setMode("text");
      modeRef.current = "text";
    };
    if (!props.voiceEnabled) return toText("voice.restricted");
    primeAudio();
    playback.current!.setEpoch(epoch.current);
    if (window.__hfyTestVoice === undefined && !voiceSupported()) return toText("voice.micUnsupported");
    // Live speech-to-speech call when this environment allows it; otherwise, or if it cannot connect,
    // the sentence-by-sentence voice path below takes over.
    if (props.realtimeEnabled && window.__hfyTestVoice === undefined && typeof RTCPeerConnection !== "undefined") {
      setVS("thinking");
      try {
        const res = await fetch("/api/voice/realtime-credential", { method: "POST", headers: authHeaders() });
        if (res.ok) {
          const credential = (await res.json()) as { clientSecret: string; endpoint: string; allowedPhones: string[]; fallbacks: Record<string, string> };
          live.current?.close();
          live.current = await startRealtimeCall({
            credential,
            audio: playback.current!.liveElement(),
            languageName: { he: "Hebrew", en: "English", ar: "Arabic", ru: "Russian" }[locale] ?? "Hebrew",
            authHeaders,
            onState: (s) => {
              if (modeRef.current !== "voice" || phaseRef.current !== "active") return;
              if (s === "ended") return;
              if (mutedRef.current && s === "listening") return setVS("muted");
              setVS(s === "connecting" ? "thinking" : s);
            },
            onDecision: (d) => {
              setPanel(d.panel);
              setMinor(d.minor);
              if (d.quickExitHint) setQuickExitHint(true);
            },
            onLevel: (rms) => {
              if (ringRef.current) ringRef.current.style.transform = `scale(${(1 + Math.min(0.5, rms * 6)).toFixed(3)})`;
            },
            onTranscript: (who, text) => {
              if (who === "caller") lastHeardRef.current = text;
              else lastSpoken.current = text;
            },
            onFailure: (reason) => {
              live.current = null;
              if (reason === "session") return wipe("expired");
              setVS("disconnected");
              setErrorKey("chat.error.generic");
            },
          });
          paused.current = false;
          mutedRef.current = false;
          return;
        }
      } catch {
        live.current = null;
        /* fall through to the sentence-by-sentence path */
      }
    }
    try {
      if (voiceSupported()) {
        capture.current?.stop();
        capture.current = await startCapture((e) => {
          if (e.type === "level") {
            // The ring around the name moves with the microphone, so it is visible that the call hears you.
            if (ringRef.current) ringRef.current.style.transform = `scale(${(1 + Math.min(0.5, e.rms * 6)).toFixed(3)})`;
          } else if (e.type === "utterance") {
            if (voiceStateRef.current === "listening" && !paused.current) void sendVoice(e.blob);
          } else if (e.type === "barge_in") {
            if (voiceStateRef.current === "speaking") void interrupt("barge_in");
          }
        });
      }
      paused.current = false;
      mutedRef.current = false;
      setVS("listening");
    } catch {
      // Permission denied or no device: text keeps working and help stays visible.
      toText("voice.micDenied");
    }
  }, [authHeaders, interrupt, locale, primeAudio, props.realtimeEnabled, props.voiceEnabled, sendVoice, setVS, wipe]);

  // Test seam for automated browser tests.
  useEffect(() => {
    if (typeof window === "undefined" || !("__hfyTestVoice" in window)) return;
    window.__hfyTestVoice = {
      say: (text: string) => void sendVoice(new Blob([], { type: "audio/webm" }), text),
      bargeIn: () => void interrupt("barge_in"),
      state: () => voiceStateRef.current,
      audioPlayed: () => stats.current.audioPlayed,
      droppedStale: () => stats.current.droppedStale,
      lastHeard: () => lastHeardRef.current,
      lastSpoken: () => lastSpoken.current,
    };
  }, [interrupt, sendVoice]);

  const switchMode = useCallback(
    (next: Mode) => {
      abort.current?.abort();
      playback.current?.flush();
      if (next === "text") {
        capture.current?.stop();
        capture.current = null;
        live.current?.close();
        live.current = null;
        setVS("idle");
      }
      setBusy(false);
      setMode(next);
      modeRef.current = next;
      // The tap that switches to voice is the gesture that grants the microphone.
      if (next === "voice") void startVoice();
    },
    [setVS, startVoice],
  );

  const start = useCallback(async (startMode: Mode = mode) => {
    setGateError(null);
    if (country === "ZZ") return setGateError("gate.countryUnavailable");
    if (startMode === "voice") primeAudio();
    if (startMode !== mode) {
      setMode(startMode);
      modeRef.current = startMode;
    }
    setStarting(true);
    try {
      const res = await fetch("/api/session/start", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ channel: startMode, locale, country, style, voice, speed, adultConfirmed: true, disclosureAccepted: true }),
      });
      const j = (await res.json().catch(() => ({}))) as { credential?: string; context?: string; epoch?: number; idleExpiresAt?: number; error?: { code?: string } };
      if (!res.ok || !j.credential) {
        if ((j.error?.code === "voice_restricted" || j.error?.code === "voice_disabled") && startMode === "voice") setMode("text");
        return setGateError(startErrorKey(j.error?.code));
      }
      cred.current = j.credential;
      context.current = j.context ?? null;
      epoch.current = j.epoch ?? 0;
      idleExpiresAt.current = j.idleExpiresAt ?? Date.now() + 30 * 60_000;
      setMessages([{ id: newId(), role: "ai", text: t("chat.welcome") }]);
      setPhase("active");
      phaseRef.current = "active";
      try {
        document.cookie = `hfy_country=${country}; Path=/; Max-Age=31536000; SameSite=Lax`;
      } catch {
        /* cookies unavailable: fine */
      }
      // One tap starts the call: the microphone request follows immediately.
      if (startMode === "voice") void startVoice();
    } catch {
      setGateError(navigator.onLine ? "chat.error.generic" : "chat.error.network");
    } finally {
      setStarting(false);
    }
  }, [country, mode, locale, style, voice, speed, t, primeAudio, startVoice]);

  const extend = useCallback(async () => {
    try {
      const res = await fetch("/api/session/extend", { method: "POST", headers: authHeaders() });
      if (res.ok) {
        const j = (await res.json()) as { idleExpiresAt: number };
        idleExpiresAt.current = j.idleExpiresAt;
        setWarnMinutes(null);
      } else if (res.status === 401) wipe("expired");
    } catch {
      /* keep the warning visible */
    }
  }, [authHeaders, wipe]);

  // Call clock, like a phone: counts while a call is on screen.
  useEffect(() => {
    if (phase !== "active" || mode !== "voice") return;
    const startedAt = Date.now();
    const id = window.setInterval(() => setCallSeconds(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => {
      window.clearInterval(id);
      setCallSeconds(0);
    };
  }, [phase, mode]);

  /** The red button: ends the call, wipes it, and returns to the site's home. */
  const hangUp = () => {
    wipe("ended");
    if (props.hero) setPhase("gate");
    else window.location.assign("/");
  };

  const helpClick = () => void fetch("/api/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "help_click", country, language: locale, channel: mode }), keepalive: true }).catch(() => undefined);

  // ----- render -----
  // In a call the person can open the help list themselves; a safety state opens it without asking.
  const shownPanel: Panel = panel !== "none" ? panel : callHelp && mode === "voice" ? "offer" : "none";
  const helpPanel =
    (minor && mode !== "voice") || shownPanel !== "none" ? (
      <section className={`card ${shownPanel === "urgent" ? "card--urgent" : "card--sage"}`} aria-labelledby="help-panel-title" data-testid="help-panel" data-panel={minor && shownPanel !== "urgent" ? "minor" : shownPanel}>
        <h2 id="help-panel-title">{shownPanel === "urgent" ? t("panel.urgent.title") : minor ? t("panel.minor.title") : t("panel.offer.title")}</h2>
        <p>{shownPanel === "urgent" ? t("panel.urgent.body") : minor ? t("panel.minor.body") : t("panel.offer.body")}</p>
        <ul style={{ listStyle: "none", padding: 0, margin: 0 }} className="stack">
          {(shownPanel === "urgent" ? props.urgent : minor ? props.minor : props.offer).map((r) => (
            <li key={r.id} className="row">
              <span>
                <strong>{r.name}</strong>
                {r.phone ? (
                  <>
                    {" "}
                    <span className="res__phone" style={{ fontSize: "1.2rem" }}>
                      {r.phone}
                    </span>
                  </>
                ) : null}
              </span>
              {r.telHref ? (
                <a className="btn btn--small btn--primary" href={r.telHref} onClick={helpClick} aria-label={t("panel.call", { number: r.phone ?? "" })} data-help-link="tel">
                  {t("help.call")}
                </a>
              ) : r.channels[0]?.url ? (
                <a className="btn btn--small" href={r.channels[0].url} rel="noopener noreferrer external" onClick={helpClick}>
                  {r.channels[0].label}
                </a>
              ) : null}
            </li>
          ))}
        </ul>
        <p className="muted" style={{ marginBlock: "0.6rem 0" }}>
          {t("panel.callNote")}{" "}
          <Link href={`/help?country=${country}`} onClick={helpClick}>
            {t("panel.allHelp")}
          </Link>
        </p>
      </section>
    ) : null;

  if (phase === "ended" || phase === "expired") {
    return (
      <div className="stack" data-testid="conversation-closed">
        <div className="notice" role="status">
          {phase === "ended" ? t("chat.endConfirm") : t("chat.expired")}
        </div>
        <div className="row">
          <button className="btn btn--primary" type="button" onClick={() => setPhase("gate")}>
            {t("chat.newChat")}
          </button>
          <Link className="btn btn--urgent" href="/help">
            {t("nav.help")}
          </Link>
        </div>
      </div>
    );
  }

  if (phase === "gate") {
    const voiceGate = mode === "voice" && props.voiceEnabled;
    return (
      <div className={`gate ${props.hero ? "gate--hero" : ""}`} data-testid="gate">
        {voiceGate ? (
          <button className="call-btn" type="button" onClick={() => void start("voice")} disabled={starting} data-testid="gate-start">
            <svg aria-hidden="true" viewBox="0 0 24 24" width="48" height="48">
              <path fill="currentColor" d="M12 15a3.5 3.5 0 0 0 3.5-3.5v-5a3.5 3.5 0 0 0-7 0v5A3.5 3.5 0 0 0 12 15Zm6-3.5a1 1 0 1 1 2 0 8 8 0 0 1-7 7.94V21h2a1 1 0 1 1 0 2H9a1 1 0 1 1 0-2h2v-1.56a8 8 0 0 1-7-7.94 1 1 0 1 1 2 0 6 6 0 0 0 12 0Z" />
            </svg>
            <span>{t("gate.startVoice")}</span>
          </button>
        ) : (
          <button className="btn btn--primary btn--xl" type="button" onClick={() => void start("text")} disabled={starting} data-testid="gate-start">
            {t("gate.start")}
          </button>
        )}
        {gateError ? (
          <div className="notice notice--warn" role="alert" data-testid="gate-error">
            {t(gateError)} <Link href={`/help?country=${country}`}>{t("nav.help")}</Link>
          </div>
        ) : null}
        <p className="gate__disclosure" data-testid="gate-disclosure">
          <strong>{t("gate.disclosure")}</strong>
        </p>
        <p className="muted">
          {t("gate.clickConsent")} {voiceGate ? t("gate.micNote") : ""}
        </p>
        {props.hero ? (
          <div className="gate__secondary">
            <Link className="btn btn--xl" href="/chat" data-testid="home-write">
              {t("home.write")}
            </Link>
            <Link className="btn btn--urgent btn--xl" href="/help" data-testid="home-help">
              {t("home.helpNow")}
            </Link>
          </div>
        ) : null}
        {props.hero ? (
          <div className="gift" data-testid="home-gift">
            <span className="gift__heart">
              <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false"><path d="M12 21.2c-.3 0-.6-.1-.8-.3C8.300 18.500 2 13.800 2 8.600 2 5.500 4.400 3.200 7.300 3.200c1.900 0 3.600 1 4.700 2.500 1.100-1.500 2.800-2.500 4.700-2.500 2.900 0 5.300 2.300 5.300 5.400 0 5.200-6.300 9.900-9.200 12.300-.200.200-.500.300-.800.300Z" fill="currentColor" /></svg>
            </span>
            <strong>{t("home.gift.title")}</strong>
            <span>{t("home.gift.body")}</span>
          </div>
        ) : null}
        <details className="gate__more">
          <summary>{t("gate.moreOptions")}</summary>
          <div className="stack" style={{ paddingBlockStart: "0.8rem" }}>
            <p>{props.simulated ? t("gate.processingSimulated") : t("gate.processing")}</p>
            <p className="muted">
              {t("gate.noSecrets")} <Link href="/privacy">{t("gate.privacyLink")}</Link>
            </p>
            <div className="field">
              <label htmlFor="gate-country">{t("gate.country")}</label>
              <select id="gate-country" value={country} onChange={(e) => setCountry(e.target.value)} data-testid="gate-country">
                {props.countries.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
                <option value="ZZ">{t("gate.countryOther")}</option>
              </select>
              <p className="muted">{t("gate.countryHint")}</p>
            </div>
            <div className="field">
              <label htmlFor="gate-style">{t("gate.style")}</label>
              <select id="gate-style" value={style} onChange={(e) => setStyle(e.target.value as (typeof STYLES)[number])}>
                {STYLES.map((s) => (
                  <option key={s} value={s}>
                    {t(`style.${s}` as MessageKey)}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="gate-voice">{t("voice.voice")}</label>
              <select id="gate-voice" value={voice} onChange={(e) => setVoice(e.target.value as (typeof VOICES)[number])}>
                {VOICES.map((v) => (
                  <option key={v} value={v}>
                    {t(`voice.v.${v}` as MessageKey)}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="gate-speed">
                {t("voice.speed")}: <span className="num">{speed.toFixed(1)}×</span>
              </label>
              <input id="gate-speed" type="range" min={0.7} max={1.5} step={0.1} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} style={{ width: "100%", minHeight: "3rem" }} />
            </div>
            {props.simulated ? <p className="muted">{t("voice.simulatedAudio")}</p> : null}
            <p className="muted">
              {t("gate.under18")} <Link href="/help#under-18">{t("gate.under18Link")}</Link>
            </p>
          </div>
        </details>
        {!props.hero ? (
          <div className="gate__secondary">
            {voiceGate ? (
              <button className="btn btn--xl" type="button" onClick={() => void start("text")} disabled={starting} data-testid="gate-start-text">
                {t("home.write")}
              </button>
            ) : props.voiceEnabled ? (
              <button className="btn btn--xl" type="button" onClick={() => void start("voice")} disabled={starting} data-testid="gate-start-voice">
                {t("gate.startVoice")}
              </button>
            ) : null}
            <Link className="btn btn--urgent btn--xl" href="/help">
              {t("home.helpNow")}
            </Link>
          </div>
        ) : null}
      </div>
    );
  }

  const log = (
    <ol className="conv-log" aria-label={t("chat.log")} aria-live="polite" aria-relevant="additions text" data-testid="conversation-log">
      {messages.map((m) => (
        <li key={m.id} className={`msg msg--${m.role}`} data-role={m.role}>
          <span className="msg__who">{m.role === "user" ? t("chat.you") : t("chat.ai")}</span>
          {m.text}
        </li>
      ))}
      {busy && mode === "text" ? (
        <li className="msg msg--ai" aria-label={t("chat.thinking")}>
          <span className="dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </li>
      ) : null}
      <li ref={logEnd} aria-hidden="true" style={{ height: 1 }} />
    </ol>
  );

  if (mode === "voice") {
    const toggleMute = () => {
      mutedRef.current = !mutedRef.current;
      capture.current?.setMuted(mutedRef.current);
      live.current?.setMuted(mutedRef.current);
      if (mutedRef.current) setVS("muted");
      else resumeListening();
    };
    return (
      <div className="call" data-testid="conversation" data-mode="voice" data-state={voiceState}>
        <div className="call__top">
          <button className="call__chip call__chip--help" type="button" aria-expanded={shownPanel !== "none"} onClick={() => setCallHelp((v) => !v)} data-testid="call-help">
            {t("nav.help")}
          </button>
          <button className="call__chip" type="button" onClick={() => switchMode("text")} data-testid="switch-text">
            {t("voice.toText")}
          </button>
        </div>
        <div className="call__center">
          <button className="call__avatar" type="button" onClick={() => (live.current ? live.current.interrupt() : void interrupt("button"))} disabled={voiceState !== "speaking" && voiceState !== "thinking"} aria-label={t("voice.interrupt")} data-state={voiceState} data-testid="voice-interrupt">
            <span className="call__ring" ref={ringRef} aria-hidden="true" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/icon.svg" alt="" width={72} height={72} />
          </button>
          <div className="call__name" data-testid="call-name">
            {brandName}
          </div>
          <div className="call__status" role="status" aria-live="polite" data-testid="voice-state" data-state={voiceState}>
            {t(`voice.state.${voiceState}` as MessageKey)}
          </div>
          <div className="call__timer num" aria-hidden="true">
            {String(Math.floor(callSeconds / 60)).padStart(2, "0")}:{String(callSeconds % 60).padStart(2, "0")}
          </div>
          {voiceState === "disconnected" ? (
            <button className="call__chip" type="button" onClick={() => void startVoice()}>
              {t("chat.retry")}
            </button>
          ) : null}
        </div>
        <div className="call__notices">
          {warnMinutes !== null ? (
            <div className="notice" role="alert" data-testid="expiry-warning">
              {t("chat.expiryWarning", { minutes: warnMinutes })}{" "}
              <button className="btn btn--small" type="button" onClick={() => void extend()}>
                {t("chat.stay")}
              </button>
            </div>
          ) : null}
          {quickExitHint ? <div className="notice">{t("chat.quickExitHint")}</div> : null}
          {errorKey ? (
            <div className="notice notice--warn" role="alert" data-testid="conversation-error">
              {t(errorKey)}
            </div>
          ) : null}
          {helpPanel}
        </div>
        <div className="call__bottom">
          <div className="call__action">
            <button className="call__round" type="button" aria-pressed={voiceState === "muted"} aria-label={voiceState === "muted" ? t("voice.unmute") : t("voice.mute")} onClick={toggleMute} data-testid="call-mute">
              <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false">
                <path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V22h2v-3.08A7 7 0 0 0 19 12h-2Z" fill="currentColor" />
                {voiceState === "muted" ? <path d="M4 4 20 20" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /> : null}
              </svg>
            </button>
            <span aria-hidden="true">{t("call.mute")}</span>
          </div>
          <div className="call__action">
            <button className="call__hangup" type="button" aria-label={t("voice.end")} onClick={hangUp} data-testid="call-hangup">
              <svg viewBox="0 0 24 24" width="38" height="38" aria-hidden="true" focusable="false">
                <path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85a1 1 0 0 1-1.4-.02L.3 13.07a1 1 0 0 1 0-1.41C3.34 8.78 7.46 7 12 7s8.66 1.78 11.7 4.66a1 1 0 0 1 0 1.41l-2.48 2.48a1 1 0 0 1-1.4.02 11.4 11.4 0 0 0-2.67-1.85 1 1 0 0 1-.56-.9v-3.1A15 15 0 0 0 12 9Z" fill="currentColor" />
              </svg>
            </button>
            <span aria-hidden="true">{t("call.hangup")}</span>
          </div>
          <div className="call__action">
            <button
              className="call__round"
              type="button"
              aria-pressed={speakerLoud}
              aria-label={t("call.speaker")}
              onClick={() => {
                const next = !speakerLoud;
                setSpeakerLoud(next);
                playback.current?.setVolume(next ? 1 : 0.35);
              }}
              data-testid="call-speaker"
            >
              <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false">
                <path d="M3 10v4h4l5 4V6L7 10H3Z" fill="currentColor" />
                <path d="M15.5 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>
            <span aria-hidden="true">{t("call.speaker")}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="conv" data-testid="conversation" data-mode={mode}>
      <p className="muted">{t("chat.volatile")}</p>
      {warnMinutes !== null ? (
        <div className="notice" role="alert" data-testid="expiry-warning">
          {t("chat.expiryWarning", { minutes: warnMinutes })}{" "}
          <button className="btn btn--small" type="button" onClick={() => void extend()}>
            {t("chat.stay")}
          </button>
        </div>
      ) : null}
      {quickExitHint ? <div className="notice">{t("chat.quickExitHint")}</div> : null}

      {micError ? (
        <div className="notice notice--warn" role="alert" data-testid="mic-error">
          {t(micError)}
        </div>
      ) : null}

      {log}
      {helpPanel}
      {errorKey ? (
        <div className="notice notice--warn" role="alert" data-testid="conversation-error">
          {t(errorKey)}{" "}
          <Link href={`/help?country=${country}`}>{t("nav.help")}</Link>
        </div>
      ) : null}

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          void sendText(draft);
        }}
      >
        <label htmlFor="composer-input" className="sr-only">
          {t("chat.inputLabel")}
        </label>
        <textarea
          id="composer-input"
          ref={inputRef}
          rows={1}
          value={draft}
          maxLength={2000}
          placeholder={t("chat.placeholder")}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => window.setTimeout(() => e.target.scrollIntoView({ block: "nearest" }), 250)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void sendText(draft);
            }
          }}
          autoComplete="off"
          data-testid="composer-input"
        />
        <button className="btn btn--primary" type="submit" disabled={busy || draft.trim() === ""} data-testid="composer-send">
          {t("chat.send")}
        </button>
      </form>

      <div className="conv-tools">
        {props.voiceEnabled ? (
          <button className="btn btn--small" type="button" onClick={() => switchMode("voice")} data-testid="switch-voice">
            {t("chat.switchToVoice")}
          </button>
        ) : null}
        <button className="btn btn--small btn--quiet" type="button" onClick={() => wipe("ended")} data-testid="end-conversation">
          {t("chat.end")}
        </button>
      </div>
    </div>
  );
}
