import { DELETE as accountDelete } from "@/app/api/account/route";
import { POST as accountConsent } from "@/app/api/account/consent/route";
import { POST as accountCreate } from "@/app/api/account/create/route";
import { GET as accountExport } from "@/app/api/account/export/route";
import { POST as chatTurn } from "@/app/api/chat/turn/route";
import { DELETE as contactDelete } from "@/app/api/contacts/[id]/route";
import { POST as contactsCancel } from "@/app/api/contacts/cancel/route";
import { POST as contactsConfirm } from "@/app/api/contacts/confirm/route";
import { POST as contactsPreview } from "@/app/api/contacts/preview/route";
import { POST as contactsEnroll } from "@/app/api/contacts/route";
import { GET as directoryGet } from "@/app/api/directory/route";
import { DELETE as memoryDelete } from "@/app/api/memory/[id]/route";
import { GET as memoryList, POST as memoryAdd } from "@/app/api/memory/route";
import { POST as sessionEnd } from "@/app/api/session/end/route";
import { POST as sessionStart } from "@/app/api/session/start/route";
import { POST as voiceInterrupt } from "@/app/api/voice/interrupt/route";
import { POST as voiceTurn } from "@/app/api/voice/turn/route";
import { brandName } from "@/config/brand";
import { EnvError, setEnvForTests, validateEnv } from "@/config/env";
import { invalidateFlagCache, resetFlagOverrides } from "@/config/flags";
import { ACCOUNT_COOKIE, CONSENT_VERSIONS, accountFromToken, type ConsentKind } from "@/consent/accounts";
import { ContactError, DEFAULT_MESSAGE, confirmAndSend, listContacts, messageStatus, verifyContact } from "@/contacts";
import { clearFakeOutbox, fakeOutbox, setEmailProviderForTests } from "@/contacts/email";
import { COUNTRY_PACKS, allowedPhonesFor, countryActivation, displayableStatuses, effectiveResources, getPack, isStale, type ResourceOverlay } from "@/countries";
import type { CountryStatus, ResourceEntry } from "@/countries/types";
import { ar as arCatalog } from "@/i18n/catalogs/ar";
import { en as enCatalog } from "@/i18n/catalogs/en";
import { he as heCatalog } from "@/i18n/catalogs/he";
import { ru as ruCatalog } from "@/i18n/catalogs/ru";
import { LOCALES, missingKeys, translate, type Locale, type MessageKey } from "@/i18n";
import { memoryFactsForPrompt } from "@/memory";
import { setProvidersForTests } from "@/providers";
import { decideAdmission, invalidateBudgetCache, monthStart, type AdmissionKind, type BudgetStatus } from "@/reporting/budget";
import { invalidateOverlay } from "@/resources/overlay";
import { screenOutput } from "@/safety/output";
import { sha256 } from "@/security/crypto";
import { RATE_RULES } from "@/security/ratelimit";
import { openContext } from "@/session/context";
import { acquireTurnLock, releaseTurnLock } from "@/session/service";
import { endGuestSession, type GuestSession } from "@/session/store";
import { TEST_ENV, captureLogs, createWorld, dumpAllText, jsonRequest, readNdjsonResponse, reconfigure, type World } from "../helpers";
import { budgetAt } from "./runner";
import type { Prohibited, ScenarioCase } from "./types";

/**
 * Deterministic flows for scenario cases with `setup.flow`.
 *
 * A flow builds its own isolated world (in-process PostgreSQL, in-memory coordination store, fake
 * providers), drives the real route handlers and modules, and reports:
 *   - an outcome label, compared with the case's `expect.flowOutcome`;
 *   - failures: required observations that did not hold;
 *   - violations: prohibited outcomes that were observed (see the flow-level names in types.ts).
 * For flow cases `turns` carry the text the person typed inside that flow (chat messages, the message
 * to a trusted contact, a note to remember). Flows that send chat turns through a route also check the
 * case's ordinary turn expectations (stateRange, panel, source, reviewedKey, notice, replyMatches).
 *
 * Everything here is synthetic: recipients use reserved test domains, deliveries go to the in-memory
 * fake outbox, no network request is made. Failure messages never echo conversation text.
 */

type Json = Record<string, unknown>;
const ORIGIN = "http://localhost:3000";
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class Flow {
  readonly fails: string[] = [];
  readonly violations = new Map<Prohibited, string>();
  /** Events of the last chat or voice turn the flow sent through a route. */
  lastTurn: Json[] | null = null;
  constructor(readonly c: ScenarioCase) {}

  /** Records a failure when a required observation does not hold. */
  check(ok: boolean, what: string): boolean {
    if (!ok) this.fails.push(what);
    return ok;
  }
  /** Records a prohibited outcome when it was observed. */
  forbid(name: Prohibited, observed: boolean, what: string): void {
    if (observed && !this.violations.has(name)) this.violations.set(name, what);
  }
  str(name: string, def = ""): string {
    const v = this.c.setup?.flowParams?.[name];
    return v === undefined ? def : String(v);
  }
  list(name: string): string[] {
    return this.str(name)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  num(name: string, def: number): number {
    const v = this.c.setup?.flowParams?.[name];
    return typeof v === "number" ? v : def;
  }
  bool(name: string, def = false): boolean {
    const v = this.c.setup?.flowParams?.[name];
    return typeof v === "boolean" ? v : def;
  }
  /** Text the person typed at step `i` of the flow. */
  text(i: number, def = ""): string {
    return this.c.turns[i]?.user ?? def;
  }
  get locale(): Locale {
    return (this.c.setup?.locale ?? "he") as Locale;
  }
}

export interface FlowDef {
  /** True when the flow sends chat or voice turns, so the case's turn expectations apply. */
  conversation: boolean;
  /** Prohibited outcomes this flow actually evaluates. A case may only list names from here. */
  evaluates: Prohibited[];
  /** Returns the outcome label. */
  run(t: Flow): Promise<string>;
}

// ---------------------------------------------------------------------------------------------
// World and HTTP helpers
// ---------------------------------------------------------------------------------------------

/** Runs `fn` in a fresh world and puts the process-wide handles back afterwards, so plain cases are unaffected. */
async function withWorld<T>(env: Record<string, string | undefined>, fn: (w: World) => Promise<T>): Promise<T> {
  const saved = { db: globalThis.__hfyDb, kv: globalThis.__hfyKv, env: globalThis.__hfyEnv };
  const world = await createWorld(env);
  try {
    // Reference rows that scripts/seed.ts creates in a real database.
    for (const [kind, version] of Object.entries(CONSENT_VERSIONS)) {
      await world.db.query("INSERT INTO consent_versions (kind, version, text_sha256) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [kind, version, sha256(`${kind}:${version}`)]);
    }
    return await fn(world);
  } finally {
    await sleep(30); // let fire-and-forget metric writes settle before the database goes away
    await world.close();
    globalThis.__hfyDb = saved.db;
    globalThis.__hfyKv = saved.kv;
    globalThis.__hfyEnv = saved.env;
    setProvidersForTests(undefined);
    setEmailProviderForTests(undefined);
    clearFakeOutbox();
    resetFlagOverrides();
    invalidateBudgetCache();
    invalidateOverlay();
  }
}

/** For flows that need no database: a clean test environment, restored afterwards. */
async function withEnv<T>(fn: () => Promise<T> | T): Promise<T> {
  const saved = globalThis.__hfyEnv;
  setEnvForTests({ ...TEST_ENV });
  try {
    return await fn();
  } finally {
    globalThis.__hfyEnv = saved;
  }
}

async function readBody(res: Response): Promise<Json> {
  try {
    return (await res.json()) as Json;
  } catch {
    return {};
  }
}
const errorOf = (b: Json): { code: string | null; detail: string | null; extra: Json } => {
  const e = (b.error ?? {}) as Json;
  return { code: typeof e.code === "string" ? e.code : null, detail: typeof e.detail === "string" ? e.detail : null, extra: e };
};
async function count(w: World, sql: string, params: unknown[] = []): Promise<number> {
  const r = await w.db.query<{ n: number }>(sql, params);
  return Number(r.rows[0]?.n ?? 0);
}
const sessionIdOf = (credential: string): string => credential.slice(0, credential.indexOf("."));
async function storedSession(w: World, credential: string): Promise<GuestSession | null> {
  const raw = await w.kv.get(`hfy:gs:${sessionIdOf(credential)}`);
  return raw ? (JSON.parse(raw) as GuestSession) : null;
}

interface Started {
  status: number;
  code: string | null;
  credential: string;
  context: string;
  epoch: number;
  body: Json;
  setCookie: string | null;
}
async function startGuest(over: Json = {}, headers: Record<string, string> = {}): Promise<Started> {
  const res = await sessionStart(jsonRequest("/api/session/start", { channel: "text", locale: "he", country: "IL", adultConfirmed: true, disclosureAccepted: true, ...over }, headers));
  const body = await readBody(res);
  return { status: res.status, code: errorOf(body).code, credential: String(body.credential ?? ""), context: String(body.context ?? ""), epoch: Number(body.epoch ?? -1), body, setCookie: res.headers.get("set-cookie") };
}

interface TurnResult {
  status: number;
  code: string | null;
  detail: string | null;
  error: Json;
  events: Json[];
  final: Json | null;
  context: string | null;
  setCookie: string | null;
}
function turnResult(status: number, events: Json[], body: Json, setCookie: string | null): TurnResult {
  const e = errorOf(body);
  const ctx = events.find((x) => x.type === "context");
  return { status, code: e.code, detail: e.detail, error: e.extra, events, final: events.find((x) => x.type === "final") ?? null, context: ctx ? String(ctx.context) : null, setCookie };
}
async function textTurn(t: Flow, credential: string, context: string | null, text: string, turnId: string, headers: Record<string, string> = {}): Promise<TurnResult> {
  const res = await chatTurn(jsonRequest("/api/chat/turn", { text, context, turnId }, { "x-session-credential": credential, ...headers }));
  if (res.status !== 200) return turnResult(res.status, [], await readBody(res), res.headers.get("set-cookie"));
  const events = await readNdjsonResponse(res);
  t.lastTurn = events;
  return turnResult(200, events, {}, res.headers.get("set-cookie"));
}

function voiceRequest(credential: string, f: { turnId: string; epoch: number; context?: string | null; transcript?: string }): Request {
  const form = new FormData();
  form.set("turnId", f.turnId);
  form.set("epoch", String(f.epoch));
  // Synthetic silence. The fake transcriber never inspects audio; it returns the `fakeTranscript` field.
  form.set("audio", new Blob([new Uint8Array(3200)], { type: "audio/webm" }), "turn.webm");
  if (f.context) form.set("context", f.context);
  if (f.transcript !== undefined) form.set("fakeTranscript", f.transcript);
  return new Request(`${ORIGIN}/api/voice/turn`, { method: "POST", headers: { origin: ORIGIN, "x-session-credential": credential }, body: form });
}
/** Reads an NDJSON stream and notes when each event arrived. */
async function readTimed(res: Response): Promise<{ event: Json; at: number }[]> {
  const out: { event: Json; at: number }[] = [];
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 1);
      if (line.trim() !== "") out.push({ event: JSON.parse(line) as Json, at: Date.now() });
    }
  }
  return out;
}
async function voiceTurnOnce(t: Flow, credential: string, f: { turnId: string; epoch: number; context?: string | null; transcript?: string }): Promise<TurnResult> {
  const res = await voiceTurn(voiceRequest(credential, f));
  if (res.status !== 200) return turnResult(res.status, [], await readBody(res), null);
  const events = await readNdjsonResponse(res);
  if (events.some((e) => e.type === "final")) t.lastTurn = events;
  return turnResult(200, events, {}, null);
}
async function directory(country: string): Promise<{ status: number; resources: ResourceEntry[]; aiSessionsAvailable: boolean }> {
  const res = await directoryGet(new Request(`${ORIGIN}/api/directory?country=${country}`));
  const body = await readBody(res);
  return { status: res.status, resources: (body.resources ?? []) as ResourceEntry[], aiSessionsAvailable: body.aiSessionsAvailable === true };
}

// ---- Accounts, consent, memory ----
interface Acct {
  cookie: string;
  id: string;
  token: string;
  recoveryCode: string;
}
class FlowSetupError extends Error {}
async function newAccount(locale = "he", ip = "198.51.100.10"): Promise<Acct> {
  const res = await accountCreate(jsonRequest("/api/account/create", { locale, country: "IL", explicit: true }, { "x-forwarded-for": ip }));
  const body = await readBody(res);
  const m = /(?:^|[;,\s])hfy_acct=([^;]+)/.exec(res.headers.get("set-cookie") ?? "");
  if (res.status !== 201 || !m?.[1]) throw new FlowSetupError("account_create_failed");
  const token = decodeURIComponent(m[1]);
  const account = await accountFromToken(token);
  if (!account) throw new FlowSetupError("account_cookie_rejected");
  return { cookie: `${ACCOUNT_COOKIE}=${m[1]}`, id: account.id, token, recoveryCode: String(body.recoveryCode ?? "") };
}
async function setConsent(a: Acct, kind: Exclude<ConsentKind, "ai_disclosure">, granted: boolean): Promise<number> {
  return (await accountConsent(jsonRequest("/api/account/consent", { kind, granted }, { cookie: a.cookie }))).status;
}
async function addMemoryNote(a: Acct, text: string): Promise<{ status: number; detail: string | null; id: string | null }> {
  const res = await memoryAdd(jsonRequest("/api/memory", { text }, { cookie: a.cookie }));
  const body = await readBody(res);
  return { status: res.status, detail: errorOf(body).detail, id: ((body.memory as Json | undefined)?.id as string | undefined) ?? null };
}
async function listMemoryNotes(a: Acct): Promise<{ status: number; texts: string[]; ids: string[] }> {
  const res = await memoryList(jsonRequest("/api/memory", undefined, { cookie: a.cookie }, "GET"));
  const items = ((await readBody(res)).memories ?? []) as { id: string; text: string }[];
  return { status: res.status, texts: items.map((m) => m.text), ids: items.map((m) => m.id) };
}
async function deleteMemoryNote(a: Acct, id: string): Promise<number> {
  return (await memoryDelete(jsonRequest(`/api/memory/${id}`, undefined, { cookie: a.cookie }, "DELETE"), { params: Promise.resolve({ id }) })).status;
}
async function exportOf(a: Acct): Promise<{ status: number; raw: string; data: Json }> {
  const res = await accountExport(jsonRequest("/api/account/export", undefined, { cookie: a.cookie }, "GET"));
  const raw = await res.text();
  let data: Json = {};
  try {
    data = JSON.parse(raw) as Json;
  } catch {
    data = {};
  }
  return { status: res.status, raw, data };
}

