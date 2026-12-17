import type { Metadata } from "next";
import { LOCALE_META, translate } from "@/i18n";
import { getPrefs } from "@/lib/prefs";

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await getPrefs();
  // Nothing in the tab, the icon or the metadata may hint at this service.
  return { title: { absolute: translate(locale, "exit.title") }, description: "", applicationName: null, manifest: null, icons: { icon: "data:," }, openGraph: null, twitter: null, alternates: null, robots: { index: false, follow: false } };
}

/** Neutral screen shown after a quick exit: a plain calendar with nothing that hints at this service. */
export default async function ExitPage() {
  const { locale } = await getPrefs();
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const first = new Date(Date.UTC(year, month, 1));
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const fmt = new Intl.DateTimeFormat(LOCALE_META[locale].bcp47, { month: "long", year: "numeric", timeZone: "UTC" });
  const wd = new Intl.DateTimeFormat(LOCALE_META[locale].bcp47, { weekday: "short", timeZone: "UTC" });
  const weekdays = Array.from({ length: 7 }, (_, i) => wd.format(new Date(Date.UTC(2023, 0, 1 + i))));
  const cells: (number | null)[] = [...Array<null>(first.getUTCDay()).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
  return (
    <main id="main" data-testid="neutral-screen">
      <h1>{fmt.format(now)}</h1>
      <div className="table-wrap">
        <table className="cal">
          <thead>
            <tr>
              {weekdays.map((d) => (
                <th key={d} scope="col">
                  {d}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((w, i) => (
              <tr key={i}>
                {w.map((d, j) => (
                  <td key={j}>{d ?? ""}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
