"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { MessageKey } from "@/i18n";
import type { ResourceView } from "@/resources/view";
import { PlaybackQueue, newId, readNdjson, startCapture, voiceSupported, type Capture } from "@/voice/client";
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
    __hfyTestVoice?: { say: (text: string) => void; bargeIn: () => void; state: () => string; audioPlayed: () => number; droppedStale: () => number };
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
  /** Home-page presentation: one large call button, everything else tucked away. */
  hero?: boolean;
}) {
  const { t, locale } = useI18n();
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
  const [micLabel, setMicLabel] = useState("");
  const [lastHeard, setLastHeard] = useState("");

  const cred = useRef<string | null>(null);
  const context = useRef<string | null>(null);
  const epoch = useRef(0);
  const idleExpiresAt = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const capture = useRef<Capture | null>(null);
  const playback = useRef<PlaybackQueue | null>(null);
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

  const authHeaders = useCallback((): Record<string, string> => ({ authorization: `Bearer ${cred.current ?? ""}` }), []);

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
  }, []);

  const wipe = useCallback(
    (next: Phase) => {
      stopMedia();
      const c = cred.current;
      cred.current = null;
      context.current = null;
      if (c) void fetch("/api/session/end", { method: "POST", headers: { authorization: `Bearer ${c}` }, keepalive: true }).catch(() => undefined);
      setMessages([]);
      setDraft("");
      setPanel("none");
      setMinor(false);
      setLastHeard("");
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
      if (c) void fetch("/api/session/end", { method: "POST", headers: { authorization: `Bearer ${c}` }, keepalive: true }).catch(() => undefined);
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
      let aiId: string | null = null;
      let spoken = "";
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
              const heard = String(ev.text ?? "");
              setLastHeard(heard);
              if (heard) push("user", heard);
            } else if (ev.type === "audio") {
              const ok = playback.current?.enqueue(String(ev.data), String(ev.mime), Number(ev.epoch));
              if (ok) {
                stats.current.audioPlayed += 1;
                spoken += (spoken ? " " : "") + String(ev.text ?? "");
                if (!aiId) aiId = push("ai", spoken);
                else patch(aiId, spoken);
              } else stats.current.droppedStale += 1;
            } else if (ev.type === "final") {
              const finalText = String(ev.text ?? "");
              if (finalText) {
                if (!aiId) aiId = push("ai", finalText);
                else patch(aiId, finalText);
              }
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
    [applyCommon, authHeaders, handleHttpFailure, locale, patch, push, resumeListening, setVS],
  );

  /** Creates the playback queue and unlocks audio. Must run synchronously inside the user's tap. */
  const primeAudio = useCallback(() => {
    if (!playback.current) {
      playback.current = new PlaybackQueue((playing) => {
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
    if (!props.voiceEnabled) return setMicError("voice.restricted");
    primeAudio();
    playback.current!.setEpoch(epoch.current);
    if (window.__hfyTestVoice === undefined && !voiceSupported()) return setMicError("voice.micUnsupported");
    try {
      if (voiceSupported()) {
        capture.current?.stop();
        capture.current = await startCapture((e) => {
          if (e.type === "utterance") {
            if (voiceStateRef.current === "listening" && !paused.current) void sendVoice(e.blob);
          } else if (e.type === "barge_in") {
            if (voiceStateRef.current === "speaking") void interrupt("barge_in");
          }
        });
        setMicLabel(capture.current.deviceLabel());
      }
      paused.current = false;
      mutedRef.current = false;
      setVS("listening");
    } catch {
      // Permission denied or no device: text keeps working and help stays visible.
      setMicError("voice.micDenied");
      setVS("idle");
    }
  }, [interrupt, primeAudio, props.voiceEnabled, sendVoice, setVS]);

  // Test seam for automated browser tests.
  useEffect(() => {
    if (typeof window === "undefined" || !("__hfyTestVoice" in window)) return;
    window.__hfyTestVoice = {
      say: (text: string) => void sendVoice(new Blob([], { type: "audio/webm" }), text),
      bargeIn: () => void interrupt("barge_in"),
      state: () => voiceStateRef.current,
      audioPlayed: () => stats.current.audioPlayed,
      droppedStale: () => stats.current.droppedStale,
    };
  }, [interrupt, sendVoice]);

  const switchMode = useCallback(
    (next: Mode) => {
      abort.current?.abort();
      playback.current?.flush();
      if (next === "text") {
        capture.current?.stop();
        capture.current = null;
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

  const helpClick = () => void fetch("/api/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "help_click", country, language: locale, channel: mode }), keepalive: true }).catch(() => undefined);

  // ----- render -----
  const helpPanel =
    minor || panel !== "none" ? (
      <section className={`card ${panel === "urgent" ? "card--urgent" : "card--sage"}`} aria-labelledby="help-panel-title" data-testid="help-panel" data-panel={minor && panel !== "urgent" ? "minor" : panel}>
        <h2 id="help-panel-title">{panel === "urgent" ? t("panel.urgent.title") : minor ? t("panel.minor.title") : t("panel.offer.title")}</h2>
        <p>{panel === "urgent" ? t("panel.urgent.body") : minor ? t("panel.minor.body") : t("panel.offer.body")}</p>
        <ul style={{ listStyle: "none", padding: 0, margin: 0 }} className="stack">
          {(panel === "urgent" ? props.urgent : minor ? props.minor : props.offer).map((r) => (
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

      {mode === "voice" ? (
        <section className="voice-stage" aria-label={t("voice.title")}>
          <div className="orb" data-state={voiceState} aria-hidden="true" />
          <div className="voice-status" role="status" aria-live="polite" data-testid="voice-state" data-state={voiceState}>
            {t(`voice.state.${voiceState}` as MessageKey)}
          </div>
          {voiceState === "idle" ? (
            <>
              <p className="muted">{t("voice.micWhy")}</p>
              <button className="btn btn--primary" type="button" onClick={() => void startVoice()} data-testid="voice-start">
                {t("voice.start")}
              </button>
            </>
          ) : (
            <p className="muted">{t("voice.sayStop")}</p>
          )}
          {micError ? (
            <div className="notice notice--warn" role="alert" data-testid="mic-error">
              {t(micError)}
            </div>
          ) : null}
          {micLabel ? (
            <p className="muted">
              {t("voice.device")}: {micLabel}
            </p>
          ) : null}
          {voiceState !== "idle" ? (
            <div className="voice-controls">
              <button className="btn" type="button" onClick={() => void interrupt("button")} disabled={voiceState !== "speaking" && voiceState !== "thinking"} data-testid="voice-interrupt">
                {t("voice.interrupt")}
              </button>
              <button
                className="btn"
                type="button"
                aria-pressed={voiceState === "muted"}
                onClick={() => {
                  mutedRef.current = !mutedRef.current;
                  capture.current?.setMuted(mutedRef.current);
                  if (mutedRef.current) setVS("muted");
                  else resumeListening();
                }}
              >
                {voiceState === "muted" ? t("voice.unmute") : t("voice.mute")}
              </button>
              <button
                className="btn"
                type="button"
                aria-pressed={voiceState === "paused"}
                onClick={() => {
                  paused.current = !paused.current;
                  if (paused.current) {
                    abort.current?.abort();
                    playback.current?.flush();
                    capture.current?.setMuted(true);
                    setVS("paused");
                  } else {
                    capture.current?.setMuted(mutedRef.current);
                    resumeListening();
                  }
                }}
              >
                {voiceState === "paused" ? t("voice.resume") : t("voice.pause")}
              </button>
              {voiceState === "listening" ? (
                <button className="btn" type="button" onClick={() => capture.current?.flush()}>
                  {t("chat.send")}
                </button>
              ) : null}
              {voiceState === "disconnected" ? (
                <button className="btn" type="button" onClick={() => void startVoice()}>
                  {t("chat.retry")}
                </button>
              ) : null}
            </div>
          ) : null}
          {lastHeard ? (
            <p className="muted" data-testid="voice-heard">
              {t("voice.heard")}: {lastHeard}
            </p>
          ) : null}
        </section>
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
          {mode === "voice" ? t("voice.typeInstead") : t("chat.inputLabel")}
        </label>
        <textarea
          id="composer-input"
          ref={inputRef}
          rows={1}
          value={draft}
          maxLength={2000}
          placeholder={mode === "voice" ? t("voice.typeInstead") : t("chat.placeholder")}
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
        {mode === "text" ? (
          props.voiceEnabled ? (
            <button className="btn btn--small" type="button" onClick={() => switchMode("voice")} data-testid="switch-voice">
              {t("chat.switchToVoice")}
            </button>
          ) : null
        ) : (
          <button className="btn btn--small" type="button" onClick={() => switchMode("text")} data-testid="switch-text">
            {t("chat.switchToText")}
          </button>
        )}
        <button className="btn btn--small btn--quiet" type="button" onClick={() => wipe("ended")} data-testid="end-conversation">
          {t("chat.end")}
        </button>
      </div>
    </div>
  );
}