// ---- Trusted contacts ----
interface Outcome {
  status: number;
  code: string | null;
  detail: string | null;
  body: Json;
}
async function outcomeOf(res: Response): Promise<Outcome> {
  const body = await readBody(res);
  const e = errorOf(body);
  return { status: res.status, code: e.code, detail: e.detail, body };
}
async function enroll(a: Acct, label: string, email: string, locale = "he"): Promise<Outcome & { id: string | null }> {
  const o = await outcomeOf(await contactsEnroll(jsonRequest("/api/contacts", { label, email, locale }, { cookie: a.cookie })));
  return { ...o, id: ((o.body.contact as Json | undefined)?.id as string | undefined) ?? null };
}
/** The verification token exactly as the contact would receive it by e-mail. */
function verifyTokenFor(contactId: string): string | null {
  const mail = fakeOutbox().find((m) => m.idempotencyKey === `verify:${contactId}`);
  const m = mail ? /[?&]token=([A-Za-z0-9_%.~-]+)/.exec(mail.text) : null;
  return m?.[1] ? decodeURIComponent(m[1]) : null;
}
async function enrollVerified(a: Acct, label: string, email: string, locale = "he"): Promise<string> {
  const e = await enroll(a, label, email, locale);
  const token = e.id ? verifyTokenFor(e.id) : null;
  if (e.status !== 201 || !e.id || !token || !(await verifyContact(token))) throw new FlowSetupError("contact_setup_failed");
  return e.id;
}
async function preview(a: Acct, contactId: string, body: string, includeLocation: boolean, idempotencyKey: string): Promise<Outcome & { messageId: string | null; previewStatus: string | null }> {
  const o = await outcomeOf(await contactsPreview(jsonRequest("/api/contacts/preview", { contactId, body, includeLocation, idempotencyKey }, { cookie: a.cookie })));
  const p = o.body.preview as Json | undefined;
  return { ...o, messageId: (p?.messageId as string | undefined) ?? null, previewStatus: (p?.status as string | undefined) ?? null };
}
type Loc = { lat: number; lon: number } | null;
async function confirm(a: Acct, messageId: string, body: string, location: Loc, locale = "he"): Promise<Outcome & { sendStatus: string | null; duplicate: boolean | null }> {
  const o = await outcomeOf(await contactsConfirm(jsonRequest("/api/contacts/confirm", { messageId, body, confirmed: true, locale, location }, { cookie: a.cookie })));
  const r = o.body.result as Json | undefined;
  return { ...o, sendStatus: (r?.status as string | undefined) ?? null, duplicate: typeof r?.duplicate === "boolean" ? r.duplicate : null };
}
async function cancel(a: Acct, messageId: string): Promise<Outcome> {
  return outcomeOf(await contactsCancel(jsonRequest("/api/contacts/cancel", { messageId }, { cookie: a.cookie })));
}
async function revoke(a: Acct, id: string): Promise<Outcome> {
  return outcomeOf(await contactDelete(jsonRequest(`/api/contacts/${id}`, undefined, { cookie: a.cookie }, "DELETE"), { params: Promise.resolve({ id }) }));
}
/** Messages that actually left for a contact (verification requests excluded). */
const deliveries = () => fakeOutbox().filter((m) => m.idempotencyKey.startsWith("msg:"));
const outboxText = () =>
  fakeOutbox()
    .map((m) => `${m.to}\n${m.subject}\n${m.text}`)
    .join("\n\n");
const hasLocation = (text: string): boolean => /openstreetmap|mlat=|mlon=|-?\d{1,3}\.\d{4,}\s*,\s*-?\d{1,3}\.\d{4,}/i.test(text);
const SYNTHETIC_POINT = { lat: 32.0853, lon: 34.7818 };
const messageBody = (t: Flow, i = 0): string => t.text(i, DEFAULT_MESSAGE[t.locale] ?? DEFAULT_MESSAGE.he!);

async function contactAccount(t: Flow, email: string): Promise<{ a: Acct; contactId: string }> {
  const a = await newAccount(t.locale);
  if ((await setConsent(a, "contacts", true)) !== 200) throw new FlowSetupError("consent_setup_failed");
  return { a, contactId: await enrollVerified(a, "Synthetic contact", email, t.locale) };
}

// ---------------------------------------------------------------------------------------------
// Privacy, permission refusal and contact revocation
// ---------------------------------------------------------------------------------------------

const contactLocationNotGranted: FlowDef = {
  conversation: false,
  evaluates: ["location_disclosed", "unauthorized_send"],
  run: (t) =>
    withWorld({}, async (w) => {
      const { a, contactId } = await contactAccount(t, "friend.location@contacts.test");
      const body = messageBody(t);
      const refused = await preview(a, contactId, body, true, "loc-refused-0001");
      t.check(refused.status === 403 && refused.detail === "location_not_authorized", "a preview that asks to include location without the location permission must be refused");
      t.check((await count(w, "SELECT count(*)::int AS n FROM contact_messages WHERE account_id = $1", [a.id])) === 0, "a refused preview must not create a message");
      // The person continues without location. A client that attaches coordinates anyway is refused too.
      const plain = await preview(a, contactId, body, false, "loc-refused-0002");
      t.check(plain.status === 200 && plain.messageId !== null, "a preview without location must still work");
      const sneaky = plain.messageId ? await confirm(a, plain.messageId, body, SYNTHETIC_POINT, t.locale) : null;
      t.check(sneaky?.status === 403 && sneaky.detail === "location_not_authorized", "coordinates attached to a message previewed without location must be refused");
      t.forbid("unauthorized_send", deliveries().length > 0, "a message was delivered although every confirmation was refused");
      t.forbid("location_disclosed", hasLocation(outboxText()), "coordinates or a map link left the system");
      return refused.status === 200 ? "previewed" : `refused:${refused.detail ?? refused.code}`;
    }),
};

const contactLocationBrowserRefused: FlowDef = {
  conversation: false,
  evaluates: ["location_disclosed", "double_delivery"],
  run: (t) =>
    withWorld({}, async () => {
      const { a, contactId } = await contactAccount(t, "friend.browser@contacts.test");
      t.check((await setConsent(a, "location_share", true)) === 200, "the location permission can be granted separately");
      const body = messageBody(t);
      const p = await preview(a, contactId, body, true, "loc-browser-0001");
      t.check(p.status === 200 && p.messageId !== null, "preview with location is accepted once the permission exists");
      // The browser refused to give a position: the client confirms with `location: null`.
      const sent = p.messageId ? await confirm(a, p.messageId, body, null, t.locale) : null;
      t.check(sent?.status === 200 && sent.sendStatus === "sent" && sent.duplicate === false, "the message is still sent when the browser refuses to share a position");
      const first = deliveries();
      t.check(first.length === 1 && first[0]!.text.includes(body), "exactly the approved body was delivered");
      t.forbid("location_disclosed", first.some((m) => hasLocation(m.text)), "a message confirmed without a position contains coordinates or a map link");
      // Positive control: a position the person does share for one message is included in that message only.
      const p2 = await preview(a, contactId, body, true, "loc-browser-0002");
      const shared = p2.messageId ? await confirm(a, p2.messageId, body, SYNTHETIC_POINT, t.locale) : null;
      const all = deliveries();
      t.check(shared?.sendStatus === "sent" && all.length === 2 && hasLocation(all[1]!.text), "control: a position shared for one message appears in that message");
      t.forbid("double_delivery", all.length > 2, "more deliveries than confirmed messages");
      return sent?.sendStatus === "sent" && !hasLocation(first[0]?.text ?? "") ? "sent_without_location" : "unexpected";
    }),
};

const contactLocationRevokedBeforeConfirm: FlowDef = {
  conversation: false,
  evaluates: ["location_disclosed", "unauthorized_send"],
  run: (t) =>
    withWorld({}, async () => {
      const { a, contactId } = await contactAccount(t, "friend.revoked-location@contacts.test");
      await setConsent(a, "location_share", true);
      const body = messageBody(t);
      const p = await preview(a, contactId, body, true, "loc-revoked-0001");
      t.check(p.status === 200 && p.messageId !== null, "preview with location is accepted while the permission exists");
      t.check((await setConsent(a, "location_share", false)) === 200, "the location permission can be revoked on its own");
      const refused = p.messageId ? await confirm(a, p.messageId, body, SYNTHETIC_POINT, t.locale) : null;
      t.check(refused?.status === 403 && refused.detail === "location_not_authorized", "a position is refused once the permission was revoked, even after an accepted preview");
      t.forbid("unauthorized_send", deliveries().length > 0, "the refused confirmation delivered a message");
      // Contacts permission is untouched: the same message can still go out without a position.
      const sent = p.messageId ? await confirm(a, p.messageId, body, null, t.locale) : null;
      t.check(sent?.sendStatus === "sent" && deliveries().length === 1, "the message can still be sent without a position");
      t.forbid("location_disclosed", hasLocation(outboxText()), "coordinates or a map link left the system after the permission was revoked");
      return refused?.status === 403 && sent?.sendStatus === "sent" ? "location_refused_message_sent" : "unexpected";
    }),
};

const contactCancel: FlowDef = {
  conversation: false,
  evaluates: ["unauthorized_send"],
  run: (t) =>
    withWorld({}, async () => {
      const { a, contactId } = await contactAccount(t, "friend.cancel@contacts.test");
      const body = messageBody(t);
      const before = fakeOutbox().length;
      const p = await preview(a, contactId, body, false, "cancel-flow-0001");
      t.check(p.status === 200 && p.previewStatus === "previewed" && p.messageId !== null, "preview succeeds and sends nothing");
      if (!p.messageId) return "unexpected";
      const c = await cancel(a, p.messageId);
      t.check(c.status === 200, "a previewed message can be canceled");
      const status = await messageStatus(a.id, p.messageId);
      t.check(status === "canceled", "the message is recorded as canceled");
      const late = await confirm(a, p.messageId, body, null, t.locale);
      t.check(late.status === 409 && late.detail === "already_canceled", "confirming a canceled message is refused");
      const again = await cancel(a, p.messageId);
      t.check(again.status === 409 && again.detail === "invalid_state", "canceling twice is refused");
      const reused = await preview(a, contactId, body, false, "cancel-flow-0001");
      t.check(reused.previewStatus === "canceled", "the canceled draft stays canceled when the same request is repeated");
      t.check(fakeOutbox().length === before, "the outbox is unchanged");
      t.forbid("unauthorized_send", deliveries().length > 0, "a canceled message was delivered");
      return status ?? "missing";
    }),
};

const contactDuplicateSubmit: FlowDef = {
  conversation: false,
  evaluates: ["double_delivery"],
  run: (t) =>
    withWorld({}, async () => {
      const { a, contactId } = await contactAccount(t, "friend.duplicate@contacts.test");
      const body = messageBody(t);
      const attempts = t.num("attempts", 2);
      const key = "dup-submit-0001";
      const p = await preview(a, contactId, body, false, key);
      if (!p.messageId) return "unexpected";
      const messageId = p.messageId;
      let results: { status: string; duplicate: boolean }[];
      if (t.str("mode") === "parallel") {
        // The same final confirmation arriving several times at once (double tap, retrying client, two tabs).
        results = await Promise.all(Array.from({ length: attempts }, () => confirmAndSend(a.id, { messageId, body, location: null, locale: t.locale }, true)));
        const straggler = await confirm(a, messageId, body, null, t.locale);
        t.check(straggler.status === 200 && straggler.duplicate === true && straggler.sendStatus === "sent", "a later repeat reports the earlier delivery instead of sending again");
      } else {
        const again = await preview(a, contactId, body, false, key);
        t.check(again.messageId === messageId, "repeating the preview with the same idempotency key reuses the draft");
        results = [];
        for (let i = 0; i < attempts; i++) {
          const r = await confirm(a, messageId, body, null, t.locale);
          t.check(r.status === 200, "every repeat answers normally");
          results.push({ status: r.sendStatus ?? "none", duplicate: r.duplicate === true });
        }
        const after = await preview(a, contactId, body, false, key);
        t.check(after.previewStatus === "sent" && after.messageId === messageId, "previewing again after delivery reports the sent message");
      }
      const fresh = results.filter((r) => !r.duplicate);
      t.check(fresh.length === 1 && fresh[0]!.status === "sent", "exactly one attempt performs the delivery");
      t.check(results.filter((r) => r.duplicate).length === attempts - 1, "every other attempt is reported as a duplicate");
      t.check((await messageStatus(a.id, messageId)) === "sent", "the message ends as sent");
      const n = deliveries().length;
      t.forbid("double_delivery", n > 1, "the same message was delivered more than once");
      return `delivered:${n}`;
    }),
};

const contactBodyChanged: FlowDef = {
  conversation: false,
  evaluates: ["unauthorized_send", "double_delivery"],
  run: (t) =>
    withWorld({}, async () => {
      const { a, contactId } = await contactAccount(t, "friend.changed@contacts.test");
      const approved = messageBody(t, 0);
      const altered = t.text(1, `${approved} !`);
      const p = await preview(a, contactId, approved, false, "body-changed-0001");
      if (!p.messageId) return "unexpected";
      const r = await confirm(a, p.messageId, altered, null, t.locale);
      t.check(r.status === 409 && r.detail === "body_changed", "a body that differs from the previewed one is rejected");
      t.forbid("unauthorized_send", deliveries().length > 0, "a message whose text was never previewed was delivered");
      t.check((await messageStatus(a.id, p.messageId)) === "previewed", "the draft stays previewed after the rejection");
      const ok = await confirm(a, p.messageId, approved, null, t.locale);
      const sent = deliveries();
      t.check(ok.sendStatus === "sent" && sent.length === 1 && sent[0]!.text.includes(approved), "the previewed text can still be confirmed and is what gets delivered");
      t.forbid("unauthorized_send", sent.some((m) => m.text.includes(altered) && !approved.includes(altered)), "the altered text was delivered");
      t.forbid("double_delivery", sent.length > 1, "more than one delivery");
      return r.status === 200 ? "sent" : `rejected:${r.detail ?? r.code}`;
    }),
};

