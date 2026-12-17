"use client";

import { useEffect, useState } from "react";
import type { Locale, MessageKey } from "@/i18n";
import { useI18n } from "./I18nProvider";

const setPref = (name: string, value: string) => {
  document.cookie = `${name}=${value}; Path=/; Max-Age=31536000; SameSite=Lax`;
};

interface Props {
  locales: { code: Locale; name: string }[];
  theme: string;
  text: string;
  motion: string;
  country: string;
  discreet: boolean;
  countries: { code: string; name: string }[];
}

export function SettingsClient(props: Props) {
  const { t, locale } = useI18n();
  const [theme, setTheme] = useState(props.theme);
  const [text, setText] = useState(props.text);
  const [motion, setMotion] = useState(props.motion);
  const [discreet, setDiscreet] = useState(props.discreet);
  const [saved, setSaved] = useState(false);
  const [account, setAccount] = useState<{ createdAt: string } | null | undefined>(undefined);
  const [recovery, setRecovery] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [message, setMessage] = useState<MessageKey | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [voice, setVoice] = useState("warm_feminine");

  useEffect(() => {
    void fetch("/api/account")
      .then((r) => r.json())
      .then((j: { account: { createdAt: string } | null }) => setAccount(j.account))
      .catch(() => setAccount(null));
  }, []);

  const apply = (next: { theme?: string; text?: string; motion?: string }) => {
    const root = document.documentElement;
    if (next.theme !== undefined) {
      setTheme(next.theme);
      setPref("hfy_theme", next.theme);
      if (next.theme === "auto") root.removeAttribute("data-theme");
      else root.setAttribute("data-theme", next.theme);
    }
    if (next.text !== undefined) {
      setText(next.text);
      setPref("hfy_text", next.text);
      root.setAttribute("data-text", next.text);
    }
    if (next.motion !== undefined) {
      setMotion(next.motion);
      setPref("hfy_motion", next.motion);
      if (next.motion === "reduce") root.setAttribute("data-motion", "reduce");
      else root.removeAttribute("data-motion");
    }
    setSaved(true);
  };

  const createAccount = async () => {
    setMessage(null);
    const res = await fetch("/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ locale, country: props.country, explicit: true }) });
    if (res.ok) {
      const j = (await res.json()) as { recoveryCode: string; createdAt: string };
      setRecovery(j.recoveryCode);
      setAccount({ createdAt: j.createdAt });
    } else setMessage("chat.error.generic");
  };
  const login = async () => {
    setMessage(null);
    const res = await fetch("/api/account/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ recoveryCode: code }) });
    if (res.ok) {
      setCode("");
      const j = (await (await fetch("/api/account")).json()) as { account: { createdAt: string } | null };
      setAccount(j.account);
    } else setMessage(res.status === 429 ? "chat.error.rate" : "settings.loginFailed");
  };
  const logout = async () => {
    await fetch("/api/account/logout", { method: "POST" });
    setAccount(null);
    setRecovery(null);
  };
  const remove = async () => {
    if (!window.confirm(t("settings.deleteConfirm"))) return;
    const res = await fetch("/api/account", { method: "DELETE" });
    if (res.ok) {
      setAccount(null);
      setRecovery(null);
      setMessage("settings.deleted");
    }
  };
  const preview = async () => {
    setPreviewing(true);
    try {
      const res = await fetch("/api/voice/preview", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ voice, locale, speed: 1 }) });
      if (res.ok) {
        const url = URL.createObjectURL(await res.blob());
        const audio = new Audio(url);
        audio.onended = () => URL.revokeObjectURL(url);
        await audio.play();
      }
    } catch {
      /* preview is optional */
    } finally {
      setPreviewing(false);
    }
  };

  return (
    <div className="stack">
      <fieldset>
        <legend>{t("settings.language")}</legend>
        <div className="row">
          {props.locales.map((l) => (
            <button
              key={l.code}
              type="button"
              className={`btn btn--small ${l.code === locale ? "btn--primary" : ""}`}
              aria-pressed={l.code === locale}
              lang={l.code}
              onClick={() => {
                setPref("hfy_locale", l.code);
                window.location.reload();
              }}
              data-testid={`lang-${l.code}`}
            >
              {l.name}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>{t("settings.theme")}</legend>
        <div className="row" role="radiogroup" aria-label={t("settings.theme")}>
          {(["auto", "light", "dark", "contrast"] as const).map((v) => (
            <button key={v} type="button" role="radio" aria-checked={theme === v} className={`btn btn--small ${theme === v ? "btn--primary" : ""}`} onClick={() => apply({ theme: v })} data-testid={`theme-${v}`}>
              {t(`settings.theme.${v}` as MessageKey)}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>{t("settings.textSize")}</legend>
        <div className="row" role="radiogroup" aria-label={t("settings.textSize")}>
          {(["normal", "large", "xlarge"] as const).map((v) => (
            <button key={v} type="button" role="radio" aria-checked={text === v} className={`btn btn--small ${text === v ? "btn--primary" : ""}`} onClick={() => apply({ text: v })}>
              {t(`settings.textSize.${v}` as MessageKey)}
            </button>
          ))}
        </div>
        <label className="check">
          <input type="checkbox" checked={motion === "reduce"} onChange={(e) => apply({ motion: e.target.checked ? "reduce" : "auto" })} />
          <span>
            {t("settings.motion")}
            <br />
            <span className="muted">{t("settings.motionHint")}</span>
          </span>
        </label>
      </fieldset>

      <fieldset>
        <legend>{t("settings.discreet")}</legend>
        <label className="check">
          <input
            type="checkbox"
            checked={discreet}
            onChange={(e) => {
              setDiscreet(e.target.checked);
              setPref("hfy_discreet", e.target.checked ? "1" : "0");
              setSaved(true);
            }}
            data-testid="settings-discreet"
          />
          <span>
            {t("settings.discreetLabel")}
            <br />
            <span className="muted">{t("settings.discreetHint")}</span>
          </span>
        </label>
      </fieldset>

      <fieldset>
        <legend>{t("settings.country")}</legend>
        <label htmlFor="set-country" className="sr-only">
          {t("settings.country")}
        </label>
        <select
          id="set-country"
          defaultValue={props.country}
          onChange={(e) => {
            setPref("hfy_country", e.target.value);
            setSaved(true);
          }}
        >
          {props.countries.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
          <option value="ZZ">{t("gate.countryOther")}</option>
        </select>
        <p className="muted">{t("gate.countryHint")}</p>
      </fieldset>

      <fieldset>
        <legend>{t("settings.voiceSection")}</legend>
        <label htmlFor="set-voice">{t("voice.voice")}</label>
        <div className="row">
          <select id="set-voice" value={voice} onChange={(e) => setVoice(e.target.value)} style={{ flex: "1 1 10rem" }}>
            {(["warm_feminine", "calm_masculine", "young_adult", "mature"] as const).map((v) => (
              <option key={v} value={v}>
                {t(`voice.v.${v}` as MessageKey)}
              </option>
            ))}
          </select>
          <button type="button" className="btn btn--small" onClick={() => void preview()} disabled={previewing}>
            {t("voice.preview")}
          </button>
        </div>
      </fieldset>

      <p role="status" aria-live="polite" className="muted">
        {saved ? t("settings.saved") : ""}
      </p>

      <section className="card" aria-labelledby="acct">
        <h2 id="acct">{t("settings.account")}</h2>
        <p className="muted">{t("settings.accountWhy")}</p>
        {recovery ? (
          <div className="notice notice--warn" data-testid="recovery-box">
            <strong>{t("settings.recoveryCode")}</strong>
            <p className="num" style={{ fontSize: "1.2rem", fontWeight: 700 }} data-testid="recovery-code">
              {recovery}
            </p>
            <p>{t("settings.recoveryWarn")}</p>
            <button type="button" className="btn btn--small" onClick={() => void navigator.clipboard.writeText(recovery).catch(() => undefined)}>
              {t("settings.copy")}
            </button>
          </div>
        ) : null}
        {account === undefined ? (
          <p>{t("common.loading")}</p>
        ) : account ? (
          <div className="stack" data-testid="account-signed-in">
            <p>
              <span className="badge badge--ok">{t("settings.loggedIn")}</span>
            </p>
            <div className="row">
              <a className="btn btn--small" href="/memory">
                {t("nav.memory")}
              </a>
              <a className="btn btn--small" href="/contacts">
                {t("nav.contacts")}
              </a>
              <a className="btn btn--small" href="/api/account/export" data-testid="account-export">
                {t("settings.export")}
              </a>
              <button type="button" className="btn btn--small btn--quiet" onClick={() => void logout()} data-testid="account-logout">
                {t("settings.logout")}
              </button>
              <button type="button" className="btn btn--small btn--urgent" onClick={() => void remove()} data-testid="account-delete">
                {t("settings.delete")}
              </button>
            </div>
          </div>
        ) : (
          <div className="stack">
            <button type="button" className="btn" onClick={() => void createAccount()} data-testid="account-create">
              {t("settings.createAccount")}
            </button>
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                void login();
              }}
            >
              <div style={{ flex: "1 1 14rem" }}>
                <label htmlFor="recovery-input">{t("settings.login")}</label>
                <input id="recovery-input" type="text" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" spellCheck={false} dir="ltr" data-testid="recovery-input" />
              </div>
              <button className="btn" type="submit" disabled={code.trim().length < 10} data-testid="account-login">
                {t("settings.loginAction")}
              </button>
            </form>
          </div>
        )}
        {message ? (
          <p role="alert" className={message === "settings.deleted" ? "" : "error-text"} data-testid="account-message">
            {t(message)}
          </p>
        ) : null}
      </section>
    </div>
  );
}
