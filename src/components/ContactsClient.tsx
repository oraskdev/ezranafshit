"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { MessageKey } from "@/i18n";
import { newId } from "@/voice/client";
import { useI18n } from "./I18nProvider";

interface Contact {
  id: string;
  label: string;
  maskedAddress: string | null;
  status: "pending" | "verified" | "revoked";
}
interface Preview {
  messageId: string;
  to: { label: string; maskedAddress: string };
  body: string;
  includeLocation: boolean;
}

/**
 * Trusted contacts: enrol, verify (by the contact), preview, and only then an explicit send.
 * Location is asked from the browser once, for one message, after a separate permission.
 */
export function ContactsClient({ defaultMessage }: { defaultMessage: string }) {
  const { t, locale } = useI18n();
  const [state, setState] = useState<"loading" | "guest" | "ready">("loading");
  const [consents, setConsents] = useState<string[]>([]);
  const [enabled, setEnabled] = useState(false);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [label, setLabel] = useState("");
  const [email, setEmail] = useState("");
  const [composeFor, setComposeFor] = useState<string | null>(null);
  const [body, setBody] = useState(defaultMessage);
  const [withLocation, setWithLocation] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [key, setKey] = useState(newId());
  const [result, setResult] = useState<MessageKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [locationNote, setLocationNote] = useState(false);

  const load = useCallback(async () => {
    const acct = (await (await fetch("/api/account")).json()) as { account: unknown; consents?: { kind: string }[]; features?: { messaging: boolean } };
    if (!acct.account) return setState("guest");
    setConsents((acct.consents ?? []).map((c) => c.kind));
    setEnabled(acct.features?.messaging ?? false);
    const res = await fetch("/api/contacts");
    if (res.ok) setContacts(((await res.json()) as { contacts: Contact[] }).contacts);
    setState("ready");
  }, []);
  useEffect(() => {
    // Initial data load from the account API (state is set after the network round-trip).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load().catch(() => setState("guest"));
  }, [load]);

  const post = async (url: string, payload: unknown, method = "POST") => {
    const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: payload === undefined ? undefined : JSON.stringify(payload) });
    const j = (await res.json().catch(() => ({}))) as Record<string, unknown> & { error?: { code?: string; detail?: string } };
    return { ok: res.ok, j };
  };
  const consent = async (kind: string, granted: boolean) => {
    await post("/api/account/consent", { kind, granted });
    await load();
  };
  const enroll = async () => {
    setError(null);
    const r = await post("/api/contacts", { label, email, locale });
    if (!r.ok) return setError(r.j.error?.detail ?? r.j.error?.code ?? "error");
    setLabel("");
    setEmail("");
    await load();
  };
  const revoke = async (id: string) => {
    await post(`/api/contacts/${id}`, undefined, "DELETE");
    if (composeFor === id) setComposeFor(null);
    setPreview(null);
    await load();
  };
  const doPreview = async () => {
    setError(null);
    setResult(null);
    const r = await post("/api/contacts/preview", { contactId: composeFor, body, includeLocation: withLocation, idempotencyKey: key });
    if (!r.ok) return setError(r.j.error?.detail ?? r.j.error?.code ?? "error");
    setPreview(r.j.preview as Preview);
  };
  const cancel = async () => {
    if (preview) await post("/api/contacts/cancel", { messageId: preview.messageId });
    setPreview(null);
    setKey(newId());
    setResult("contacts.result.canceled");
  };
  const confirm = async () => {
    if (!preview || sending) return;
    setSending(true);
    setLocationNote(false);
    let location: { lat: number; lon: number } | null = null;
    if (preview.includeLocation) {
      // One-time browser permission, requested only now and only for this message.
      location = await new Promise((resolve) => {
        if (!navigator.geolocation) return resolve(null);
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
          () => resolve(null),
          { enableHighAccuracy: false, timeout: 10_000, maximumAge: 0 },
        );
      });
      if (!location) setLocationNote(true);
    }
    const r = await post("/api/contacts/confirm", { messageId: preview.messageId, body: preview.body, confirmed: true, locale, location });
    setSending(false);
    if (!r.ok) return setError(r.j.error?.detail ?? r.j.error?.code ?? "error");
    const status = (r.j.result as { status: string }).status;
    setResult(`contacts.result.${status}` as MessageKey);
    setPreview(null);
    setComposeFor(null);
    setKey(newId());
  };

  if (state === "loading") return <p>{t("common.loading")}</p>;
  if (state === "guest")
    return (
      <div className="notice" data-testid="contacts-guest">
        {t("contacts.needAccount")} <Link href="/settings">{t("nav.settings")}</Link>
      </div>
    );
  const hasConsent = consents.includes("contacts");
  return (
    <div className="stack">
      <div className="notice notice--warn">{t("contacts.notEmergency")}</div>
      {!enabled ? (
        <div className="notice" data-testid="contacts-disabled">
          {t("contacts.disabled")}
        </div>
      ) : null}
      {!hasConsent ? (
        <section className="card">
          <h2>{t("contacts.consentTitle")}</h2>
          <p>{t("contacts.consentBody")}</p>
          <button type="button" className="btn btn--primary" onClick={() => void consent("contacts", true)} data-testid="contacts-consent">
            {t("contacts.consentGrant")}
          </button>
        </section>
      ) : (
        <>
          {enabled ? (
            <form
              className="card stack"
              onSubmit={(e) => {
                e.preventDefault();
                void enroll();
              }}
            >
              <div>
                <label htmlFor="c-label">{t("contacts.label")}</label>
                <input id="c-label" type="text" value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} data-testid="contact-label" />
              </div>
              <div>
                <label htmlFor="c-email">{t("contacts.email")}</label>
                <input id="c-email" type="email" value={email} dir="ltr" autoComplete="off" onChange={(e) => setEmail(e.target.value)} data-testid="contact-email" />
              </div>
              <button className="btn btn--primary" type="submit" disabled={!label.trim() || !email.trim()} data-testid="contact-enroll">
                {t("contacts.enroll")}
              </button>
            </form>
          ) : null}
          <ul style={{ listStyle: "none", padding: 0 }} className="stack" data-testid="contact-list">
            {contacts
              .filter((c) => c.status !== "revoked")
              .map((c) => (
                <li key={c.id} className="card stack" data-status={c.status}>
                  <div>
                    <strong>{c.label}</strong> <span className="num muted">{c.maskedAddress}</span>
                  </div>
                  <span className={`badge ${c.status === "verified" ? "badge--ok" : ""}`}>{t(`contacts.status.${c.status}` as MessageKey)}</span>
                  <div className="row">
                    {c.status === "verified" && enabled ? (
                      <button
                        type="button"
                        className="btn btn--small"
                        onClick={() => {
                          setComposeFor(c.id);
                          setPreview(null);
                          setResult(null);
                        }}
                        data-testid="contact-compose"
                      >
                        {t("contacts.compose")}
                      </button>
                    ) : null}
                    <button type="button" className="btn btn--small btn--quiet" onClick={() => void revoke(c.id)} data-testid="contact-revoke">
                      {t("contacts.revoke")}
                    </button>
                  </div>
                </li>
              ))}
          </ul>
          {composeFor && !preview ? (
            <section className="card stack" aria-labelledby="compose-h">
              <h2 id="compose-h">{t("contacts.compose")}</h2>
              <label htmlFor="c-body">{t("contacts.message")}</label>
              <textarea id="c-body" rows={3} maxLength={500} value={body} onChange={(e) => setBody(e.target.value)} data-testid="contact-body" />
              <label className="check">
                <input type="checkbox" checked={consents.includes("location_share")} onChange={(e) => void consent("location_share", e.target.checked)} data-testid="location-consent" />
                <span>{t("contacts.locationConsent")}</span>
              </label>
              {consents.includes("location_share") ? (
                <label className="check">
                  <input type="checkbox" checked={withLocation} onChange={(e) => setWithLocation(e.target.checked)} data-testid="include-location" />
                  <span>{t("contacts.includeLocation")}</span>
                </label>
              ) : null}
              <button type="button" className="btn btn--primary" onClick={() => void doPreview()} disabled={!body.trim()} data-testid="contact-preview">
                {t("contacts.preview")}
              </button>
            </section>
          ) : null}
          {preview ? (
            <section className="card card--sage stack" aria-labelledby="prev-h" data-testid="message-preview">
              <h2 id="prev-h">{t("contacts.previewTitle")}</h2>
              <p>
                {t("contacts.to")}: <strong>{preview.to.label}</strong> <span className="num">{preview.to.maskedAddress}</span>
              </p>
              <p style={{ whiteSpace: "pre-wrap" }} data-testid="preview-body">
                {preview.body}
              </p>
              {preview.includeLocation ? <p className="muted">{t("contacts.includeLocation")}</p> : null}
              <div className="row">
                <button type="button" className="btn btn--primary" onClick={() => void confirm()} disabled={sending} data-testid="contact-confirm">
                  {t("contacts.confirmSend")}
                </button>
                <button type="button" className="btn" onClick={() => void cancel()} data-testid="contact-cancel">
                  {t("contacts.cancelSend")}
                </button>
              </div>
            </section>
          ) : null}
          {locationNote ? <p className="muted">{t("contacts.locationRefused")}</p> : null}
          {result ? (
            <div className="notice" role="status" data-testid="send-result">
              {t(result)}
            </div>
          ) : null}
          {error ? (
            <p className="error-text" role="alert" data-testid="contacts-error">
              {t("chat.error.generic")} <span className="num">({error})</span>
            </p>
          ) : null}
          <button type="button" className="btn btn--small btn--urgent" onClick={() => void consent("contacts", false)} data-testid="contacts-revoke-consent">
            {t("contacts.consentRevoke")}
          </button>
        </>
      )}
    </div>
  );
}
