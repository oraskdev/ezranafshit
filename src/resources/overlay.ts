import { getDb } from "@/db";
import type { ResourceOverlay } from "@/countries";
import type { CountryStatus, ResourceEntry } from "@/countries/types";

/**
 * Review state stored by admins, overlaid on the typed country packs.
 * If the database is unreachable the overlay is empty and the static pack is used as-is,
 * so the help page never depends on the database.
 */
declare global {
  var __hfyOverlay: { at: number; overlay: ResourceOverlay } | undefined;
  var __hfyOverlayLastGood: ResourceOverlay | undefined;
}

export async function resourceOverlay(maxAgeMs = 15_000): Promise<ResourceOverlay> {
  const cached = globalThis.__hfyOverlay;
  if (cached && Date.now() - cached.at < maxAgeMs) return cached.overlay;
  let overlay: ResourceOverlay = { status: {}, reviewer: {}, verifiedOn: {}, expiresOn: {}, countryStatus: {} };
  try {
    const db = await Promise.race([getDb(), new Promise<never>((_, rej) => setTimeout(() => rej(new Error("db_timeout")), 1500))]);
    const res = await db.query<{ id: string; status: ResourceEntry["status"]; reviewer: string | null; verified_on: string | Date | null; expires_on: string | Date | null }>(
      "SELECT DISTINCT ON (id) id, status, reviewer, verified_on, expires_on FROM resource_entries ORDER BY id, version DESC",
    );
    const day = (v: string | Date) => (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);
    for (const row of res.rows) {
      overlay.status![row.id] = row.status;
      if (row.reviewer) overlay.reviewer![row.id] = row.reviewer;
      if (row.verified_on) overlay.verifiedOn![row.id] = day(row.verified_on);
      if (row.expires_on) overlay.expiresOn![row.id] = day(row.expires_on);
    }
    const countries = await db.query<{ country: string; status: CountryStatus }>("SELECT country, status FROM country_policies");
    for (const row of countries.rows) overlay.countryStatus![row.country] = row.status;
    globalThis.__hfyOverlayLastGood = overlay;
  } catch {
    // Database unreachable: keep the last review state this process saw, so approved numbers
    // do not vanish from the help page during an outage. With no earlier read, the static pack applies.
    if (globalThis.__hfyOverlayLastGood) overlay = globalThis.__hfyOverlayLastGood;
  }
  globalThis.__hfyOverlay = { at: Date.now(), overlay };
  return overlay;
}

export function invalidateOverlay() {
  globalThis.__hfyOverlay = undefined;
}
export function resetOverlayForTests() {
  globalThis.__hfyOverlay = undefined;
  globalThis.__hfyOverlayLastGood = undefined;
}