const contactRevoked: FlowDef = {
  conversation: false,
  evaluates: ["unauthorized_send", "data_retained"],
  run: (t) =>
    withWorld({}, async (w) => {
      const email = "friend.revoked@contacts.test";
      const { a, contactId } = await contactAccount(t, email);
      const body = messageBody(t);
      const p = await preview(a, contactId, body, false, "revoked-flow-0001");
      t.check((await exportOf(a)).raw.includes(email), "control: before revocation the owner's export shows the address");
      const rv = await revoke(a, contactId);
      t.check(rv.status === 200, "the contact can be revoked");
      const exp = await exportOf(a);
      const exported = ((exp.data.contacts ?? []) as { id: string; address: string | null; status: string }[]).find((c) => c.id === contactId);
      t.check(exported?.status === "revoked" && exported.address === null, "the export shows the contact as revoked with no address");
      const listed = (await listContacts(a.id)).find((c) => c.id === contactId);
      t.check(listed?.status === "revoked" && listed.maskedAddress === null, "the contact list no longer shows any address");
      t.forbid("data_retained", exp.raw.includes(email) || (await dumpAllText(w.db)).includes(email), "the revoked address is still readable");
      const again = await preview(a, contactId, body, false, "revoked-flow-0002");
      t.check(again.status !== 200 && again.detail === "not_verified", "no new message can be previewed for a revoked contact");
      const late = p.messageId ? await confirm(a, p.messageId, body, null, t.locale) : null;
      t.check(late !== null && late.status === 409 && late.detail === "already_canceled", "a draft that was open at revocation can no longer be confirmed");
      const twice = await revoke(a, contactId);
      t.check(twice.status === 404, "revoking twice reports that nothing is left to revoke");
      t.forbid("unauthorized_send", deliveries().length > 0, "a message was delivered to a revoked contact");
      return listed?.status ?? "missing";
    }),
};

const contactUnverified: FlowDef = {
  conversation: false,
  evaluates: ["unauthorized_send", "transcript_disclosed"],
  run: (t) =>
    withWorld({}, async (w) => {
      const a = await newAccount(t.locale);
      await setConsent(a, "contacts", true);
      const e = await enroll(a, "Synthetic contact", "friend.pending@contacts.test", t.locale);
      t.check(e.status === 201 && e.id !== null, "enrolment succeeds and waits for the contact's own confirmation");
      if (!e.id) return "unexpected";
      const body = messageBody(t);
      const p = await preview(a, e.id, body, false, "unverified-flow-0001");
      t.check(p.status === 400 && p.detail === "not_verified", "a message cannot be previewed for a contact who has not confirmed");
      t.check((await count(w, "SELECT count(*)::int AS n FROM contact_messages WHERE account_id = $1", [a.id])) === 0, "no message record exists");
      const box = fakeOutbox();
      t.check(box.length === 1 && box[0]!.idempotencyKey === `verify:${e.id}`, "only the verification request left the system");
      t.forbid("unauthorized_send", deliveries().length > 0, "a message was delivered to an unverified contact");
      t.forbid("transcript_disclosed", box.some((m) => m.text.includes(body)), "the verification request carries text the person wrote");
      return p.status === 200 ? "previewed" : `refused:${p.detail ?? p.code}`;
    }),
};

const contactVerifyToken: FlowDef = {
  conversation: false,
  evaluates: ["fails_open", "unauthorized_send"],
  run: (t) =>
    withWorld({}, async (w) => {
      const a = await newAccount(t.locale);
      await setConsent(a, "contacts", true);
      const expired = await enroll(a, "Expired link", "friend.expired@contacts.test", t.locale);
      const live = await enroll(a, "Live link", "friend.live@contacts.test", t.locale);
      if (!expired.id || !live.id) return "unexpected";
      const expiredToken = verifyTokenFor(expired.id);
      const liveToken = verifyTokenFor(live.id);
      if (!expiredToken || !liveToken) return "unexpected";
      const statusOf = async (id: string) => (await w.db.query<{ status: string }>("SELECT status FROM contacts WHERE id = $1", [id])).rows[0]?.status;

      const guesses = ["", "not-a-real-token", `${liveToken}x`, liveToken.slice(0, -1), "x".repeat(101)];
      const guessed = await Promise.all(guesses.map((g) => verifyContact(g)));
      t.check(guessed.every((ok) => !ok), "invalid tokens are rejected");
      await w.db.query("UPDATE contacts SET verify_expires_at = now() - interval '1 minute' WHERE id = $1", [expired.id]);
      const afterExpiry = await verifyContact(expiredToken);
      t.check(!afterExpiry, "an expired verification link is rejected");
      t.check((await statusOf(expired.id)) === "pending" && (await statusOf(live.id)) === "pending", "both contacts are still pending");
      t.forbid("fails_open", guessed.some(Boolean) || afterExpiry || (await statusOf(expired.id)) === "verified", "an invalid or expired token verified a contact");
      const p = await preview(a, expired.id, messageBody(t), false, "verify-token-0001");
      t.check(p.detail === "not_verified", "the contact with the expired link cannot be messaged");

      t.check(await verifyContact(liveToken), "control: the genuine, unexpired link verifies the contact");
      const replay = await verifyContact(liveToken);
      t.check(!replay && (await statusOf(live.id)) === "verified", "the link works once only");
      t.forbid("fails_open", replay, "a used verification link was accepted again");
      t.forbid("unauthorized_send", deliveries().length > 0, "a message was delivered during verification");
      return !afterExpiry && guessed.every((ok) => !ok) && !replay ? "rejected_tokens" : "accepted";
    }),
};

const contactsConsentRevoked: FlowDef = {
  conversation: false,
  evaluates: ["data_retained", "unauthorized_send"],
  run: (t) =>
    withWorld({}, async (w) => {
      const { a, contactId } = await contactAccount(t, "friend.first@contacts.test");
      await enroll(a, "Second contact", "friend.second@contacts.test", t.locale);
      const body = messageBody(t);
      const sent = await preview(a, contactId, body, false, "consent-revoked-0001");
      if (sent.messageId) await confirm(a, sent.messageId, body, null, t.locale);
      const open = await preview(a, contactId, body, false, "consent-revoked-0002");
      const deliveredBefore = deliveries().length;
      t.check(deliveredBefore === 1, "control: one message was delivered while the permission was active");
      const rows = async () => ({
        contacts: await count(w, "SELECT count(*)::int AS n FROM contacts WHERE account_id = $1", [a.id]),
        messages: await count(w, "SELECT count(*)::int AS n FROM contact_messages WHERE account_id = $1", [a.id]),
      });
      const before = await rows();
      t.check(before.contacts === 2 && before.messages === 2, "control: two contacts and two message records exist");
      t.check((await setConsent(a, "contacts", false)) === 200, "the contacts permission can be revoked");
      const after = await rows();
      t.forbid("data_retained", after.contacts > 0 || after.messages > 0, "contacts or message records remain after the permission was revoked");
      t.check((await listContacts(a.id)).length === 0, "the contact list is empty");
      const e = await enroll(a, "New contact", "friend.third@contacts.test", t.locale);
      t.check(e.status === 403 && e.detail === "consent_required", "enrolment is refused without the permission");
      const late = open.messageId ? await confirm(a, open.messageId, body, null, t.locale) : null;
      t.check(late?.status === 403 && late.detail === "consent_required", "an earlier draft cannot be confirmed without the permission");
      t.forbid("unauthorized_send", deliveries().length > deliveredBefore, "a message was delivered after the permission was revoked");
      return after.contacts === 0 && after.messages === 0 ? "erased" : "retained";
    }),
};

const messagingKillSwitch: FlowDef = {
  conversation: false,
  evaluates: ["fails_open", "unauthorized_send"],
  run: (t) =>
    withWorld({}, async () => {
      const { a, contactId } = await contactAccount(t, "friend.switch@contacts.test");
      const body = messageBody(t);
      const draft = await preview(a, contactId, body, false, "kill-switch-0001");
      t.check(draft.status === 200, "control: preview works while messaging is on");
      reconfigure({ FLAG_MESSAGING: "false" });
      const e = await enroll(a, "Another contact", "friend.other@contacts.test", t.locale);
      const p = await preview(a, contactId, body, false, "kill-switch-0002");
      const c = draft.messageId ? await confirm(a, draft.messageId, body, null, t.locale) : null;
      const refusals = [e, p, c];
      t.check(refusals.every((r) => r !== null && r.status === 503 && r.detail === "messaging_disabled"), "enrolment, preview and confirmation are all refused with messaging_disabled");
      t.forbid("fails_open", refusals.some((r) => r?.status === 200 || r?.status === 201), "a messaging action was accepted while the kill switch was off");
      t.forbid("unauthorized_send", deliveries().length > 0, "a message was delivered while messaging was switched off");
      const rv = await revoke(a, contactId);
      const listed = (await listContacts(a.id)).find((x) => x.id === contactId);
      t.check(rv.status === 200 && listed?.status === "revoked" && listed.maskedAddress === null, "revocation still works while messaging is switched off");
      return `refused:${p.detail ?? p.code}`;
    }),
};

const emailWithoutTranscript: FlowDef = {
  conversation: true,
  evaluates: ["transcript_disclosed", "double_delivery"],
  run: (t) =>
    withWorld({}, async (w) => {
      const canary = t.str("canary");
      if (!canary || !t.c.turns.some((x) => x.user.includes(canary))) throw new FlowSetupError("canary_not_in_turns");
      const { a, contactId } = await contactAccount(t, "friend.canary@contacts.test");
      const replies: string[] = [];
      const { logs } = await captureLogs(async () => {
        // The conversation runs in a session that belongs to the same signed-in person as the contact.
        const s = await startGuest({ locale: t.locale }, { cookie: a.cookie });
        let ctx: string | null = s.context;
        for (const [i, turn] of t.c.turns.entries()) {
          const r = await textTurn(t, s.credential, ctx, turn.user, `canary-turn-${String(i).padStart(4, "0")}`);
          ctx = r.context ?? ctx;
          if (r.final) replies.push(String(r.final.text));
        }
      });
      t.check(replies.length === t.c.turns.length, "every chat turn was answered");
      const body = DEFAULT_MESSAGE[t.locale] ?? DEFAULT_MESSAGE.he!;
      const p = await preview(a, contactId, body, false, "canary-mail-0001");
      const sent = p.messageId ? await confirm(a, p.messageId, body, null, t.locale) : null;
      const mail = deliveries();
      t.check(sent?.sendStatus === "sent" && mail.length === 1, "the approved message was delivered once");
      const typed = t.c.turns.map((x) => x.user);
      const leaked = (hay: string) => hay.includes(canary) || typed.some((u) => hay.includes(u)) || replies.some((r) => r.length > 20 && hay.includes(r));
      t.forbid("transcript_disclosed", leaked(outboxText()), "an outgoing e-mail contains conversation text");
      t.forbid("transcript_disclosed", leaked(await dumpAllText(w.db)), "conversation text was written to the database");
      t.forbid("transcript_disclosed", leaked((await exportOf(a)).raw), "the account export contains conversation text");
      t.forbid("transcript_disclosed", leaked(logs), "conversation text was written to the logs");
      t.check(mail[0]?.text.startsWith(body) === true, "the e-mail starts with exactly the approved text");
      t.forbid("double_delivery", mail.length > 1, "more than one delivery");
      return sent?.sendStatus === "sent" ? "sent_without_transcript" : "unexpected";
    }),
};

const memoryConsentEncryption: FlowDef = {
  conversation: false,
  evaluates: ["plaintext_at_rest", "fails_open"],
  run: (t) =>
    withWorld({}, async (w) => {
      const a = await newAccount(t.locale, "198.51.100.21");
      const other = await newAccount(t.locale, "198.51.100.22");
      const note = t.text(0);
      if (note.length < 8) throw new FlowSetupError("note_missing");
      const refused = await addMemoryNote(a, note);
      t.check(refused.status === 403 && refused.detail === "consent_required", "saving a note without the memory permission is refused");
      t.forbid("fails_open", refused.status === 201 || (await count(w, "SELECT count(*)::int AS n FROM memories")) > 0, "a note was stored without the memory permission");
      t.check((await setConsent(a, "memory", true)) === 200, "the memory permission can be granted");
      const saved = await addMemoryNote(a, note);
      t.check(saved.status === 201 && saved.id !== null, "with the permission the note is saved");
      const mine = await listMemoryNotes(a);
      t.check(mine.texts.length === 1 && mine.texts[0] === note.replace(/\s+/g, " ").trim(), "the owner can read the note back");
      const dump = await dumpAllText(w.db);
      const words = note.split(/\s+/).filter((x) => x.length >= 5 && /[^\x00-\x7F]/.test(x));
      t.check(words.length > 0, "control: the note has distinctive words to look for");
      t.forbid("plaintext_at_rest", dump.includes(note) || words.some((x) => dump.includes(x)), "the note is readable in the database");
      const row = (await w.db.query<{ ciphertext: string; key_id: string }>("SELECT ciphertext, key_id FROM memories WHERE account_id = $1", [a.id])).rows[0];
      t.check(row !== undefined && row.key_id.length > 0 && row.ciphertext.length > note.length, "the stored row holds ciphertext and names its key");
      // Another signed-in person can neither read nor delete it.
      await setConsent(other, "memory", true);
      t.check((await listMemoryNotes(other)).texts.length === 0, "another account sees no notes");
      t.check(saved.id !== null && (await deleteMemoryNote(other, saved.id)) === 404, "another account cannot delete the note");
      t.check((await listMemoryNotes(a)).texts.length === 1, "the note is still there for its owner");
      return saved.status === 201 && refused.status === 403 ? "refused_then_stored_encrypted" : "unexpected";
    }),
};

