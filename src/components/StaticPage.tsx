import { pageCopy, type StaticPage as PageId } from "@/content/pages";
import { getPrefs } from "@/lib/prefs";

export async function StaticPage({ page }: { page: PageId }) {
  const { locale } = await getPrefs();
  const { copy, fallback } = pageCopy(page, locale);
  return (
    <main id="main" lang={fallback ? "en" : undefined} dir={fallback ? "ltr" : undefined}>
      <h1>{copy.title}</h1>
      <p>{copy.intro}</p>
      <div className="notice">{copy.draftNotice}</div>
      {copy.sections.map((s) => (
        <section key={s.heading}>
          <h2>{s.heading}</h2>
          {s.paragraphs.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </section>
      ))}
    </main>
  );
}
