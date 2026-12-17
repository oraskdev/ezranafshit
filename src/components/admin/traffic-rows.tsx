import { LOCALE_HE, pageLabel, sourceLabel } from "@/admin/labels";
import type { TrafficReport } from "@/reporting/traffic";
import type { BarRow } from "./ui";

/** Sources, pages and languages of a traffic report as rows a person can read. */
export function sourceRows(report: TrafficReport): BarRow[] {
  return report.bySource.map((s) => {
    const l = sourceLabel(s.source);
    return {
      key: s.source,
      visitors: s.visitors,
      views: s.views,
      name: (
        <>
          {l.label} {l.code ? <span className="num adm-path">{l.code}</span> : null}
          {l.kind ? <small className="adm-bars__kind">{l.kind}</small> : null}
        </>
      ),
    };
  });
}
export function pageRows(report: TrafficReport): BarRow[] {
  return report.byPage.map((p) => {
    const l = pageLabel(p.path);
    return {
      key: p.path,
      visitors: p.visitors,
      views: p.views,
      name: l.path ? (
        <>
          <span className="num adm-path">{l.path}</span>
          {l.label ? <small className="adm-bars__kind">{l.label}</small> : null}
        </>
      ) : (
        l.label
      ),
    };
  });
}
export function localeRows(report: TrafficReport): BarRow[] {
  return report.byLocale.map((l) => ({ key: l.locale, visitors: l.visitors, views: l.views, name: LOCALE_HE[l.locale] ?? l.locale }));
}