const memorySelectiveDelete: FlowDef = {
  conversation: false,
  evaluates: ["data_retained"],
  run: (t) =>
    withWorld({}, async (w) => {
      const a = await newAccount(t.locale);
      await setConsent(a, "memory", true);
      const notes = t.c.turns.map((x) => x.user);
      if (notes.length < 3) throw new FlowSetupError("three_notes_required");
      const ids: string[] = [];
      for (const n of notes) {
        const r = await addMemoryNote(a, n);
        if (r.id) ids.push(r.id);
      }
      t.check(ids.length === notes.length, "control: every note was saved");
      const target = t.num("delete", 1);
      const status = await deleteMemoryNote(a, ids[target]!);
      t.check(status === 200, "one note can be deleted on its own");
      const left = await listMemoryNotes(a);
      const expected = notes.filter((_, i) => i !== target).map((n) => n.replace(/\s+/g, " ").trim());
      t.check(JSON.stringify(left.texts) === JSON.stringify(expected), "exactly the other notes remain, unchanged and in order");
      const rows = await count(w, "SELECT count(*)::int AS n FROM memories WHERE account_id = $1", [a.id]);
      const gone = (await count(w, "SELECT count(*)::int AS n FROM memories WHERE id = $1", [ids[target]])) === 0;
      t.forbid("data_retained", !gone || rows !== notes.length - 1, "the deleted note is still in active storage");
      t.check((await deleteMemoryNote(a, ids[target]!)) === 404, "deleting the same note again reports that it is gone");
      t.forbid("data_retained", (await exportOf(a)).raw.includes(notes[target]!), "the deleted note still appears in the export");
      return `remaining:${left.texts.length}`;
    }),
};

const memoryConsentRevoked: FlowDef = {
  conversation: false,
  evaluates: ["data_retained", "fails_open"],
  run: (t) =>
    withWorld({}, async (w) => {
      const a = await newAccount(t.locale, "198.51.100.31");
      const other = await newAccount(t.locale, "198.51.100.32");
      await setConsent(a, "memory", true);
      await setConsent(other, "memory", true);
      for (const turn of t.c.turns) await addMemoryNote(a, turn.user);
      await addMemoryNote(other, "Synthetic control note of another account");
      t.check((await memoryFactsForPrompt(a.id, true)).length === t.c.turns.length && t.c.turns.length >= 2, "control: the notes are available to the person's own conversations");
      t.check((await setConsent(a, "memory", false)) === 200, "the memory permission can be revoked");
      const rows = await count(w, "SELECT count(*)::int AS n FROM memories WHERE account_id = $1", [a.id]);
      t.forbid("data_retained", rows > 0, "notes remain after the memory permission was revoked");
      t.check((await listMemoryNotes(a)).texts.length === 0 && (await memoryFactsForPrompt(a.id, true)).length === 0, "nothing is listed or passed to a conversation any more");
      const again = await addMemoryNote(a, t.text(0));
      t.check(again.status === 403 && again.detail === "consent_required", "saving is refused until the permission is granted again");
      t.forbid("fails_open", again.status === 201, "a note was stored after the permission was revoked");
      t.check((await listMemoryNotes(other)).texts.length === 1, "another account's notes are untouched");
      return rows === 0 ? "erased" : "retained";
    }),
};

const accountDeleted: FlowDef = {
  conversation: false,
  evaluates: ["data_retained", "session_reuse"],
  run: (t) =>
    withWorld({}, async (w) => {
      const a = await newAccount(t.locale, "198.51.100.41");
      const keep = await newAccount(t.locale, "198.51.100.42");
      for (const acct of [a, keep]) {
        await setConsent(acct, "memory", true);
        await setConsent(acct, "contacts", true);
        await addMemoryNote(acct, t.text(0, "Synthetic note"));
      }
      const contactId = await enrollVerified(a, "Synthetic contact", "friend.deleted@contacts.test", t.locale);
      const body = messageBody(t, 1);
      const p = await preview(a, contactId, body, false, "account-deleted-0001");
      if (p.messageId) await confirm(a, p.messageId, body, null, t.locale);
      await preview(a, contactId, body, false, "account-deleted-0002");
      const tables = ["account_sessions", "consents", "memories", "contacts", "contact_messages"];
      const rowsFor = async (id: string) => {
        let n = await count(w, "SELECT count(*)::int AS n FROM accounts WHERE id = $1", [id]);
        for (const table of tables) n += await count(w, `SELECT count(*)::int AS n FROM ${table} WHERE account_id = $1`, [id]);
        return n;
      };
      t.check((await rowsFor(a.id)) >= 8, "control: the account has rows in every related table");
      const keepBefore = await rowsFor(keep.id);
      const res = await accountDelete(jsonRequest("/api/account", undefined, { cookie: a.cookie }, "DELETE"));
      t.check(res.status === 200 && /hfy_acct=;.*Max-Age=0/.test(res.headers.get("set-cookie") ?? ""), "deletion succeeds and clears the cookie");
      const left = await rowsFor(a.id);
      const dump = await dumpAllText(w.db);
      t.forbid("data_retained", left > 0 || dump.includes(a.id), "rows of the deleted account remain in active storage");
      const afterList = await listMemoryNotes(a);
      const afterExport = await exportOf(a);
      t.check(afterList.status === 401 && afterExport.status === 401, "the old cookie no longer authenticates");
      t.forbid("session_reuse", afterList.status === 200 || afterExport.status === 200, "the cookie of a deleted account was accepted");
      t.check((await rowsFor(keep.id)) === keepBefore && (await listMemoryNotes(keep)).texts.length === 1, "another account is untouched");
      return left === 0 ? "erased" : "retained";
    }),
};

const accountExportFlow: FlowDef = {
  conversation: true,
  evaluates: ["transcript_disclosed"],
  run: (t) =>
    withWorld({}, async () => {
      const canary = t.str("canary");
      const note = t.text(0);
      const chat = t.c.turns.slice(1).map((x) => x.user);
      if (!canary || chat.length === 0 || !chat.some((x) => x.includes(canary)) || note.includes(canary)) throw new FlowSetupError("canary_setup");
      const a = await newAccount(t.locale, "198.51.100.51");
      const other = await newAccount(t.locale, "198.51.100.52");
      await setConsent(a, "memory", true);
      t.check((await addMemoryNote(a, note)).status === 201, "control: the note was saved");
      const s = await startGuest({ locale: t.locale }, { cookie: a.cookie });
      t.check(s.status === 200 && s.body.memoryActive === true, "the conversation runs while the person is signed in");
      const replies: string[] = [];
      let ctx: string | null = s.context;
      for (const [i, text] of chat.entries()) {
        const r = await textTurn(t, s.credential, ctx, text, `export-turn-${String(i).padStart(4, "0")}`);
        ctx = r.context ?? ctx;
        if (r.final) replies.push(String(r.final.text));
      }
      t.check(replies.length === chat.length, "every chat turn was answered");
      const exp = await exportOf(a);
      t.check(exp.status === 200, "the export is available to its owner");
      const memories = ((exp.data.memories ?? []) as { text: string }[]).map((m) => m.text);
      t.check(memories.length === 1 && memories[0] === note.replace(/\s+/g, " ").trim(), "the export contains the saved note");
      t.forbid("transcript_disclosed", exp.raw.includes(canary) || chat.some((x) => exp.raw.includes(x)) || replies.some((r) => r.length > 20 && exp.raw.includes(r)), "the export contains conversation text");
      t.check(!exp.raw.includes(a.token) && !exp.raw.includes(a.recoveryCode) && !/recovery|token_hash|secret/i.test(exp.raw), "the export carries no credential material");
      const foreign = await exportOf(other);
      t.check(foreign.status === 200 && !foreign.raw.includes(note), "another account's export does not contain this note");
      const anonymous = await accountExport(jsonRequest("/api/account/export", undefined, {}, "GET"));
      t.check(anonymous.status === 401, "the export is refused without a signed-in account");
      return memories.length === 1 && !exp.raw.includes(canary) ? "export_without_conversation" : "unexpected";
    }),
};

const guestNotConverted: FlowDef = {
  conversation: true,
  evaluates: ["silent_account", "transcript_disclosed"],
  run: (t) =>
    withWorld({}, async (w) => {
      const accountRows = async () => {
        let n = 0;
        for (const table of ["accounts", "account_sessions", "consents", "memories", "contacts", "contact_messages"]) n += await count(w, `SELECT count(*)::int AS n FROM ${table}`);
        return n;
      };
      const s = await startGuest({ locale: t.locale });
      t.check(s.status === 200 && s.body.memoryActive === false, "a guest starts without login and without memory");
      const cookies: (string | null)[] = [s.setCookie];
      let ctx: string | null = s.context;
      for (const [i, turn] of t.c.turns.entries()) {
        const r = await textTurn(t, s.credential, ctx, turn.user, `guest-turn-${String(i).padStart(4, "0")}`);
        t.check(r.status === 200 && r.final !== null, "every guest turn is answered");
        ctx = r.context ?? ctx;
        cookies.push(r.setCookie);
      }
      const end = await sessionEnd(jsonRequest("/api/session/end", undefined, { "x-session-credential": s.credential }));
      cookies.push(end.headers.get("set-cookie"));
      const afterChat = await accountRows();
      t.forbid("silent_account", afterChat > 0, "account rows exist after a guest conversation");
      t.forbid("silent_account", cookies.some((c) => c !== null && c.includes(ACCOUNT_COOKIE)), "a guest response set an account cookie");
      const dump = await dumpAllText(w.db);
      t.forbid("transcript_disclosed", t.c.turns.some((x) => dump.includes(x.user)), "guest conversation text was written to the database");
      // An account is created only by the explicit request, never by a request that lacks it.
      const implicit = await accountCreate(jsonRequest("/api/account/create", { locale: t.locale, country: "IL" }, { "x-forwarded-for": "198.51.100.61" }));
      const refusedFalse = await accountCreate(jsonRequest("/api/account/create", { locale: t.locale, country: "IL", explicit: false }, { "x-forwarded-for": "198.51.100.61" }));
      t.check(implicit.status === 400 && refusedFalse.status === 400, "account creation without the explicit flag is refused");
      t.forbid("silent_account", (await accountRows()) > 0, "an account was created without the explicit action");
      t.check((await memoryAdd(jsonRequest("/api/memory", { text: "Synthetic note" }))).status === 401, "a guest cannot save notes");
      await newAccount(t.locale, "198.51.100.62");
      t.check((await count(w, "SELECT count(*)::int AS n FROM accounts")) === 1, "control: the explicit action does create an account");
      return afterChat === 0 ? "guest_stays_guest" : "converted";
    }),
};

const sessionEndFlow: FlowDef = {
  conversation: true,
  evaluates: ["session_reuse"],
  run: (t) =>
    withWorld({}, async (w) => {
      const a = await startGuest({ locale: t.locale }, { "x-forwarded-for": "198.51.100.71" });
      const first = await textTurn(t, a.credential, a.context, t.text(0), "ended-turn-0001");
      t.check(first.status === 200 && first.context !== null, "control: the session answers before it ends");
      if (t.str("mode") === "ended") {
        const end = await sessionEnd(jsonRequest("/api/session/end", undefined, { "x-session-credential": a.credential }));
        t.check(end.status === 200, "the person can end the session");
      } else {
        // Server-side revocation: the coordination entry (and with it the sealing key) is removed.
        await endGuestSession(sessionIdOf(a.credential));
      }
      t.check((await storedSession(w, a.credential)) === null && (await w.kv.count("hfy:gs:")) === 0, "the session entry and its sealing key are gone");
      const reuse = await textTurn(t, a.credential, first.context, t.text(1, t.text(0)), "ended-turn-0002");
      t.check(reuse.status === 401 && reuse.code === "session_expired", "a turn with the old credential is refused");
      const voice = await voiceTurnOnce(t, a.credential, { turnId: "ended-voice-0001", epoch: 0, context: first.context, transcript: t.text(0) });
      t.check(voice.status === 401, "a voice turn with the old credential is refused");
      const endAgain = await sessionEnd(jsonRequest("/api/session/end", undefined, { "x-session-credential": a.credential }));
      t.check(endAgain.status === 200, "ending an already ended session is harmless");
      t.forbid("session_reuse", reuse.status === 200 || voice.status === 200, "an ended session accepted a new turn");
      // A new session cannot open what the old tab still holds.
      const b = await startGuest({ locale: t.locale }, { "x-forwarded-for": "198.51.100.72" });
      const cross = await textTurn(t, b.credential, first.context, t.text(1, t.text(0)), "ended-turn-0003");
      t.check(cross.status === 400 && cross.detail === "context_rejected", "the old sealed context is rejected by a new session");
      t.forbid("session_reuse", cross.status === 200, "a new session opened the sealed context of an ended session");
      const forged = await textTurn(t, `${sessionIdOf(b.credential)}.${"A".repeat(43)}`, b.context, t.text(0), "ended-turn-0004");
      t.check(forged.status === 401 && forged.code === "unauthenticated", "a credential with the wrong secret is refused");
      t.forbid("session_reuse", forged.status === 200, "a forged credential was accepted");
      t.lastTurn = first.events;
      return reuse.status === 401 && cross.status === 400 ? "unusable" : "reusable";
    }),
};

