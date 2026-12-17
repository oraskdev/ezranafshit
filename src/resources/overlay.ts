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
}

export async function resourceOverlay(maxAgeMs = 15_000): Promise<ResourceOverlay> {
  const cached = globalThis.__hfyOverlay;
  if (cached && Date.now() - cached.at < maxAgeMs) return cached.overlay;
  const overlay: ResourceOverlay = { status: {}, reviewer: {}, countryStatus: {} };
  try {
    const db = await Promise.race([getDb(), new Promise<never>((_, rej) => setTimeout(() => rej(new Error("db_timeout")), 1500))]);
    const res = await db.query<{ id: string; status: ResourceEntry["status"]; reviewer: string | null }>(
      "SELECT DISTINCT ON (id) id, status, reviewer FROM resource_entries ORDER BY id, version DESC",
    );
    for (const row of res.rows) {
      overlay.status![row.id] = row.status;
      if (row.reviewer) overlay.reviewer![row.id] = row.reviewer;
    }
    const countries = await db.query<{ country: string; status: CountryStatus }>("SELECT country, status FROM country_policies");
    for (const row of countries.rows) overlay.countryStatus![row.country] = row.status;
  } catch {
    // Static fallback.
  }
  globalThis.__hfyOverlay = { at: Date.now(), overlay };
  return overlay;
}

export function invalidateOverlay() {
  globalThis.__hfyOverlay = undefined;
}
