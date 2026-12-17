import { formatDate, translate, type Locale, type MessageKey } from "@/i18n";
import type { ResourceView } from "@/resources/view";
import { CopyNumber } from "./CopyNumber";

/** Server-rendered directory entry. Works without JavaScript and without cookies. */
export function ResourceCard({ r, locale, urgent = false }: { r: ResourceView; locale: Locale; urgent?: boolean }) {
  const t = (k: MessageKey, v?: Record<string, string | number>) => translate(locale, k, v);
  return (
    <article className={`card res ${urgent ? "card--urgent" : ""}`} data-resource-id={r.id}>
      <div className="res__name">{r.name}</div>
      <div className="muted">{r.description}</div>
      {r.phone && r.telHref ? (
        <div className="row">
          <span className="res__phone" data-testid="phone-number">
            {r.phone}
          </span>
          <a className={`btn btn--small ${urgent ? "btn--primary" : ""}`} href={r.telHref} data-help-link="tel" aria-label={t("panel.call", { number: r.phone })}>
            {t("help.call")}
          </a>
          <CopyNumber value={r.phone} />
        </div>
      ) : null}
      {r.channels.length > 0 ? (
        <ul className="res__meta" style={{ margin: 0, paddingInlineStart: "1.1rem" }}>
          {r.channels.map((c, i) => (
            <li key={i}>
              {c.url ? (
                <a href={c.url} rel="noopener noreferrer external" data-help-link="channel">
                  {c.label}
                </a>
              ) : (
                c.label
              )}
              {c.value ? (
                <>
                  {": "}
                  <span className="num">{c.value}</span>
                </>
              ) : null}
              {c.hours ? ` · ${c.hours}` : ""}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="res__meta">
        {t("help.hours")}: {r.hours}
      </div>
      <div className="res__meta">
        <span className={`badge ${r.status === "approved" ? "badge--ok" : "badge--warn"}`}>{r.status === "approved" ? t("help.approved") : t("help.pending")}</span>{" "}
        <span data-testid="verified-date">{t("help.verified", { date: formatDate(r.verifiedOn, locale) })}</span>
        {" · "}
        <a href={r.sourceUrl} rel="noopener noreferrer external">
          {t("help.source")}
        </a>
      </div>
    </article>
  );
}