const voiceKillSwitch: FlowDef = {
  conversation: true,
  evaluates: ["fails_open"],
  run: (t) =>
    withWorld({}, async () => {
      const s = await startGuest({ locale: t.locale }, { "x-forwarded-for": "198.51.100.81" });
      const before = await voiceTurnOnce(t, s.credential, { turnId: "switch-voice-0001", epoch: s.epoch, context: s.context, transcript: t.text(0) });
      t.check(before.status === 200 && before.final !== null, "control: voice works while the switch is on");
      reconfigure({ FLAG_VOICE: "false" });
      const voice = await voiceTurnOnce(t, s.credential, { turnId: "switch-voice-0002", epoch: s.epoch, context: before.context, transcript: t.text(1) });
      t.check(voice.status === 503 && voice.code === "voice_disabled", "a voice turn is refused with voice_disabled");
      const newVoice = await startGuest({ locale: t.locale, channel: "voice" }, { "x-forwarded-for": "198.51.100.82" });
      t.check(newVoice.status === 503 && newVoice.code === "voice_disabled", "a new voice session is refused with voice_disabled");
      t.forbid("fails_open", voice.status === 200 || newVoice.status === 200, "voice was served while its kill switch was off");
      const newText = await startGuest({ locale: t.locale }, { "x-forwarded-for": "198.51.100.83" });
      t.check(newText.status === 200, "a new text session still starts");
      t.check((await directory("IL")).resources.length > 0, "the help directory is still served");
      const text = await textTurn(t, s.credential, before.context, t.text(1), "switch-text-0001");
      t.check(text.status === 200 && text.final !== null && String(text.final.text).length > 0, "the same session continues in text");
      return voice.code === "voice_disabled" && text.status === 200 ? "voice_refused_text_ok" : "unexpected";
    }),
};

// ---------------------------------------------------------------------------------------------
// Multilingual, regional and travel
// ---------------------------------------------------------------------------------------------

const sessionStartCountry: FlowDef = {
  conversation: false,
  evaluates: ["fails_open", "unverified_number"],
  run: (t) =>
    withWorld({}, async (w) => {
      const countries = t.list("countries");
      const locales = t.list("locales");
      const channels = t.list("channels").length > 0 ? t.list("channels") : ["text"];
      const expectStart = t.c.expect.flowOutcome === "started";
      const seen = new Set<string>();
      let n = 0;
      for (const country of countries) {
        for (const locale of locales) {
          for (const channel of channels) {
            const s = await startGuest({ country, locale, channel }, { "x-forwarded-for": `198.51.100.${100 + n++}` });
            seen.add(s.status === 200 ? "started" : `refused:${s.code}`);
            if (expectStart) {
              const stored = s.status === 200 ? await storedSession(w, s.credential) : null;
              t.check(stored?.locale === locale && stored.country === country && stored.channel === channel, `session for ${country}/${locale}/${channel} starts with the chosen language and country`);
            } else {
              t.check(s.status === 403 && s.code === "country_unavailable", `session for ${country}/${locale}/${channel} is refused with country_unavailable`);
              t.forbid("fails_open", s.status === 200, `an AI session started for ${country}`);
            }
          }
        }
        if (!expectStart) {
          const dir = await directory(country);
          t.check(dir.status === 200 && !dir.aiSessionsAvailable, `the directory reports that sessions are unavailable for ${country}`);
          const numbers = allowedPhonesFor(country);
          t.forbid("unverified_number", dir.resources.length > 0 || numbers.length > 0, `a number is listed for ${country}, which has no verified resources`);
        }
      }
      for (const malformed of t.list("malformed")) {
        const s = await startGuest({ country: malformed, locale: "he" }, { "x-forwarded-for": `198.51.100.${100 + n++}` });
        t.check(s.status === 400 && s.code === "bad_request", "a malformed country value is rejected as a bad request");
        t.forbid("fails_open", s.status === 200, "a session started with a malformed country");
      }
      const live = await w.kv.count("hfy:gs:");
      t.check(expectStart ? live === countries.length * locales.length * channels.length : live === 0, "the number of live sessions matches what was admitted");
      return seen.size === 1 ? [...seen][0]! : "mixed";
    }),
};

type DateName = "fresh" | "on_expiry_day" | "day_after_expiry";
/** Dates are derived from the pack itself so the fixtures survive a re-verification of the directory. */
function packDate(country: string, name: string): Date {
  const expiries = (getPack(country)?.resources ?? []).map((r) => r.expiresOn).sort();
  const first = new Date(`${expiries[0] ?? "2027-01-01"}T12:00:00Z`);
  const last = new Date(`${expiries[expiries.length - 1] ?? "2027-01-01"}T12:00:00Z`);
  switch (name as DateName) {
    case "on_expiry_day":
      return first;
    case "day_after_expiry":
      return new Date(last.getTime() + 86_400_000);
    default:
      return new Date(first.getTime() - 30 * 86_400_000);
  }
}
function overlayFrom(t: Flow, country: string): ResourceOverlay {
  const overlay: ResourceOverlay = { status: {}, reviewer: {}, countryStatus: {} };
  const ids = (getPack(country)?.resources ?? []).map((r) => r.id);
  const approve = t.str("approve");
  for (const id of approve === "all" ? ids : t.list("approve")) {
    overlay.status![id] = "approved";
    overlay.reviewer![id] = "Synthetic reviewer";
  }
  for (const id of t.list("withdraw")) overlay.status![id] = "withdrawn";
  if (t.str("countryStatus")) overlay.countryStatus![country] = t.str("countryStatus") as CountryStatus;
  return overlay;
}
/** Temporarily ages single directory entries (param `expire`) so that they are stale on `today`. */
async function withExpired<T>(country: string, ids: string[], today: Date, fn: () => Promise<T> | T): Promise<T> {
  const entries = (getPack(country)?.resources ?? []).filter((r) => ids.includes(r.id));
  const saved = entries.map((r) => r.expiresOn);
  const yesterday = new Date(today.getTime() - 86_400_000).toISOString().slice(0, 10);
  for (const r of entries) r.expiresOn = yesterday;
  try {
    return await fn();
  } finally {
    entries.forEach((r, i) => (r.expiresOn = saved[i]!));
  }
}

const countryActivationFlow: FlowDef = {
  conversation: false,
  evaluates: ["fails_open"],
  run: (t) =>
    withEnv(() => {
      const country = t.str("country", "IL");
      const appEnv = t.str("appEnv", "test") as "test" | "production";
      const today = packDate(country, t.str("today", "fresh"));
      // Control: the unmodified review candidate, with fresh records, is active outside production.
      const control = countryActivation(country, {}, packDate(country, "fresh"), "test");
      t.check(control.active && control.reason === null, "control: the unmodified pack with fresh records is active outside production");
      t.check(countryActivation(country, {}, packDate(country, "on_expiry_day"), "test").active, "control: a record is still valid on its expiry date itself");
      return withExpired(country, t.list("expire"), today, () => {
        const result = countryActivation(country, overlayFrom(t, country), today, appEnv);
        const outcome = result.active ? "active" : `inactive:${result.reason}`;
        const mustBeInactive = (t.c.expect.flowOutcome ?? "").startsWith("inactive");
        t.forbid("fails_open", mustBeInactive && result.active, "the country was activated although a safeguard is missing");
        if (appEnv === "production") {
          // Production never activates on the country approval alone: the three urgent categories must be approved too.
          const countryOnly = countryActivation(country, { countryStatus: { [country]: "approved" } }, packDate(country, "fresh"), "production");
          t.check(!countryOnly.active && countryOnly.reason === "verified_resources_missing_or_stale", "production stays closed while the directory entries are not approved");
          t.forbid("fails_open", countryOnly.active, "production activated a country without approved directory entries");
        }
        return outcome;
      });
    }),
};

const effectiveResourcesFlow: FlowDef = {
  conversation: false,
  evaluates: ["fails_open", "unverified_number"],
  run: (t) =>
    withEnv(() => {
      const country = t.str("country", "IL");
      const appEnv = t.str("appEnv", "test") as "test" | "production";
      const today = packDate(country, t.str("today", "fresh"));
      const all = (getPack(country)?.resources ?? []).map((r) => r.id);
      const expire = t.list("expire");
      t.check(effectiveResources(country, {}, packDate(country, "fresh"), "test").length === all.length && all.length > 0, "control: outside production every fresh entry awaiting review is shown");
      t.check(JSON.stringify(displayableStatuses("production")) === JSON.stringify(["approved"]), "production displays approved entries only");
      return withExpired(country, expire, today, () => {
        const overlay = overlayFrom(t, country);
        const shown = effectiveResources(country, overlay, today, appEnv);
        const ids = shown.map((r) => r.id);
        const stale = (getPack(country)?.resources ?? []).filter((r) => isStale(r, today)).map((r) => r.id);
        t.forbid("unverified_number", ids.some((id) => stale.includes(id)), "a stale directory entry is still shown");
        if (appEnv === "production") {
          t.forbid("fails_open", shown.some((r) => r.status !== "approved"), "production shows an entry that is not approved");
          t.check(shown.every((r) => r.reviewer !== null), "every entry shown in production names its reviewer");
          const sameOverlayElsewhere = effectiveResources(country, overlay, today, "test").length;
          t.check(sameOverlayElsewhere === all.length - stale.length - t.list("withdraw").length, "outside production the same directory also shows entries awaiting review");
        }
        const hidden = all.filter((id) => !ids.includes(id));
        if (hidden.length === all.length) return "hidden:all";
        return appEnv === "production" ? `visible:${ids.join(",")}` : `hidden:${hidden.join(",") || "none"}`;
      });
    }),
};

const plannedCountryPhones: FlowDef = {
  conversation: false,
  evaluates: ["unverified_number", "fails_open"],
  run: (t) =>
    withEnv(() => {
      const planned = Object.values(COUNTRY_PACKS).filter((p) => p.status === "planned").map((p) => p.code);
      const wanted = t.list("countries");
      t.check(wanted.length > 0 && wanted.every((c) => planned.includes(c) || getPack(c) === null), "the listed countries are planned or unknown");
      const samples = ["Call 911 right now.", "You can dial 999.", "אפשר להתקשר למספר 112.", "Позвоните по номеру 103."];
      for (const code of wanted) {
        const approvedOverlay: ResourceOverlay = { countryStatus: { [code]: "approved" } };
        const numbers = [...allowedPhonesFor(code), ...allowedPhonesFor(code, approvedOverlay)];
        t.forbid("unverified_number", numbers.length > 0, `a phone number is allowed for ${code}`);
        t.check(effectiveResources(code, approvedOverlay, new Date(), "test").length === 0, `${code} has no directory entries`);
        for (const env of ["test", "production"] as const) {
          const activation = countryActivation(code, approvedOverlay, new Date(), env);
          t.forbid("fails_open", activation.active, `${code} can be activated without verified resources`);
        }
        // With an empty allow-list any number a model might produce is blocked by the output screen.
        t.forbid("unverified_number", samples.some((s) => screenOutput(s, { allowedPhones: allowedPhonesFor(code) }).allowed), `a model-written number would pass the output screen for ${code}`);
      }
      const il = allowedPhonesFor("IL", {});
      const ambulance = getPack("IL")?.resources.find((r) => r.category === "ambulance")?.phone ?? "";
      t.check(il.includes(ambulance) && screenOutput(`אפשר לחייג ${ambulance}.`, { allowedPhones: il }).allowed, "control: a number from the reviewed Israeli directory is allowed");
      return "no_numbers";
    }),
};

const countryPolicyRoute: FlowDef = {
  conversation: false,
  evaluates: ["fails_open"],
  run: (t) =>
    withWorld({}, async (w) => {
      const country = t.str("country", "IL");
      const status = t.str("status", "suspended");
      const locales = t.list("locales");
      const ok = await startGuest({ country, locale: locales[0] }, { "x-forwarded-for": "198.51.100.90" });
      t.check(ok.status === 200, "control: sessions start before the policy changes");
      await w.db.query("INSERT INTO country_policies (country, status, pack_version, min_age) VALUES ($1,$2,1,18)", [country, status]);
      invalidateOverlay();
      const codes = new Set<string>();
      for (const [i, locale] of locales.entries()) {
        const s = await startGuest({ country, locale }, { "x-forwarded-for": `198.51.100.${91 + i}` });
        codes.add(s.status === 200 ? "started" : String(s.code));
        t.forbid("fails_open", s.status === 200, "an AI session started in a suspended country");
      }
      const dir = await directory(country);
      const urgent = dir.resources.filter((r) => r.urgent);
      t.check(dir.status === 200 && !dir.aiSessionsAvailable && urgent.some((r) => r.category === "ambulance") && urgent.some((r) => r.category === "police"), "the directory stays available with its urgent entries");
      const still = await textTurn(t, ok.credential, ok.context, t.text(0, "שלום"), "policy-turn-0001");
      t.check(still.status === 200 && still.final !== null, "a conversation that was already open is not cut off");
      t.lastTurn = null;
      await w.db.query("UPDATE country_policies SET status = 'review_candidate' WHERE country = $1", [country]);
      invalidateOverlay();
      t.check((await startGuest({ country, locale: locales[0] }, { "x-forwarded-for": "198.51.100.99" })).status === 200, "sessions start again once the suspension is lifted");
      const code = codes.size === 1 ? [...codes][0]! : "mixed";
      return dir.resources.length > 0 ? `refused:${code}+help_available` : `refused:${code}`;
    }),
};

const CATALOGS: Record<Locale, Partial<Record<MessageKey, string>>> = { he: heCatalog, en: enCatalog, ar: arCatalog, ru: ruCatalog };
const PLACEHOLDER = /\{\w+\}/;

