import { audit } from "@/admin/audit";
import { requireAdminApi } from "@/admin/guard";
import { fail } from "@/lib/http";
import { detail, detailToCsv, type Dimension, type Period } from "@/reporting/reports";

export const dynamic = "force-dynamic";

/** Aggregate CSV export with the same suppression and rounding as the screen. Every export is audited. */
export async function GET(req: Request) {
  const auth = await requireAdminApi(req, "export_csv");
  if (!auth.ok) return auth.response;
  const u = new URL(req.url);
  const period = (["day", "week", "month"].includes(u.searchParams.get("period") ?? "") ? u.searchParams.get("period") : "week") as Period;
  const groupBy = (u.searchParams.get("groupBy") ?? "day") as Dimension | "day";
  const metric = u.searchParams.get("metric") ?? "session_started";
  const fd = u.searchParams.get("filterDim") ?? undefined;
  const fv = u.searchParams.get("filterValue") ?? undefined;
  try {
    const report = await detail({ metric, groupBy, period, filter: fd && fv ? { dimension: fd as Dimension, value: fv.slice(0, 20) } : {}, sort: "key", dir: "asc", pageSize: 100 });
    await audit({ actor: auth.identity.email, actorRole: auth.identity.role, action: "report.export", target: metric, detail: { group_by: groupBy, period, filtered: Boolean(fd && fv) } });
    return new Response(detailToCsv(report), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${metric}-${groupBy}-${period}.csv"`, "cache-control": "no-store" } });
  } catch {
    return fail("bad_request", 400);
  }
}
