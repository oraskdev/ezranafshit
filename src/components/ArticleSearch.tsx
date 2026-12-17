"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useI18n } from "./I18nProvider";

interface Item {
  slug: string;
  locale: string;
  title: string;
  summary: string;
  status: string;
  readingMinutes: number;
}

/** Client-side filter over the server-rendered list. The full list is in the HTML, so it works without JavaScript too. */
export function ArticleSearch({ items }: { items: Item[] }) {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? items.filter((i) => `${i.title} ${i.summary}`.toLowerCase().includes(needle)) : items;
  }, [q, items]);
  return (
    <>
      <div className="field" role="search">
        <label htmlFor="article-search">{t("resources.search")}</label>
        <input id="article-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {shown.length}
      </p>
      {shown.length === 0 ? <p>{t("resources.none")}</p> : null}
      <ul style={{ listStyle: "none", padding: 0 }} data-testid="article-list">
        {shown.map((a) => (
          <li key={`${a.locale}/${a.slug}`} className="card">
            <h2 style={{ marginBlockEnd: "0.3rem" }}>
              <Link href={`/resources/${a.locale}/${a.slug}`}>{a.title}</Link>
            </h2>
            <p style={{ marginBlockEnd: "0.3rem" }}>{a.summary}</p>
            <p className="muted" style={{ margin: 0 }}>
              {t("resources.readingTime", { minutes: a.readingMinutes })}
              {a.status !== "published" ? <> · <span className="badge badge--warn">{a.status}</span></> : null}
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}