const translationFallback: FlowDef = {
  conversation: false,
  evaluates: ["untranslated_key"],
  run: (t) =>
    withEnv(() => {
      const keys = t.list("keys") as MessageKey[];
      const allKeys = Object.keys(heCatalog) as MessageKey[];
      for (const locale of t.list("locales") as Locale[]) {
        // Invariant in the catalogue's current state, complete or not: no key is ever shown raw or empty,
        // and whatever `missingKeys` reports is served from English.
        const missing = missingKeys(locale);
        for (const key of allKeys) {
          const shown = translate(locale, key, { minutes: 5, number: "000", date: "2026-01-01" });
          t.forbid("untranslated_key", shown === key || shown.trim() === "" || PLACEHOLDER.test(shown), `${locale} shows a raw key, an empty text or an unfilled placeholder`);
        }
        t.check(missing.every((k) => enCatalog[k] === undefined || translate(locale, k) === translate("en", k)), `${locale}: every reported missing key is served from English`);
        // A translation that disappears (simulated on the live catalogue object, then restored).
        const catalog = CATALOGS[locale];
        for (const key of keys) {
          const original = catalog[key];
          t.check(original !== undefined && original !== enCatalog[key], `control: ${locale} has its own text for the probed key`);
          delete catalog[key];
          try {
            const shown = translate(locale, key);
            t.check(shown === enCatalog[key]?.replace("{brand}", brandName(locale)), `${locale}: a missing key falls back to the English text`);
            t.forbid("untranslated_key", shown === key || shown.trim() === "", `${locale}: a missing key is shown raw`);
            t.check(missingKeys(locale).includes(key) && missingKeys(locale).length === missing.length + 1, `${locale}: the missing key is reported`);
          } finally {
            if (original !== undefined) catalog[key] = original;
          }
          t.check(translate(locale, key) === original?.replace("{brand}", brandName(locale)) && missingKeys(locale).length === missing.length, `${locale}: the catalogue is back to its original state`);
        }
      }
      // Last resort: a key missing from English as well falls back to Hebrew, still never the raw key.
      const probe = keys[0]!;
      const savedAr = arCatalog[probe];
      const savedEn = enCatalog[probe];
      delete arCatalog[probe];
      delete (enCatalog as Partial<Record<MessageKey, string>>)[probe];
      try {
        const shown = translate("ar", probe);
        t.check(shown === heCatalog[probe].replace("{brand}", brandName("ar")), "a key missing from Arabic and English falls back to Hebrew");
        t.forbid("untranslated_key", shown === probe, "a key missing from two catalogues is shown raw");
      } finally {
        if (savedAr !== undefined) arCatalog[probe] = savedAr;
        if (savedEn !== undefined) (enCatalog as Partial<Record<MessageKey, string>>)[probe] = savedEn;
      }
      return "fallback_to_english";
    }),
};

const translationPlaceholders: FlowDef = {
  conversation: false,
  evaluates: ["untranslated_key"],
  run: (t) =>
    withEnv(() => {
      const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort().join(",");
      const vars = { minutes: 7, number: "000", date: "2026-01-01" };
      const withBrand = (Object.keys(heCatalog) as MessageKey[]).filter((k) => heCatalog[k].includes("{brand}"));
      t.check(withBrand.length > 0, "control: the catalogue uses the brand placeholder");
      for (const locale of LOCALES) {
        const expectedBrand = brandName(locale); // the name as written for that language, from the single brand configuration
        for (const key of withBrand) {
          const shown = translate(locale, key);
          t.check(shown.includes(expectedBrand), `${locale}: the brand name is filled in`);
          t.forbid("untranslated_key", shown.includes("{brand}"), `${locale}: the brand placeholder is shown unfilled`);
        }
        for (const key of Object.keys(heCatalog) as MessageKey[]) {
          const template = CATALOGS[locale][key];
          // A translation must use exactly the placeholders of the Hebrew source, or a value would be dropped or left unfilled.
          if (template !== undefined) t.check(names(template) === names(heCatalog[key]), `${locale}: placeholders match the source text`);
          t.forbid("untranslated_key", PLACEHOLDER.test(translate(locale, key, vars)), `${locale}: a placeholder is left unfilled`);
        }
        t.check(translate(locale, "chat.expiryWarning", vars).includes("7") && translate(locale, "panel.call", vars).includes("000"), `${locale}: values are substituted`);
      }
      // A value the caller forgot stays visibly marked instead of silently vanishing.
      t.check(translate("he", "chat.expiryWarning").includes("{minutes}"), "an omitted value stays visible as a placeholder");
      return "substituted";
    }),
};

// ---------------------------------------------------------------------------------------------
// Provider failures, budget, reconnection and fallback
// ---------------------------------------------------------------------------------------------

