import { z } from "zod";
import { FLAG_KEYS, invalidateFlagCache } from "@/config/flags";
import { LLM_IDS, LLM_PRIORITY_KEY, configuredLlms, invalidateModelPriority, type LlmId } from "@/config/routing";
import { getPack } from "@/countries";
import { ARTICLE_TRANSITIONS, allArticles, setArticleStatus, type ArticleStatus } from "@/content/articles";
import { promptFingerprint } from "@/conversation/prompts";
import { getDb } from "@/db";
import { invalidateBudgetCache } from "@/reporting/budget";
import { clearPriceCache } from "@/reporting/metrics";
import { invalidateOverlay } from "@/resources/overlay";
import { audit } from "./audit";
import type { AdminIdentity, Permission } from "./auth";

/**
 * Every admin mutation goes through this table: one schema, one permission, one audit entry.
 * Reviewers approve with their own identity; nothing here lets the system approve itself.
 */
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const money = z.number().int().min(0).max(1_000_000_000_00);

export const ACTIONS = {
  "flag.set": { permission: "manage_flags", schema: z.object({ key: z.enum(FLAG_KEYS), enabled: z.boolean() }) },
  "model.priority.set": { permission: "manage_flags", schema: z.object({ first: z.enum(LLM_IDS), second: z.enum([...LLM_IDS, "none"]).default("none"), third: z.enum([...LLM_IDS, "none"]).default("none") }) },
  "traffic.reset": { permission: "manage_flags", schema: z.object({ before: date, confirm: z.literal(true) }) },
  "budget.set": { permission: "manage_budget", schema: z.object({ month: date, provider: z.string().min(1).max(40).default("*"), capUsd: z.number().min(0).max(1_000_000) }) },
  "price.add": {
    permission: "manage_budget",
    schema: z.object({ provider: z.string().min(1).max(40), unit: z.string().min(1).max(60), priceMicroUsd: z.number().int().min(0), perUnits: z.number().int().min(1), effectiveFrom: date, sourceUrl: z.string().url().max(500), status: z.enum(["estimate", "reconciled"]).default("estimate") }),
  },
  "reconcile.add": { permission: "manage_finance", schema: z.object({ provider: z.string().min(1).max(40), month: date, invoicedUsd: z.number().min(0), note: z.string().max(500).default("") }) },
  "resource.review": { permission: "review_resources", schema: z.object({ id: z.string().min(3).max(80), decision: z.enum(["approved", "withdrawn", "pending_review"]), verifiedOn: date, expiresOn: date }) },
  "country.set": { permission: "approve_country", schema: z.object({ country: z.string().regex(/^[A-Z]{2}$/), status: z.enum(["planned", "review_candidate", "approved", "suspended"]), evidenceUrl: z.string().url().max(500).optional() }) },
  "article.transition": { permission: "review_content", schema: z.object({ slug: z.string().regex(/^[a-z0-9-]{1,60}$/), locale: z.enum(["he", "en", "ar", "ru"]), to: z.enum(["draft", "in_review", "approved", "published", "withdrawn"]), note: z.string().max(500).optional() }) },
  "article.bulk": { permission: "review_content", schema: z.object({ locale: z.enum(["he", "en", "ar", "ru"]), from: z.enum(["draft", "in_review", "approved"]), confirm: z.literal(true) }) },
  "prompt.review": { permission: "review_prompts", schema: z.object({ decision: z.enum(["reviewed", "active", "retired"]) }) },
  "incident.open": { permission: "manage_incidents", schema: z.object({ kind: z.string().min(2).max(60), severity: z.enum(["low", "medium", "high", "critical"]), summary: z.string().min(5).max(500) }) },
  "incident.update": { permission: "manage_incidents", schema: z.object({ id: z.string().uuid(), status: z.enum(["contained", "closed"]) }) },
  "grant.add": { permission: "manage_finance", schema: z.object({ funder: z.string().min(2).max(120), program: z.string().max(120).default(""), stage: z.enum(["prospect", "drafting", "submitted", "awarded", "declined", "reporting", "closed"]), amountMinor: money, currency: z.enum(["ILS", "USD", "EUR"]), deadline: date.optional() }) },
  "sponsorship.add": { permission: "manage_finance", schema: z.object({ sponsorName: z.string().min(2).max(120), amountMinor: money, currency: z.enum(["ILS", "USD", "EUR"]), minutesPledged: z.number().int().min(0), status: z.enum(["prospect", "pledged", "received", "canceled"]) }) },
  "consumption.set": { permission: "manage_finance", schema: z.object({ month: date, currency: z.enum(["ILS", "USD", "EUR"]), consumedMinor: money, note: z.string().max(300).default("") }) },
  "admin.disable": { permission: "manage_admins", schema: z.object({ email: z.string().email().max(200) }) },
  "release.decide": {
    permission: "approve_release",
    schema: z.object({ release: z.string().min(1).max(40), area: z.enum(["mental_health", "crisis_prevention", "social_work", "security", "legal", "privacy", "operations", "funding", "owner_launch"]), status: z.enum(["approved", "rejected"]), reviewer: z.string().min(3).max(120), evidenceUrl: z.string().url().max(500) }),
  },
} satisfies Record<string, { permission: Permission; schema: z.ZodType }>;

