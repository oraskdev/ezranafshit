import { effectiveResources, getPack, listCountries, countryActivation } from "@/countries";
import { resourceOverlay } from "@/resources/overlay";

export const dynamic = "force-dynamic";

/** Public directory read. No authentication, no cookies. Not cached: review decisions must show immediately. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = (url.searchParams.get("country") ?? "IL").toUpperCase().slice(0, 2);
  const overlay = await resourceOverlay();
  const pack = getPack(code);
  const body = {
    country: pack ? { code: pack.code, name: pack.name, status: overlay.countryStatus?.[pack.code] ?? pack.status, version: pack.version } : null,
    aiSessionsAvailable: pack ? countryActivation(code, overlay).active : false,
    resources: pack ? effectiveResources(code, overlay) : [],
    countries: listCountries().map((c) => ({ code: c.code, name: c.name, status: overlay.countryStatus?.[c.code] ?? c.status })),
    generatedAt: new Date().toISOString(),
  };
  return new Response(JSON.stringify(body), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}
