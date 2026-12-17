import Link from "next/link";
import { translate } from "@/i18n";
import { getPrefs } from "@/lib/prefs";

export default async function OfflinePage() {
  const { locale } = await getPrefs();
  return (
    <main id="main">
      <h1>{translate(locale, "offline.title")}</h1>
      <p>{translate(locale, "offline.body")}</p>
      <Link className="btn btn--urgent" href="/help">
        {translate(locale, "nav.help")}
      </Link>
    </main>
  );
}