export type ActionName = keyof typeof ACTIONS;

export class ActionError extends Error {
  constructor(
    public readonly code: string,
    public readonly status = 400,
  ) {
    super(code);
  }
}

export async function runAction(name: ActionName, input: unknown, who: AdminIdentity): Promise<Record<string, unknown>> {
  const def = ACTIONS[name];
  const parsed = def.schema.safeParse(input);
  if (!parsed.success) throw new ActionError("bad_request");
  const db = await getDb();
  const log = (target: string | null, detail: Record<string, string | number | boolean | null>) => audit({ actor: who.email, actorRole: who.role, action: name, target, detail }, db);

  switch (name) {
    case "flag.set": {
      const d = parsed.data as z.infer<(typeof ACTIONS)["flag.set"]["schema"]>;
      const prev = await db.query<{ enabled: boolean }>("SELECT enabled FROM feature_flags WHERE key = $1", [d.key]);
      await db.query("INSERT INTO feature_flags (key, enabled, updated_by) VALUES ($1,$2,$3) ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled, updated_by = EXCLUDED.updated_by, updated_at = now()", [d.key, d.enabled, who.email]);
      await db.query("INSERT INTO config_history (key, old_value, new_value, changed_by) VALUES ($1,$2,$3,$4)", [`flag:${d.key}`, prev.rows[0] ? String(prev.rows[0].enabled) : null, String(d.enabled), who.email]);
      invalidateFlagCache();
      await log(d.key, { enabled: d.enabled });
      return { key: d.key, enabled: d.enabled };
    }
    case "model.priority.set": {
      const d = parsed.data as z.infer<(typeof ACTIONS)["model.priority.set"]["schema"]>;
      const order = [d.first, d.second, d.third].filter((v): v is LlmId => v !== "none");
      if (new Set(order).size !== order.length) throw new ActionError("duplicate_provider");
      const configured = configuredLlms();
      // Only providers that have a key and a model can be chosen. Simulation is never selectable.
      if (order.some((id) => !configured.includes(id))) throw new ActionError("provider_not_configured");
      const prev = await db.query<{ value: unknown }>("SELECT value FROM app_settings WHERE key = $1", [LLM_PRIORITY_KEY]);
      await db.query("INSERT INTO app_settings (key, value, updated_by) VALUES ($1,$2::jsonb,$3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()", [LLM_PRIORITY_KEY, JSON.stringify(order), who.email]);
      await db.query("INSERT INTO config_history (key, old_value, new_value, changed_by) VALUES ($1,$2,$3,$4)", [`setting:${LLM_PRIORITY_KEY}`, prev.rows[0] ? JSON.stringify(prev.rows[0].value) : null, JSON.stringify(order), who.email]);
      invalidateModelPriority();
      invalidateBudgetCache();
      await log(LLM_PRIORITY_KEY, { order: order.join(">") });
      return { order };
    }
    case "traffic.reset": {
      // Clears page counts before a day (inclusive of that day), for example after counting rules changed.
      const d = parsed.data as z.infer<(typeof ACTIONS)["traffic.reset"]["schema"]>;
      const r = await db.query("DELETE FROM traffic_daily WHERE day <= $1::date", [d.before]);
      await log("traffic_daily", { before: d.before, rows: r.rowCount });
      return { removedRows: r.rowCount };
    }
    case "budget.set": {
      const d = parsed.data as z.infer<(typeof ACTIONS)["budget.set"]["schema"]>;
      const month = `${d.month.slice(0, 7)}-01`;
      const cap = Math.round(d.capUsd * 1_000_000);
      const prev = await db.query<{ cap_micro_usd: number }>("SELECT cap_micro_usd FROM budgets WHERE period_month = $1::date AND provider = $2", [month, d.provider]);
      await db.query("INSERT INTO budgets (period_month, provider, cap_micro_usd, approved_by) VALUES ($1::date,$2,$3,$4) ON CONFLICT (period_month, provider) DO UPDATE SET cap_micro_usd = EXCLUDED.cap_micro_usd, approved_by = EXCLUDED.approved_by, created_at = now()", [month, d.provider, cap, who.email]);
      await db.query("INSERT INTO config_history (key, old_value, new_value, changed_by) VALUES ($1,$2,$3,$4)", [`budget:${month}:${d.provider}`, prev.rows[0] ? String(prev.rows[0].cap_micro_usd) : null, String(cap), who.email]);
      await db.query("DELETE FROM budget_alerts WHERE period_month = $1::date AND provider = $2", [month, d.provider]);
      invalidateBudgetCache();
      await log(month, { provider: d.provider, cap_usd: d.capUsd });
      return { month, capUsd: d.capUsd };
    }
    case "price.add": {
      const d = parsed.data as z.infer<(typeof ACTIONS)["price.add"]["schema"]>;
      await db.query("UPDATE pricing_versions SET effective_to = ($3::date - 1) WHERE provider = $1 AND unit = $2 AND effective_to IS NULL AND effective_from < $3::date", [d.provider, d.unit, d.effectiveFrom]);
      await db.query(
        "INSERT INTO pricing_versions (provider, unit, price_micro_usd, per_units, effective_from, source_url, status, created_by) VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8) ON CONFLICT (provider, unit, effective_from) DO UPDATE SET price_micro_usd = EXCLUDED.price_micro_usd, per_units = EXCLUDED.per_units, source_url = EXCLUDED.source_url, status = EXCLUDED.status",
        [d.provider, d.unit, d.priceMicroUsd, d.perUnits, d.effectiveFrom, d.sourceUrl, d.status, who.email],
      );
      clearPriceCache();
      await log(`${d.provider}:${d.unit}`, { price_micro_usd: d.priceMicroUsd, per_units: d.perUnits, effective_from: d.effectiveFrom });
      return { ok: true };
    }
    case "reconcile.add": {
      const d = parsed.data as z.infer<(typeof ACTIONS)["reconcile.add"]["schema"]>;
      const month = `${d.month.slice(0, 7)}-01`;
      const metered = await db.query<{ total: number }>("SELECT COALESCE(SUM(cost_micro_usd),0) AS total FROM cost_buckets WHERE provider = $1 AND simulated = false AND bucket_start >= $2::date AND bucket_start < ($2::date + interval '1 month')", [d.provider, month]);
      const invoiced = Math.round(d.invoicedUsd * 1_000_000);
      await db.query("INSERT INTO invoice_reconciliations (provider, period_month, invoiced_micro_usd, metered_micro_usd, note, reconciled_by) VALUES ($1,$2::date,$3,$4,$5,$6) ON CONFLICT (provider, period_month) DO UPDATE SET invoiced_micro_usd = EXCLUDED.invoiced_micro_usd, metered_micro_usd = EXCLUDED.metered_micro_usd, note = EXCLUDED.note, reconciled_by = EXCLUDED.reconciled_by, created_at = now()", [d.provider, month, invoiced, Number(metered.rows[0]!.total), d.note, who.email]);
      await db.query("UPDATE cost_buckets SET status = 'reconciled' WHERE provider = $1 AND simulated = false AND bucket_start >= $2::date AND bucket_start < ($2::date + interval '1 month')", [d.provider, month]);
      await log(`${d.provider}:${month}`, { invoiced_usd: d.invoicedUsd });
      return { meteredMicroUsd: Number(metered.rows[0]!.total), invoicedMicroUsd: invoiced };
    }
    case "resource.review": {
      const d = parsed.data as z.infer<(typeof ACTIONS)["resource.review"]["schema"]>;
      const entry = Object.values({ IL: getPack("IL") }).flatMap((p) => p?.resources ?? []).find((r) => r.id === d.id);
      if (!entry) throw new ActionError("not_found", 404);
      if (d.decision === "approved" && d.expiresOn <= new Date().toISOString().slice(0, 10)) throw new ActionError("expiry_in_past");
      const v = await db.query<{ v: number | null }>("SELECT MAX(version) AS v FROM resource_entries WHERE id = $1", [d.id]);
      const version = (v.rows[0]?.v ?? 0) + 1;
      await db.query(
        "INSERT INTO resource_entries (id, version, country, region, category, service_name, phone, channels, languages, hours, source_url, verified_on, expires_on, reviewer, status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::date,$13::date,$14,$15)",
        [d.id, version, entry.country, entry.region, entry.category, JSON.stringify(entry.serviceName), entry.phone, JSON.stringify(entry.channels), entry.languages, entry.hours.en, entry.sourceUrl, d.verifiedOn, d.expiresOn, who.email, d.decision],
      );
      invalidateOverlay();
      await log(d.id, { decision: d.decision, version, expires_on: d.expiresOn });
      return { id: d.id, version, status: d.decision };
    }
    case "country.set": {
      const d = parsed.data as z.infer<(typeof ACTIONS)["country.set"]["schema"]>;
      const pack = getPack(d.country);
      if (!pack) throw new ActionError("not_found", 404);
      if (d.status === "approved" && !d.evidenceUrl) throw new ActionError("evidence_required");
      if ((d.status === "approved" || d.status === "review_candidate") && pack.resources.length === 0) throw new ActionError("no_verified_resources");
      const approved = d.status === "approved";
      await db.query(
        "INSERT INTO country_policies (country, status, pack_version, min_age, approved_by, approved_at, evidence_url) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (country) DO UPDATE SET status = EXCLUDED.status, pack_version = EXCLUDED.pack_version, approved_by = EXCLUDED.approved_by, approved_at = EXCLUDED.approved_at, evidence_url = EXCLUDED.evidence_url, updated_at = now()",
        [d.country, d.status, pack.version, pack.minAge, approved ? who.email : null, approved ? new Date().toISOString() : null, approved ? d.evidenceUrl : null],
      );
      invalidateOverlay();
      await log(d.country, { status: d.status });
      return { country: d.country, status: d.status };
    }
    case "article.transition": {
      const d = parsed.data as z.infer<(typeof ACTIONS)["article.transition"]["schema"]>;
      try {
        await setArticleStatus({ slug: d.slug, locale: d.locale, to: d.to as ArticleStatus, reviewer: who.email, note: d.note });
      } catch (e) {
        throw new ActionError((e as Error).message.startsWith("invalid_transition") ? "invalid_transition" : "not_found", 409);
      }
      void ARTICLE_TRANSITIONS;
      await log(`${d.locale}/${d.slug}`, { to: d.to });
      return { ok: true };
    }
    case "article.bulk": {
      // One step forward for every article of one language that is in the given state. The person who
      // presses the button is recorded as the reviewer of each article, exactly as in a single transition.
      const d = parsed.data as z.infer<(typeof ACTIONS)["article.bulk"]["schema"]>;
      const to = ({ draft: "in_review", in_review: "approved", approved: "published" } as const)[d.from];
      const targets = (await allArticles()).filter((a) => a.locale === d.locale && a.status === d.from);
      for (const a of targets) await setArticleStatus({ slug: a.slug, locale: a.locale, to, reviewer: who.email, note: "bulk step" });
      await log(`${d.locale}:${d.from}->${to}`, { count: targets.length });
      return { moved: targets.length, to };
    }
    case "prompt.review": {
      const d = parsed.data as z.infer<(typeof ACTIONS)["prompt.review"]["schema"]>;
      const fp = promptFingerprint();
      await db.query(
        "INSERT INTO prompt_versions (name, version, sha256, status, reviewer, reviewed_at) VALUES ($1,$2,$3,$4,$5,now()) ON CONFLICT (name, version) DO UPDATE SET status = EXCLUDED.status, reviewer = EXCLUDED.reviewer, reviewed_at = now(), sha256 = EXCLUDED.sha256",
        [fp.name, fp.version, fp.sha256, d.decision, who.email],
      );
      await log(`${fp.name}@${fp.version}`, { decision: d.decision });
      return { ...fp, status: d.decision };
    }
    case "incident.open": {
      const d = parsed.data as z.infer<(typeof ACTIONS)["incident.open"]["schema"]>;
      const r = await db.query<{ id: string }>("INSERT INTO incidents (kind, severity, summary, opened_by) VALUES ($1,$2,$3,$4) RETURNING id", [d.kind, d.severity, d.summary, who.email]);
      await log(r.rows[0]!.id, { kind: d.kind, severity: d.severity });
      return { id: r.rows[0]!.id };
    }
    case "incident.update": {
      const d = parsed.data as z.infer<(typeof ACTIONS)["incident.update"]["schema"]>;
      const r = await db.query("UPDATE incidents SET status = $2, closed_at = CASE WHEN $2 = 'closed' THEN now() ELSE closed_at END WHERE id = $1", [d.id, d.status]);
      if (r.rowCount === 0) throw new ActionError("not_found", 404);
      await log(d.id, { status: d.status });
      return { ok: true };
    }
    case "grant.add": {
      const d = parsed.data as z.infer<(typeof ACTIONS)["grant.add"]["schema"]>;
      const r = await db.query<{ id: string }>("INSERT INTO finance.grants (funder, program, stage, amount_minor, currency, deadline) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [d.funder, d.program, d.stage, d.amountMinor, d.currency, d.deadline ?? null]);
      await log(r.rows[0]!.id, { stage: d.stage, amount_minor: d.amountMinor });
      return { id: r.rows[0]!.id };
    }
    case "sponsorship.add": {
      const d = parsed.data as z.infer<(typeof ACTIONS)["sponsorship.add"]["schema"]>;
      const r = await db.query<{ id: string }>("INSERT INTO finance.sponsorships (sponsor_name, amount_minor, currency, minutes_pledged, status) VALUES ($1,$2,$3,$4,$5) RETURNING id", [d.sponsorName, d.amountMinor, d.currency, d.minutesPledged, d.status]);
      await log(r.rows[0]!.id, { status: d.status, amount_minor: d.amountMinor });
      return { id: r.rows[0]!.id };
    }
    case "consumption.set": {
      const d = parsed.data as z.infer<(typeof ACTIONS)["consumption.set"]["schema"]>;
      const month = `${d.month.slice(0, 7)}-01`;
      await db.query("INSERT INTO finance.consumption (period_month, currency, consumed_minor, note, recorded_by) VALUES ($1::date,$2,$3,$4,$5) ON CONFLICT (period_month, currency) DO UPDATE SET consumed_minor = EXCLUDED.consumed_minor, note = EXCLUDED.note, recorded_by = EXCLUDED.recorded_by, recorded_at = now()", [month, d.currency, d.consumedMinor, d.note, who.email]);
      await log(month, { currency: d.currency, consumed_minor: d.consumedMinor });
      return { ok: true };
    }
    case "admin.disable": {
      const d = parsed.data as z.infer<(typeof ACTIONS)["admin.disable"]["schema"]>;
      const email = d.email.toLowerCase();
      if (email === who.email) throw new ActionError("cannot_disable_self");
      const r = await db.query<{ id: string }>("UPDATE admin_users SET status = 'disabled' WHERE email = $1 RETURNING id", [email]);
      if (r.rows.length === 0) throw new ActionError("not_found", 404);
      await db.query("UPDATE admin_sessions SET revoked_at = now() WHERE admin_id = $1 AND revoked_at IS NULL", [r.rows[0]!.id]);
      await log(email, { disabled: true });
      return { ok: true };
    }
    case "release.decide": {
      const d = parsed.data as z.infer<(typeof ACTIONS)["release.decide"]["schema"]>;
      await db.query(
        "INSERT INTO release_approvals (release, area, status, reviewer, evidence_url, decided_at) VALUES ($1,$2,$3,$4,$5,now()) ON CONFLICT (release, area) DO UPDATE SET status = EXCLUDED.status, reviewer = EXCLUDED.reviewer, evidence_url = EXCLUDED.evidence_url, decided_at = now()",
        [d.release, d.area, d.status, d.reviewer, d.evidenceUrl],
      );
      globalThis.__hfyRelease = undefined;
      await log(`${d.release}:${d.area}`, { status: d.status, recorded_by: who.email });
      return { ok: true };
    }
  }
}