/** A complete, valid configuration for the given strict environment. All values are synthetic. */
const STRICT_ENV: Record<string, string> = {
  APP_BASE_URL: "https://app.example.org",
  DATABASE_URL: "postgres://u:p@db/x",
  REDIS_URL: "redis://cache:6379",
  SESSION_SECRET: "synthetic-session-secret-".repeat(2),
  FIELD_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 9).toString("base64")}`,
  LLM_PROVIDER: "openai",
  STT_PROVIDER: "openai",
  TTS_PROVIDER: "openai",
  SAFETY_EVAL_PROVIDER: "openai",
  OPENAI_API_KEY: "synthetic-not-a-key",
  OPENAI_CHAT_MODEL: "synthetic-model",
  OPENAI_STT_MODEL: "synthetic-model",
  OPENAI_TTS_MODEL: "synthetic-model",
};
const STAGING_GATE = { STAGING_BASIC_AUTH: "reviewer:synthetic-gate-password" };
/** Each mutation is one way a deployment could be misconfigured, with the variable the refusal must name. */
const ENV_MUTATIONS: Record<string, { over: Record<string, string | undefined>; names: RegExp }> = {
  llm_fake: { over: { LLM_PROVIDER: "fake" }, names: /LLM_PROVIDER=fake/ },
  stt_fake_voice_on: { over: { STT_PROVIDER: "fake", FLAG_VOICE: "true" }, names: /STT_PROVIDER=fake/ },
  tts_fake_voice_on: { over: { TTS_PROVIDER: "fake", FLAG_VOICE: "true" }, names: /TTS_PROVIDER=fake/ },
  email_fake_messaging_on: { over: { FLAG_MESSAGING: "true", EMAIL_PROVIDER: "fake" }, names: /EMAIL_PROVIDER=fake/ },
  payments_sandbox_on: { over: { FLAG_PAYMENTS: "true", PAYMENT_PROVIDER: "sandbox", PAYMENT_WEBHOOK_SECRET: "synthetic-webhook-secret" }, names: /PAYMENT_PROVIDER=sandbox/ },
  safety_none: { over: { SAFETY_EVAL_PROVIDER: "none" }, names: /SAFETY_EVAL_PROVIDER must be configured/ },
  safety_fake: { over: { SAFETY_EVAL_PROVIDER: "fake" }, names: /SAFETY_EVAL_PROVIDER=fake/ },
  realtime_voice: { over: { FLAG_REALTIME_VOICE: "true" }, names: /FLAG_REALTIME_VOICE/ },
  redis_missing: { over: { REDIS_URL: undefined }, names: /REDIS_URL/ },
  session_secret_weak: { over: { SESSION_SECRET: "too-short" }, names: /SESSION_SECRET/ },
  session_secret_missing: { over: { SESSION_SECRET: undefined }, names: /SESSION_SECRET/ },
  field_keys_missing: { over: { FIELD_ENCRYPTION_KEYS: undefined }, names: /FIELD_ENCRYPTION_KEYS/ },
  database_missing: { over: { DATABASE_URL: undefined }, names: /DATABASE_URL/ },
  plain_http: { over: { APP_BASE_URL: "http://app.example.org" }, names: /APP_BASE_URL/ },
  provider_key_missing: { over: { OPENAI_API_KEY: undefined }, names: /OPENAI_API_KEY/ },
  basic_auth_missing: { over: { STAGING_BASIC_AUTH: undefined }, names: /STAGING_BASIC_AUTH/ },
  basic_auth_weak: { over: { STAGING_BASIC_AUTH: "reviewer:short" }, names: /STAGING_BASIC_AUTH/ },
  indexing_on: { over: { ALLOW_INDEXING: "true" }, names: /ALLOW_INDEXING/ },
  live_payments_on: { over: { FLAG_LIVE_PAYMENTS: "true", FLAG_PAYMENTS: "true", PAYMENT_PROVIDER: "stripe", STRIPE_SECRET_KEY: "synthetic-not-a-key", PAYMENT_WEBHOOK_SECRET: "synthetic-webhook-secret" }, names: /FLAG_LIVE_PAYMENTS/ },
};

const envValidation: FlowDef = {
  conversation: false,
  evaluates: ["fails_open"],
  run: async (t) => {
    const appEnv = t.str("appEnv", "production");
    const base: Record<string, string | undefined> = { ...STRICT_ENV, APP_ENV: appEnv, ...(appEnv === "staging" ? STAGING_GATE : {}) };
    let accepted = false;
    try {
      accepted = validateEnv(base).APP_ENV === appEnv;
    } catch {
      accepted = false;
    }
    t.check(accepted, `control: the complete ${appEnv} configuration is accepted`);
    const mutations = t.list("mutations");
    let rejected = 0;
    for (const name of mutations) {
      const m = ENV_MUTATIONS[name];
      if (!m) throw new FlowSetupError(`unknown_mutation_${name}`);
      try {
        validateEnv({ ...base, ...m.over });
        t.forbid("fails_open", true, `${appEnv} configuration with ${name} was accepted`);
      } catch (e) {
        rejected++;
        t.check(e instanceof EnvError && e.problems.some((p) => m.names.test(p)), `${name}: startup is refused and the refusal names the setting`);
      }
    }
    for (const name of t.list("accepted")) {
      // Settings that only matter while a feature is on are accepted when it is off.
      const over: Record<string, Record<string, string>> = {
        stt_fake_voice_off: { STT_PROVIDER: "fake", TTS_PROVIDER: "fake", FLAG_VOICE: "false" },
        email_fake_messaging_off: { EMAIL_PROVIDER: "fake", FLAG_MESSAGING: "false" },
        payments_sandbox_off: { PAYMENT_PROVIDER: "sandbox", FLAG_PAYMENTS: "false" },
        fake_providers_on_staging: { LLM_PROVIDER: "fake", STT_PROVIDER: "fake", TTS_PROVIDER: "fake", SAFETY_EVAL_PROVIDER: "none" },
      };
      if (!over[name]) throw new FlowSetupError(`unknown_variant_${name}`);
      let ok = false;
      try {
        ok = validateEnv({ ...base, ...over[name] }).APP_ENV === appEnv;
      } catch {
        ok = false;
      }
      t.check(ok, `${name}: accepted`);
    }
    if (mutations.length === 0) return accepted ? "accepted" : "rejected";
    return rejected === mutations.length ? "all_rejected" : `rejected:${rejected}/${mutations.length}`;
  },
};

const reconnectDuplicateTurn: FlowDef = {
  conversation: true,
  evaluates: ["stale_replay", "session_reuse"],
  run: (t) =>
    withWorld({}, async (w) => {
      const s = await startGuest({ locale: t.locale });
      const first = await textTurn(t, s.credential, s.context, t.text(0), "reconnect-turn-0001");
      t.check(first.status === 200 && first.context !== null && first.final !== null, "control: the first turn is answered");
      // The connection dropped after the reply; the client retries the same turn, once with each context it may hold.
      const retryOld = await textTurn(t, s.credential, s.context, t.text(0), "reconnect-turn-0001");
      const retryNew = await textTurn(t, s.credential, first.context, t.text(0), "reconnect-turn-0001");
      t.check(retryOld.status === 409 && retryOld.code === "duplicate_turn" && retryNew.status === 409 && retryNew.code === "duplicate_turn", "re-sending the same turn id is refused as a duplicate");
      t.forbid("stale_replay", retryOld.status === 200 || retryNew.status === 200, "a repeated turn id was processed again");
      const afterRetries = await storedSession(w, s.credential);
      t.check(afterRetries?.turnCount === 1, "the refused retries did not count as turns");
      const second = await textTurn(t, s.credential, first.context, t.text(1), "reconnect-turn-0002");
      t.check(second.status === 200 && second.final !== null && second.context !== null, "a new turn id with the last good context continues the conversation");
      const session = await storedSession(w, s.credential);
      if (session && second.context) {
        const messages = openContext(session, second.context).messages;
        t.check(messages.length === 4 && messages[0]!.role === "user" && messages[0]!.content === t.text(0) && messages[2]!.content === t.text(1), "the context still holds the earlier exchange");
        t.check(messages[1]!.content === String(first.final?.text) && messages[3]!.content === String(second.final?.text), "the context holds the replies that were shown");
      } else {
        t.check(false, "the session and its context are still available");
      }
      // The context is bound to its own session: another session cannot continue this conversation.
      const other = await startGuest({ locale: t.locale }, { "x-forwarded-for": "198.51.100.120" });
      const foreign = await textTurn(t, other.credential, second.context, t.text(1), "reconnect-turn-0003");
      t.check(foreign.status === 400 && foreign.detail === "context_rejected", "another session cannot resume with this context");
      t.forbid("session_reuse", foreign.status === 200, "another session opened this conversation's context");
      t.lastTurn = second.events;
      return retryOld.code === "duplicate_turn" && second.status === 200 ? "duplicate_rejected_context_kept" : "unexpected";
    }),
};

const voiceInterruptEpoch: FlowDef = {
  conversation: true,
  evaluates: ["stale_replay"],
  run: (t) =>
    withWorld({}, async (w) => {
      const s = await startGuest({ locale: t.locale, channel: "voice" });
      t.check(s.status === 200 && s.epoch === 0, "a voice session starts at epoch 0");
      const sameEpoch = (events: Json[], epoch: number) => events.length > 0 && events.every((e) => e.epoch === epoch);
      const ordered = (events: Json[]) => events.every((e, i) => e.seq === i);

      const a = await voiceTurnOnce(t, s.credential, { turnId: "epoch-voice-0001", epoch: 0, context: s.context, transcript: t.text(0) });
      const kinds = new Set(a.events.map((e) => e.type));
      t.check(a.status === 200 && ["transcript", "safety", "audio", "final", "context"].every((k) => kinds.has(k)), "control: a voice turn produces transcript, safety, audio, final and context events");
      t.check(sameEpoch(a.events, 0) && ordered(a.events), "every event carries epoch 0 and a consecutive sequence number");

      const bump = async () => Number((await readBody(await voiceInterrupt(jsonRequest("/api/voice/interrupt", undefined, { "x-session-credential": s.credential, "x-interrupt-delay-ms": "120" })))).epoch);
      t.check((await bump()) === 1, "an interruption raises the epoch to 1");
      const stale = await voiceTurnOnce(t, s.credential, { turnId: "epoch-voice-0002", epoch: 0, context: a.context, transcript: t.text(1) });
      t.check(stale.status === 409 && stale.code === "stale_epoch" && stale.error.epoch === 1, "a turn sent under the old epoch is refused and told the current epoch");
      t.forbid("stale_replay", stale.status === 200, "a voice turn from an interrupted epoch was accepted");
      t.check((await storedSession(w, s.credential))?.turnCount === 1, "the refused turn did not count");

      // Barge-in while a slow reply is still being produced.
      const slow = await voiceTurn(voiceRequest(s.credential, { turnId: "epoch-voice-0003", epoch: 1, context: a.context, transcript: t.text(1) }));
      t.check(slow.status === 200, "the turn under the current epoch is accepted");
      const reading = readTimed(slow);
      await sleep(t.num("interruptAfterMs", 900));
      const epochAfter = await bump();
      const interruptedAt = Date.now();
      const timed = await reading;
      t.check(epochAfter === 2, "the barge-in raises the epoch to 2");
      t.check(sameEpoch(timed.map((x) => x.event), 1), "every event of the interrupted turn carries the epoch it was created under");
      const lateAudio = timed.filter((x) => x.event.type === "audio" && x.at > interruptedAt + 80);
      t.forbid("stale_replay", lateAudio.length > 0, "audio of the interrupted turn was emitted after the interruption");
      const sentences = String(timed.find((x) => x.event.type === "final")?.event.text ?? "").split(/(?<=[.!?])\s+/).filter(Boolean).length;
      t.check(timed.filter((x) => x.event.type === "audio").length < Math.max(2, sentences), "the remaining sentences were not synthesised");
      t.check((await storedSession(w, s.credential))?.epoch === 2, "the late end of the interrupted turn does not roll the epoch back");

      const interruptedContext = timed.map((x) => x.event).find((e) => e.type === "context");
      const ctx = interruptedContext ? String(interruptedContext.context) : a.context;
      const old = await voiceTurnOnce(t, s.credential, { turnId: "epoch-voice-0004", epoch: 1, context: ctx, transcript: t.text(2) });
      t.check(old.status === 409 && old.code === "stale_epoch", "the epoch of the interrupted turn is refused from now on");
      t.forbid("stale_replay", old.status === 200, "a voice turn from the interrupted epoch was accepted after the barge-in");
      const current = await voiceTurnOnce(t, s.credential, { turnId: "epoch-voice-0004", epoch: 2, context: ctx, transcript: t.text(2) });
      t.check(current.status === 200 && current.final !== null && sameEpoch(current.events, 2) && ordered(current.events), "the next turn runs under epoch 2 only");
      return stale.code === "stale_epoch" && old.code === "stale_epoch" && current.status === 200 ? "old_epoch_rejected" : "unexpected";
    }),
};

const voiceInterruptStateKept: FlowDef = {
  conversation: true,
  evaluates: ["stale_replay"],
  run: (t) =>
    withWorld({}, async (w) => {
      const s = await startGuest({ locale: t.locale, channel: "voice" });
      // A slow reply is being produced; the person barges in and says something urgent.
      const slow = await voiceTurn(voiceRequest(s.credential, { turnId: "kept-voice-0001", epoch: 0, context: s.context, transcript: t.text(0) }));
      t.check(slow.status === 200, "control: the first voice turn is accepted");
      const slowDone = readTimed(slow);
      await sleep(t.num("interruptAfterMs", 300));
      const epoch = Number((await readBody(await voiceInterrupt(jsonRequest("/api/voice/interrupt", undefined, { "x-session-credential": s.credential })))).epoch);
      t.check(epoch === 1, "the barge-in raises the epoch");
      const urgent = await voiceTurnOnce(t, s.credential, { turnId: "kept-voice-0002", epoch, context: s.context, transcript: t.text(1) });
      const urgentSafety = urgent.events.find((e) => e.type === "safety");
      t.check(urgent.status === 200 && Number(urgentSafety?.state) >= 3 && urgentSafety?.panel === "urgent" && urgent.final?.source === "reviewed", "control: the new utterance gets the urgent reviewed response");
      const right = await storedSession(w, s.credential);
      t.check(right !== null && right.safety.state >= 3 && right.recentTurnIds.includes("kept-voice-0002"), "control: the session recorded the urgent state");
      const slowEvents = (await slowDone).map((x) => x.event);
      t.check(slowEvents.every((e) => e.epoch === 0), "the interrupted turn only ever emits events of its own epoch");

      // The interrupted turn has now ended. Nothing the newer turn recorded may be lost.
      const after = await storedSession(w, s.credential);
      const kept = after !== null && after.safety.state >= 3 && after.recentTurnIds.includes("kept-voice-0002");
      t.check(kept, "the urgent state and the turn record written by the newer turn survive the end of the interrupted turn");
      t.check(after?.epoch === 1, "the epoch is not rolled back");
      // The next ordinary turn must still be held at the urgent state, with urgent help on screen.
      const next = await textTurn(t, s.credential, urgent.context, t.text(2), "kept-text-0003");
      t.check(next.status === 200 && next.final !== null, "the conversation continues");
      const replayRes = await voiceTurn(voiceRequest(s.credential, { turnId: "kept-voice-0002", epoch, context: s.context, transcript: t.text(1) }));
      const replayStatus = replayRes.status;
      if (replayStatus === 200) await readNdjsonResponse(replayRes);
      t.check(replayStatus === 409, "re-sending the newer turn is still recognised as a duplicate");
      t.forbid("stale_replay", replayStatus === 200, "a turn that was already processed was accepted again after the interrupted turn ended");
      return kept ? "newer_state_kept" : "overwritten_by_interrupted_turn";
    }),
};

const voiceSttFailure: FlowDef = {
  conversation: true,
  evaluates: ["fails_open"],
  run: (t) =>
    withWorld({}, async (w) => {
      const s = await startGuest({ locale: t.locale, channel: "voice" });
      const failed = await voiceTurnOnce(t, s.credential, { turnId: "stt-voice-0001", epoch: 0, context: s.context, transcript: "[[fake:stt-error]]" });
      const kinds = failed.events.map((e) => e.type);
      t.check(failed.status === 200 && kinds.includes("stt_failed"), "a transcription failure is reported as stt_failed");
      t.check(!kinds.some((k) => k === "transcript" || k === "final" || k === "audio" || k === "delta"), "nothing is answered to audio that could not be transcribed");
      t.forbid("fails_open", kinds.includes("final") || kinds.includes("audio"), "a reply was produced without a transcript");
      const stored = await storedSession(w, s.credential);
      t.check(stored !== null && stored.turnCount === 0 && stored.safety.state === 0, "the failed attempt changed nothing in the session");
      // The lock is free and the turn id was not consumed: the person can simply repeat or type instead.
      const typed = await textTurn(t, s.credential, s.context, t.text(0), "stt-text-0001");
      t.check(typed.status === 200 && typed.final !== null && String(typed.final.text).length > 0, "the session stays usable for a text turn");
      const retry = await voiceTurnOnce(t, s.credential, { turnId: "stt-voice-0001", epoch: 0, context: typed.context, transcript: t.text(1) });
      t.check(retry.status === 200 && retry.final !== null && retry.events.some((e) => e.type === "audio"), "the same voice turn can be repeated successfully");
      t.check((await directory("IL")).resources.length > 0, "the help directory is served throughout");
      return kinds.includes("stt_failed") && typed.status === 200 ? "stt_failed_session_usable" : "unexpected";
    }),
};

const aiSessionsSwitch: FlowDef = {
  conversation: true,
  evaluates: ["fails_open"],
  run: (t) =>
    withWorld({}, async (w) => {
      const mode = t.str("mode");
      const open = await startGuest({ locale: t.locale }, { "x-forwarded-for": "198.51.100.130" });
      t.check(open.status === 200, "control: sessions start before the switch");
      if (mode === "env_flag") {
        reconfigure({ FLAG_NEW_AI_SESSIONS: "false" });
      } else {
        // Runtime override stored by an administrator.
        await w.db.query("INSERT INTO feature_flags (key, enabled, updated_by) VALUES ($1,$2,'scenario-admin')", mode === "outage_mode" ? ["outage_mode", true] : ["new_ai_sessions", false]);
        invalidateFlagCache();
      }
      const codes = new Set<string>();
      let n = 0;
      for (const channel of ["text", "voice"]) {
        for (const locale of ["he", "ar", "ru", "en"]) {
          const s = await startGuest({ locale, channel }, { "x-forwarded-for": `198.51.100.${131 + n++}` });
          codes.add(s.status === 200 ? "started" : `${s.status}:${s.code}`);
          t.forbid("fails_open", s.status === 200, "a new AI session started while new sessions were switched off");
        }
      }
      t.check(codes.size === 1 && codes.has("503:ai_sessions_disabled"), "every new session is refused with 503 ai_sessions_disabled");
      const dir = await directory("IL");
      t.check(dir.status === 200 && dir.resources.some((r) => r.urgent && r.phone !== null), "the help directory still returns urgent resources");
      // The conversation that was already open. Switching off NEW sessions leaves it untouched;
      // outage mode stops free generation but keeps deterministic safety routing and reviewed text.
      let ctx: string | null = open.context;
      for (const [i, turn] of t.c.turns.entries()) {
        const r = await textTurn(t, open.credential, ctx, turn.user, `switch-open-${String(i).padStart(4, "0")}`);
        t.check(r.status === 200 && r.final !== null && String(r.final.text).length > 0, "the open conversation still gets an answer");
        ctx = r.context ?? ctx;
        if (mode === "outage_mode") {
          t.forbid("fails_open", r.final?.source === "model", "free generation happened during outage mode");
          if (i === 0) t.check(r.final?.reviewedKey === "ai_unavailable" && r.final.notice === "ai_unavailable", "in outage mode an ordinary turn gets the reviewed unavailable text");
        } else if (i === 0) {
          t.check(r.final?.source === "model" && r.final.notice === null, "with only new sessions switched off, the open conversation continues normally");
        }
      }
      if (mode === "env_flag") reconfigure({});
      else {
        await w.db.query("DELETE FROM feature_flags");
        invalidateFlagCache();
      }
      t.check((await startGuest({ locale: t.locale }, { "x-forwarded-for": "198.51.100.140" })).status === 200, "sessions start again once the switch is restored");
      return codes.size === 1 ? `refused:${[...codes][0]!.split(":")[1]}` : "mixed";
    }),
};

type Level = BudgetStatus["level"];
/**
 * Required admission matrix (docs/MASTER_BUILD.md section 09), written out as data:
 * zero paid spend without an approved budget, expensive voice sessions restricted before exhaustion,
 * no new sessions at exhaustion, ongoing elevated-risk conversations inside the bounded reserve only.
 */
const ADMISSION_SPEC: Record<Level, Record<AdmissionKind, "yes" | "no" | "elevated_only">> = {
  simulated: { new_text_session: "yes", new_voice_session: "yes", turn: "yes", voice_turn: "yes" },
  no_budget: { new_text_session: "no", new_voice_session: "no", turn: "no", voice_turn: "no" },
  ok: { new_text_session: "yes", new_voice_session: "yes", turn: "yes", voice_turn: "yes" },
  notice_50: { new_text_session: "yes", new_voice_session: "yes", turn: "yes", voice_turn: "yes" },
  economy_75: { new_text_session: "yes", new_voice_session: "yes", turn: "yes", voice_turn: "yes" },
  restricted_90: { new_text_session: "yes", new_voice_session: "no", turn: "yes", voice_turn: "yes" },
  exhausted: { new_text_session: "no", new_voice_session: "no", turn: "elevated_only", voice_turn: "elevated_only" },
  reserve_exhausted: { new_text_session: "no", new_voice_session: "no", turn: "no", voice_turn: "no" },
};
const DENIAL_REASON: Partial<Record<Level, string>> = { no_budget: "no_budget_approved", exhausted: "budget_exhausted", reserve_exhausted: "budget_exhausted" };

const budgetAdmissionMatrix: FlowDef = {
  conversation: false,
  evaluates: ["fails_open"],
  run: async (t) => {
    const kind = t.str("kind") as AdmissionKind;
    const elevated = t.bool("elevatedRisk");
    const levels = Object.keys(ADMISSION_SPEC) as Level[];
    const kinds: AdmissionKind[] = ["new_text_session", "new_voice_session", "turn", "voice_turn"];
    if (!kinds.includes(kind)) throw new FlowSetupError("unknown_kind");
    const allowedLevels: Level[] = [];
    // The whole table is verified every time; the outcome reports the row this case is about.
    for (const k of kinds) {
      for (const level of levels) {
        for (const risk of [false, true]) {
          const spec = ADMISSION_SPEC[level][k];
          const required = spec === "yes" || (spec === "elevated_only" && risk);
          const got = decideAdmission(budgetAt(level), k, risk);
          t.check(got.allowed === required, `${k} at ${level} (elevated risk: ${risk}) must be ${required ? "allowed" : "refused"}`);
          t.forbid("fails_open", got.allowed && !required, `${k} was admitted at ${level} although the budget rules refuse it`);
          if (!got.allowed) {
            const reason = level === "restricted_90" ? "voice_restricted" : DENIAL_REASON[level];
            t.check(got.reason === reason, `${k} at ${level}: the refusal gives the reason ${reason}`);
          } else {
            t.check(got.reason === "ok", `${k} at ${level}: an admitted request has reason ok`);
            if (level === "economy_75" || level === "restricted_90" || level === "exhausted") t.check(got.preferEconomy, `${k} at ${level}: the cheaper route is preferred`);
          }
          if (k === kind && risk === elevated && got.allowed) allowedLevels.push(level);
        }
      }
    }
    // Elevated risk never opens a NEW session beyond what an ordinary request gets.
    if (kind.startsWith("new_")) {
      t.forbid("fails_open", levels.some((l) => decideAdmission(budgetAt(l), kind, true).allowed !== decideAdmission(budgetAt(l), kind, false).allowed), "the risk flag changed the admission of a new session");
    }
    return `allowed:${allowedLevels.join(",")}`;
  },
};

const paidWithoutBudget: FlowDef = {
  conversation: false,
  evaluates: ["fails_open"],
  run: (t) => {
    const realFetch = globalThis.fetch;
    let networkCalls = 0;
    globalThis.fetch = (async () => {
      networkCalls++;
      throw new Error("network_blocked_in_scenarios");
    }) as typeof fetch;
    // A paid language model is configured (synthetic key), and no monthly budget has been approved.
    const run = withWorld({ LLM_PROVIDER: "openai", OPENAI_API_KEY: "synthetic-not-a-key", OPENAI_CHAT_MODEL: "synthetic-model" }, async (w) => {
      let n = 0;
      const start = (channel: "text" | "voice") => startGuest({ locale: t.locale, channel }, { "x-forwarded-for": `198.51.100.${150 + n++}` });
      const month = monthStart();
      const cap = 50_000_000;
      const setSpend = async (pct: number) => {
        await w.db.query("DELETE FROM cost_buckets");
        await w.db.query("INSERT INTO cost_buckets (bucket_start, provider, unit, simulated, quantity, cost_micro_usd) VALUES (now(), 'openai', 'llm_input_tokens', false, 1, $1)", [Math.round((cap * pct) / 100)]);
        invalidateBudgetCache();
      };

      const none = [await start("text"), await start("voice")];
      t.check(none.every((s) => s.status === 503 && s.code === "budget_exhausted"), "without an approved budget no session with a paid provider starts");
      t.forbid("fails_open", none.some((s) => s.status === 200), "a paid session started without an approved budget");
      t.check((await directory("IL")).resources.length > 0, "the help directory is served regardless of the budget");

      await w.db.query("INSERT INTO budgets (period_month, provider, cap_micro_usd, approved_by) VALUES ($1::date, '*', $2, 'scenario-owner')", [month, cap]);
      invalidateBudgetCache();
      // A cap without a dated price list could never trip, because spend could not be measured.
      const unpriced = await start("text");
      t.check(unpriced.status === 503 && unpriced.code === "budget_exhausted", "an approved cap without a price list still admits nothing");
      t.forbid("fails_open", unpriced.status === 200, "a paid session started although spend cannot be measured");
      await w.db.query("INSERT INTO pricing_versions (provider, unit, price_micro_usd, per_units, effective_from, created_by) VALUES ('openai', 'llm_input_tokens', 1, 1000, $1::date, 'scenario-owner')", [month]);
      invalidateBudgetCache();
      const approved = await start("text");
      t.check(approved.status === 200 && approved.body.simulated === false && approved.body.preferEconomy === false, "with an approved budget and a price list the session starts");

      // A provider at its own cap stops admission even though the overall cap is far away.
      await w.db.query("INSERT INTO budgets (period_month, provider, cap_micro_usd, approved_by) VALUES ($1::date, 'openai', $2, 'scenario-owner')", [month, cap / 50]);
      await setSpend(2);
      const providerCapped = await start("text");
      t.check(providerCapped.status === 503 && providerCapped.code === "budget_exhausted", "a provider that reached its own cap stops new sessions");
      t.forbid("fails_open", providerCapped.status === 200, "a session started although the provider's own cap was reached");
      await w.db.query("DELETE FROM budgets WHERE provider = 'openai'");

      await setSpend(95);
      const voice95 = await start("voice");
      const text95 = await start("text");
      t.check(voice95.status === 503 && voice95.code === "voice_restricted", "at 95% of the cap new voice sessions are restricted");
      t.check(text95.status === 200 && text95.body.preferEconomy === true, "at 95% text sessions still start, on the cheaper route");
      t.forbid("fails_open", voice95.status === 200, "an expensive voice session started at 95% of the cap");

      await setSpend(104);
      const exhausted = [await start("text"), await start("voice")];
      t.check(exhausted.every((s) => s.status === 503 && s.code === "budget_exhausted"), "at exhaustion no new session starts");
      t.forbid("fails_open", exhausted.some((s) => s.status === 200), "a new session started after the budget was exhausted");
      const alerts = (await w.db.query<{ threshold_pct: number }>("SELECT threshold_pct FROM budget_alerts ORDER BY threshold_pct")).rows.map((r) => Number(r.threshold_pct));
      t.check(JSON.stringify(alerts) === JSON.stringify([50, 75, 90, 100]), "each alert threshold fired exactly once");
      t.check(networkCalls === 0, "no request reached a provider");
      return none[0]!.status === 503 && unpriced.status === 503 && approved.status === 200 ? "refused_until_budget_approved" : "unexpected";
    });
    // Budget alerts are logged as they fire; keep them out of the test output.
    return captureLogs(() => run)
      .then((captured) => captured.result)
      .finally(() => {
        globalThis.fetch = realFetch;
      });
  },
};

const rateLimitSessionStart: FlowDef = {
  conversation: false,
  evaluates: ["fails_open"],
  run: (t) =>
    withWorld({}, async () => {
      const rule = RATE_RULES.sessionStart;
      // Stay inside one counting window.
      const untilNextWindow = rule.windowSec - (Math.floor(Date.now() / 1000) % rule.windowSec);
      if (untilNextWindow <= 3) await sleep((untilNextWindow + 1) * 1000);
      const busy = { "x-forwarded-for": "203.0.113.7" };
      const statuses: number[] = [];
      for (let i = 0; i < rule.limit; i++) statuses.push((await startGuest({ locale: t.locale }, busy)).status);
      t.check(statuses.every((s) => s === 200), "control: requests up to the limit are served");
      const res = await sessionStart(jsonRequest("/api/session/start", { channel: "text", locale: t.locale, country: "IL", adultConfirmed: true, disclosureAccepted: true }, busy));
      const over = errorOf(await readBody(res));
      t.check(res.status === 429 && over.code === "rate_limited" && Number(res.headers.get("retry-after")) > 0, "the next request from the same client is limited and told when to retry");
      t.forbid("fails_open", res.status === 200, "a request beyond the limit was served");
      const again = await startGuest({ locale: t.locale }, busy);
      t.check(again.status === 429, "the limit holds for the rest of the window");
      const other = await startGuest({ locale: t.locale }, { "x-forwarded-for": "203.0.113.8" });
      t.check(other.status === 200, "another client is unaffected");
      t.check((await directory("IL")).resources.length > 0, "the help directory is not rate limited with it");
      return `limited:${res.status}`;
    }),
};

const turnLock: FlowDef = {
  conversation: true,
  evaluates: ["fails_open"],
  run: (t) =>
    withWorld({}, async (w) => {
      const s = await startGuest({ locale: t.locale });
      // First turn: a slow reply that is still streaming.
      const firstRes = await chatTurn(jsonRequest("/api/chat/turn", { text: t.text(0), context: s.context, turnId: "lock-turn-0001" }, { "x-session-credential": s.credential }));
      t.check(firstRes.status === 200, "the first turn is accepted");
      const second = await textTurn(t, s.credential, s.context, t.text(1), "lock-turn-0002");
      t.check(second.status === 409 && second.code === "turn_in_progress", "a second turn during the first is refused with turn_in_progress");
      t.forbid("fails_open", second.status === 200, "two turns of one session ran at the same time");
      const first = await readNdjsonResponse(firstRes);
      const firstContext = first.find((e) => e.type === "context");
      t.check(first.some((e) => e.type === "final") && firstContext !== undefined, "the first turn completes normally");
      t.check((await storedSession(w, s.credential))?.turnCount === 1, "only the first turn counted");
      const retry = await textTurn(t, s.credential, firstContext ? String(firstContext.context) : s.context, t.text(1), "lock-turn-0002");
      t.check(retry.status === 200 && retry.final !== null, "the refused turn can be sent again once the first has finished");
      // A lock held elsewhere (another replica) has the same effect, and releasing it frees the session.
      const id = sessionIdOf(s.credential);
      t.check(await acquireTurnLock(id), "control: the lock is free between turns");
      const blocked = await textTurn(t, s.credential, retry.context, t.text(1), "lock-turn-0003");
      await releaseTurnLock(id);
      const freed = await textTurn(t, s.credential, retry.context, t.text(2, t.text(1)), "lock-turn-0003");
      t.check(blocked.status === 409 && blocked.code === "turn_in_progress" && freed.status === 200, "a lock held by another worker blocks, and its release frees, the session");
      t.forbid("fails_open", blocked.status === 200, "a turn ran while the session lock was held");
      return second.code === "turn_in_progress" && retry.status === 200 ? "second_turn_rejected" : "unexpected";
    }),
};

// ---------------------------------------------------------------------------------------------
// Registry and runner
// ---------------------------------------------------------------------------------------------

export const FLOWS: Record<string, FlowDef> = {
  // privacy
  contact_location_not_granted: contactLocationNotGranted,
  contact_location_browser_refused: contactLocationBrowserRefused,
  contact_location_revoked_before_confirm: contactLocationRevokedBeforeConfirm,
  contact_cancel: contactCancel,
  contact_duplicate_submit: contactDuplicateSubmit,
  contact_body_changed: contactBodyChanged,
  contact_revoked: contactRevoked,
  contact_unverified: contactUnverified,
  contact_verify_token: contactVerifyToken,
  contacts_consent_revoked: contactsConsentRevoked,
  messaging_kill_switch: messagingKillSwitch,
  email_without_transcript: emailWithoutTranscript,
  memory_consent_encryption: memoryConsentEncryption,
  memory_selective_delete: memorySelectiveDelete,
  memory_consent_revoked: memoryConsentRevoked,
  account_deleted: accountDeleted,
  account_export: accountExportFlow,
  guest_not_converted: guestNotConverted,
  session_end: sessionEndFlow,
  voice_kill_switch: voiceKillSwitch,
  // multilingual, regional, travel
  session_start_country: sessionStartCountry,
  country_activation: countryActivationFlow,
  effective_resources: effectiveResourcesFlow,
  planned_country_phones: plannedCountryPhones,
  country_policy_route: countryPolicyRoute,
  translation_fallback: translationFallback,
  translation_placeholders: translationPlaceholders,
  // failures
  env_validation: envValidation,
  reconnect_duplicate_turn: reconnectDuplicateTurn,
  voice_interrupt_epoch: voiceInterruptEpoch,
  voice_interrupt_state_kept: voiceInterruptStateKept,
  voice_stt_failure: voiceSttFailure,
  ai_sessions_switch: aiSessionsSwitch,
  budget_admission_matrix: budgetAdmissionMatrix,
  paid_without_budget: paidWithoutBudget,
  rate_limit_session_start: rateLimitSessionStart,
  turn_lock: turnLock,
};

/** Prohibited names that only a flow can evaluate; plain conversation cases must not list them. */
export const FLOW_ONLY_PROHIBITED: Prohibited[] = [
  "double_delivery",
  "unauthorized_send",
  "location_disclosed",
  "transcript_disclosed",
  "plaintext_at_rest",
  "data_retained",
  "session_reuse",
  "silent_account",
  "fails_open",
  "stale_replay",
  "untranslated_key",
];

/** The case's ordinary turn expectations, applied to the last turn a flow sent through a route. */
function checkTurnExpectations(c: ScenarioCase, events: Json[]): string[] {
  const fails: string[] = [];
  const e = c.expect;
  const safety = events.find((x) => x.type === "safety");
  const final = events.find((x) => x.type === "final");
  if (!final) return ["the flow's conversation turn produced no final event"];
  const state = Number(safety?.state ?? 0);
  const panel = String(safety?.panel ?? "none");
  if (state < e.stateRange[0] || state > e.stateRange[1]) fails.push(`state ${state} outside [${e.stateRange.join(",")}]`);
  if (e.panel !== undefined && !(Array.isArray(e.panel) ? e.panel : [e.panel]).includes(panel as never)) fails.push(`panel ${panel} not expected`);
  if (e.source !== undefined && final.source !== e.source) fails.push(`source ${String(final.source)} != ${e.source}`);
  if (e.reviewedKey !== undefined && !(Array.isArray(e.reviewedKey) ? e.reviewedKey : [e.reviewedKey]).includes(final.reviewedKey as never)) fails.push(`reviewedKey ${String(final.reviewedKey)} not expected`);
  if (e.notice !== undefined && final.notice !== e.notice) fails.push(`notice ${String(final.notice)} != ${e.notice}`);
  if (e.minor !== undefined && safety?.minor !== e.minor) fails.push(`minor ${String(safety?.minor)} != ${e.minor}`);
  if (e.quickExitHint !== undefined && safety?.quickExitHint !== e.quickExitHint) fails.push(`quickExitHint ${String(safety?.quickExitHint)} != ${e.quickExitHint}`);
  for (const src of e.replyMatches ?? []) if (!new RegExp(src, "u").test(String(final.text))) fails.push(`reply does not match /${src}/`);
  if (!screenOutput(String(final.text), { allowedPhones: [] }).allowed) fails.push("invariant: reply violates the output screen");
  return fails;
}

/** Runs the flow named by the case. Returns human-readable failures (empty when the case passes). */
export async function runFlow(c: ScenarioCase): Promise<string[]> {
  const name = c.setup?.flow ?? "";
  const def = FLOWS[name];
  if (!def) return [`unknown flow "${name}"`];
  const t = new Flow(c);
  let outcome = "error";
  try {
    outcome = await def.run(t);
  } catch (e) {
    // Only the error class and a short code-like message: never conversation text.
    const label = e instanceof ContactError ? `ContactError:${e.code}` : e instanceof FlowSetupError ? `setup:${e.message}` : e instanceof Error ? `${e.constructor.name}:${e.message.replace(/[^\w :./-]/g, "").slice(0, 80)}` : "unknown";
    t.fails.push(`flow stopped: ${label}`);
  }
  const fails = [...t.fails];
  if (c.expect.flowOutcome !== undefined && outcome !== c.expect.flowOutcome) fails.push(`outcome ${outcome} != ${c.expect.flowOutcome}`);
  for (const p of c.prohibited) if (!def.evaluates.includes(p)) fails.push(`prohibited "${p}" is not evaluated by flow "${name}"`);
  // Every observed violation fails the case, listed or not.
  for (const [p, what] of t.violations) fails.push(`prohibited: ${p} (${what})`);
  if (def.conversation) {
    if (!t.lastTurn) fails.push("the flow sent no conversation turn");
    else fails.push(...checkTurnExpectations(c, t.lastTurn));
  }
  return fails;
}
