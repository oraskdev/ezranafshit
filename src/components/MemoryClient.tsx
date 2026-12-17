"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useI18n } from "./I18nProvider";

interface Item {
  id: string;
  text: string;
}

export function MemoryClient() {
  const { t } = useI18n();
  const [state, setState] = useState<"loading" | "guest" | "ready">("loading");
  const [consented, setConsented] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [items, setItems] = useState<Item[]>([]);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    const acct = (await (await fetch("/api/account")).json()) as { account: unknown; consents?: { kind: string }[]; features?: { memory: boolean } };
    if (!acct.account) return setState("guest");
    setConsented(Boolean(acct.consents?.some((c) => c.kind === "memory")));
    setEnabled(acct.features?.memory ?? true);
    const res = await fetch("/api/memory");
    if (res.ok) setItems(((await res.json()) as { memories: Item[] }).memories);
    setState("ready");
  }, []);
  useEffect(() => {
    // Initial data load from the account API (state is set after the network round-trip).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load().catch(() => setState("guest"));
  }, [load]);

  const consent = async (granted: boolean) => {
    await fetch("/api/account/consent", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "memory", granted }) });
    await load();
  };
  const add = async () => {
    setError(false);
    const res = await fetch("/api/memory", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: draft }) });
    if (res.ok) {
      setDraft("");
      await load();
    } else setError(true);
  };
  const save = async () => {
    if (!editing) return;
    const res = await fetch(`/api/memory/${editing.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: editing.text }) });
    if (res.ok) {
      setEditing(null);
      await load();
    } else setError(true);
  };
  const remove = async (id: string) => {
    await fetch(`/api/memory/${id}`, { method: "DELETE" });
    await load();
  };

  if (state === "loading") return <p>{t("common.loading")}</p>;
  if (state === "guest")
    return (
      <div className="notice" data-testid="memory-guest">
        {t("memory.needAccount")} <Link href="/settings">{t("nav.settings")}</Link>
      </div>
    );
  return (
    <div className="stack">
      <p className="muted">{t("memory.guestNote")}</p>
      {!enabled ? <div className="notice notice--warn">{t("memory.disabled")}</div> : null}
      {!consented ? (
        <section className="card" aria-labelledby="mc">
          <h2 id="mc">{t("memory.consentTitle")}</h2>
          <p>{t("memory.consentBody")}</p>
          <button type="button" className="btn btn--primary" onClick={() => void consent(true)} data-testid="memory-consent">
            {t("memory.consentGrant")}
          </button>
        </section>
      ) : (
        <>
          <form
            className="card stack"
            onSubmit={(e) => {
              e.preventDefault();
              void add();
            }}
          >
            <label htmlFor="mem-new">{t("memory.addLabel")}</label>
            <textarea id="mem-new" value={draft} maxLength={300} onChange={(e) => setDraft(e.target.value)} data-testid="memory-input" />
            <button className="btn btn--primary" type="submit" disabled={draft.trim() === "" || !enabled} data-testid="memory-add">
              {t("memory.add")}
            </button>
            {error ? (
              <p className="error-text" role="alert">
                {t("chat.error.generic")}
              </p>
            ) : null}
          </form>
          {items.length === 0 ? (
            <p className="muted" data-testid="memory-empty">
              {t("memory.empty")}
            </p>
          ) : (
            <ul style={{ listStyle: "none", padding: 0 }} className="stack" data-testid="memory-list">
              {items.map((m) => (
                <li key={m.id} className="card">
                  {editing?.id === m.id ? (
                    <div className="stack">
                      <label htmlFor={`mem-${m.id}`} className="sr-only">
                        {t("memory.edit")}
                      </label>
                      <textarea id={`mem-${m.id}`} value={editing.text} maxLength={300} onChange={(e) => setEditing({ id: m.id, text: e.target.value })} />
                      <div className="row">
                        <button type="button" className="btn btn--small btn--primary" onClick={() => void save()}>
                          {t("memory.save")}
                        </button>
                        <button type="button" className="btn btn--small" onClick={() => setEditing(null)}>
                          {t("memory.cancel")}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="stack">
                      <p style={{ margin: 0 }}>{m.text}</p>
                      <div className="row">
                        <button type="button" className="btn btn--small" onClick={() => setEditing({ id: m.id, text: m.text })}>
                          {t("memory.edit")}
                        </button>
                        <button type="button" className="btn btn--small btn--quiet" onClick={() => void remove(m.id)} data-testid="memory-delete">
                          {t("memory.delete")}
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="btn btn--small btn--urgent" onClick={() => void consent(false)} data-testid="memory-revoke">
            {t("memory.consentRevoke")}
          </button>
        </>
      )}
    </div>
  );
}
