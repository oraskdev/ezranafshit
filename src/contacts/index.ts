import { brand } from "@/config/brand";
import { getEnv } from "@/config/env";
import { getDb, type Queryable } from "@/db";
import { decryptField, encryptField, hashToken, hmac, randomToken, sha256 } from "@/security/crypto";
import { hasConsent } from "@/consent/accounts";
import { recordMetric } from "@/reporting/metrics";
import { getEmailProvider } from "./email";

/**
 * Trusted contacts. Every outbound message is written or approved by the person,
 * previewed, and sent only after an explicit final confirmation. The system never
 * sends on its own, never attaches conversation content, and never reads location
 * unless the person shares it for one specific message.
 */
export const MAX_CONTACTS = 3;
export const MAX_BODY_CHARS = 500;
export const DEFAULT_MESSAGE: Record<string, string> = {
  he: "עובר עליי רגע קשה. אפשר להתקשר אליי כשיתאפשר?",
  en: "I'm going through a hard moment. Could you call me when you can?",
  ar: "أمرّ بلحظة صعبة. هل يمكنك الاتصال بي عندما تستطيع؟",
  ru: "У меня сейчас трудный момент. Можешь позвонить мне, когда будет возможность?",
};

export type ContactErrorCode =
  | "messaging_disabled"
  | "consent_required"
  | "invalid_address"
  | "limit_reached"
  | "duplicate_contact"
  | "not_found"
  | "not_verified"
  | "invalid_token"
  | "empty_body"
  | "too_long"
  | "body_changed"
  | "location_not_authorized"
  | "already_canceled"
  | "invalid_state";
export class ContactError extends Error {
  constructor(public readonly code: ContactErrorCode) {
    super(code);
  }
}

export interface ContactView {
  id: string;
  label: string;
  maskedAddress: string | null;
  channel: "email";
  status: "pending" | "verified" | "revoked";
  createdAt: string;
}

const labelAad = (a: string) => `contact-label:${a}`;
const addrAad = (a: string) => `contact-address:${a}`;
const EMAIL_RE = /^[^\s@<>"',;]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "***";
  return `${local[0]}${"*".repeat(Math.max(2, Math.min(6, local.length - 1)))}@${domain}`;
}
function addressHash(email: string): string {
  return hmac(getEnv().SESSION_SECRET!, `contact:${email.toLowerCase()}`);
}

async function guard(accountId: string, messagingEnabled: boolean, db: Queryable) {
  if (!messagingEnabled) throw new ContactError("messaging_disabled");
  if (!(await hasConsent(accountId, "contacts", db))) throw new ContactError("consent_required");
}

export async function enrollContact(accountId: string, input: { label: string; email: string; locale: string }, messagingEnabled: boolean, q?: Queryable): Promise<ContactView> {
  const db = q ?? (await getDb());
  await guard(accountId, messagingEnabled, db);
  const email = input.email.trim();
  const label = input.label.replace(/\s+/g, " ").trim().slice(0, 60);
  if (!EMAIL_RE.test(email) || email.length > 254) throw new ContactError("invalid_address");
  if (label.length === 0) throw new ContactError("empty_body");
  const count = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM contacts WHERE account_id = $1 AND status <> 'revoked'", [accountId]);
  if ((count.rows[0]?.n ?? 0) >= MAX_CONTACTS) throw new ContactError("limit_reached");
  const existing = await db.query("SELECT 1 FROM contacts WHERE account_id = $1 AND address_hash = $2 AND status <> 'revoked'", [accountId, addressHash(email)]);
  if (existing.rows.length > 0) throw new ContactError("duplicate_contact");
  await db.query("DELETE FROM contacts WHERE account_id = $1 AND address_hash = $2 AND status = 'revoked'", [accountId, addressHash(email)]);
  const token = randomToken(24);
  const r = await db.query<{ id: string; created_at: string }>(
    `INSERT INTO contacts (account_id, label_enc, channel, address_enc, address_hash, verify_token_hash, verify_expires_at)
     VALUES ($1,$2,'email',$3,$4,$5, now() + interval '7 days') RETURNING id, created_at`,
    [accountId, encryptField(label, labelAad(accountId)), encryptField(email, addrAad(accountId)), addressHash(email), hashToken(token)],
  );
  const id = r.rows[0]!.id;
  const link = `${getEnv().APP_BASE_URL}/contacts/verify?token=${encodeURIComponent(token)}`;
  const he = input.locale === "he";
  await getEmailProvider().send({
    to: email,
    idempotencyKey: `verify:${id}`,
    subject: he ? `בקשה לשמש איש קשר מהימן – ${brand.nameHe}` : `Request to be a trusted contact – ${brand.nameEn}`,
    text: he
      ? `שלום,\n\nאדם שמכיר אותך ביקש לצרף אותך כאיש קשר מהימן בשירות ${brand.nameHe}. אם תאשר/י, אותו אדם יוכל לשלוח לך מדי פעם הודעה קצרה שהוא עצמו כתב ואישר, למשל בקשה שתתקשר/י אליו.\n\nלאישור: ${link}\n\nאם אינך מעוניין/ת, אפשר פשוט להתעלם מההודעה הזאת, ולא תישלח אליך שום הודעה נוספת.\n\n${brand.nameHe} הוא שירות הקשבה מבוסס בינה מלאכותית. הוא אינו שירות חירום ואינו מנוטר על ידי בני אדם.`
      : `Hello,\n\nSomeone who knows you asked to add you as a trusted contact on ${brand.nameEn}. If you agree, that person will be able to occasionally send you a short message that they wrote and approved themselves, for example asking you to call them.\n\nTo confirm: ${link}\n\nIf you'd rather not, simply ignore this e-mail and nothing further will be sent.\n\n${brand.nameEn} is an AI listening service. It is not an emergency service and is not monitored by humans.`,
  });
  return { id, label, maskedAddress: maskEmail(email), channel: "email", status: "pending", createdAt: new Date(r.rows[0]!.created_at).toISOString() };
}

/** Called from the link the contact received. The contact's own action is their consent. */
export async function verifyContact(token: string, q?: Queryable): Promise<boolean> {
  const db = q ?? (await getDb());
  if (!token || token.length > 100) return false;
  const r = await db.query("UPDATE contacts SET status = 'verified', verified_at = now(), verify_token_hash = NULL WHERE verify_token_hash = $1 AND status = 'pending' AND verify_expires_at > now()", [hashToken(token)]);
  return r.rowCount > 0;
}

export async function listContacts(accountId: string, q?: Queryable): Promise<ContactView[]> {
  const db = q ?? (await getDb());
  const r = await db.query<{ id: string; label_enc: string; address_enc: string; status: ContactView["status"]; created_at: string }>(
    "SELECT id, label_enc, address_enc, status, created_at FROM contacts WHERE account_id = $1 ORDER BY created_at",
    [accountId],
  );
  return r.rows.map((c) => ({
    id: c.id,
    label: decryptField(c.label_enc, labelAad(accountId)),
    maskedAddress: c.status === "revoked" ? null : maskEmail(decryptField(c.address_enc, addrAad(accountId))),
    channel: "email",
    status: c.status,
    createdAt: new Date(c.created_at).toISOString(),
  }));
}

/** Revokes a contact: the address is destroyed and no future message can be sent to it. */
export async function revokeContact(accountId: string, contactId: string, q?: Queryable): Promise<void> {
  const db = q ?? (await getDb());
  const r = await db.query(
    "UPDATE contacts SET status = 'revoked', revoked_at = now(), verify_token_hash = NULL, address_enc = $3 WHERE id = $1 AND account_id = $2 AND status <> 'revoked'",
    [contactId, accountId, encryptField("", addrAad(accountId))],
  );
  if (r.rowCount === 0) throw new ContactError("not_found");
  await db.query("UPDATE contact_messages SET status = 'canceled', finished_at = now() WHERE contact_id = $1 AND status = 'previewed'", [contactId]);
}

export interface MessagePreview {
  messageId: string;
  to: { label: string; maskedAddress: string };
  body: string;
  includeLocation: boolean;
  status: "previewed" | "canceled" | "pending" | "sent" | "failed";
}

function cleanBody(body: string): string {
  const b = body.replace(/\r/g, "").replace(/[ \t]+/g, " ").trim();
  if (b.length === 0) throw new ContactError("empty_body");
  if (b.length > MAX_BODY_CHARS) throw new ContactError("too_long");
  return b;
}

/** Step 1: preview. Nothing is sent. The body itself is not stored, only its hash. */
export async function previewMessage(
  accountId: string,
  input: { contactId: string; body: string; includeLocation: boolean; idempotencyKey: string },
  messagingEnabled: boolean,
  q?: Queryable,
): Promise<MessagePreview> {
  const db = q ?? (await getDb());
  await guard(accountId, messagingEnabled, db);
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(input.idempotencyKey)) throw new ContactError("invalid_state");
  const body = cleanBody(input.body);
  const c = await db.query<{ label_enc: string; address_enc: string; status: string }>("SELECT label_enc, address_enc, status FROM contacts WHERE id = $1 AND account_id = $2", [input.contactId, accountId]);
  const contact = c.rows[0];
  if (!contact) throw new ContactError("not_found");
  if (contact.status !== "verified") throw new ContactError("not_verified");
  if (input.includeLocation && !(await hasConsent(accountId, "location_share", db))) throw new ContactError("location_not_authorized");
  const existing = await db.query<{ id: string; status: MessagePreview["status"]; body_sha256: string; include_location: boolean }>(
    "SELECT id, status, body_sha256, include_location FROM contact_messages WHERE account_id = $1 AND idempotency_key = $2",
    [accountId, input.idempotencyKey],
  );
  let messageId: string;
  let status: MessagePreview["status"] = "previewed";
  if (existing.rows[0]) {
    messageId = existing.rows[0].id;
    status = existing.rows[0].status;
    if (status === "previewed") {
      await db.query("UPDATE contact_messages SET body_sha256 = $1, include_location = $2 WHERE id = $3 AND status = 'previewed'", [sha256(body), input.includeLocation, messageId]);
    }
  } else {
    const ins = await db.query<{ id: string }>(
      "INSERT INTO contact_messages (account_id, contact_id, idempotency_key, status, body_sha256, include_location) VALUES ($1,$2,$3,'previewed',$4,$5) RETURNING id",
      [accountId, input.contactId, input.idempotencyKey, sha256(body), input.includeLocation],
    );
    messageId = ins.rows[0]!.id;
  }
  return {
    messageId,
    to: { label: decryptField(contact.label_enc, labelAad(accountId)), maskedAddress: maskEmail(decryptField(contact.address_enc, addrAad(accountId))) },
    body,
    includeLocation: input.includeLocation,
    status,
  };
}

export async function cancelMessage(accountId: string, messageId: string, q?: Queryable): Promise<void> {
  const db = q ?? (await getDb());
  const r = await db.query("UPDATE contact_messages SET status = 'canceled', finished_at = now() WHERE id = $1 AND account_id = $2 AND status = 'previewed'", [messageId, accountId]);
  if (r.rowCount === 0) throw new ContactError("invalid_state");
}

export interface SendResult {
  status: "sent" | "failed" | "pending" | "canceled";
  /** True when this call did not cause a delivery because one was already attempted. */
  duplicate: boolean;
}

/**
 * Step 2: explicit final confirmation. The claim `previewed -> pending` is a single
 * conditional UPDATE, so two simultaneous confirmations cannot both deliver.
 */
export async function confirmAndSend(
  accountId: string,
  input: { messageId: string; body: string; location?: { lat: number; lon: number; accuracyM?: number } | null; locale: string },
  messagingEnabled: boolean,
  q?: Queryable,
): Promise<SendResult> {
  const db = q ?? (await getDb());
  await guard(accountId, messagingEnabled, db);
  const body = cleanBody(input.body);
  const m = await db.query<{ status: SendResult["status"] | "previewed"; body_sha256: string; include_location: boolean; contact_id: string }>(
    "SELECT status, body_sha256, include_location, contact_id FROM contact_messages WHERE id = $1 AND account_id = $2",
    [input.messageId, accountId],
  );
  const msg = m.rows[0];
  if (!msg) throw new ContactError("not_found");
  if (msg.status === "canceled") throw new ContactError("already_canceled");
  if (msg.status !== "previewed") return { status: msg.status, duplicate: true };
  if (msg.body_sha256 !== sha256(body)) throw new ContactError("body_changed");
  if (input.location && !msg.include_location) throw new ContactError("location_not_authorized");
  if (input.location && !(await hasConsent(accountId, "location_share", db))) throw new ContactError("location_not_authorized");

  const claim = await db.query("UPDATE contact_messages SET status = 'pending', confirmed_at = now() WHERE id = $1 AND account_id = $2 AND status = 'previewed'", [input.messageId, accountId]);
  if (claim.rowCount === 0) {
    const again = await db.query<{ status: SendResult["status"] }>("SELECT status FROM contact_messages WHERE id = $1", [input.messageId]);
    return { status: again.rows[0]?.status ?? "pending", duplicate: true };
  }
  const c = await db.query<{ address_enc: string; status: string }>("SELECT address_enc, status FROM contacts WHERE id = $1 AND account_id = $2", [msg.contact_id, accountId]);
  if (!c.rows[0] || c.rows[0].status !== "verified") {
    await db.query("UPDATE contact_messages SET status = 'failed', error_code = 'contact_not_verified', finished_at = now() WHERE id = $1", [input.messageId]);
    return { status: "failed", duplicate: false };
  }
  const to = decryptField(c.rows[0].address_enc, addrAad(accountId));
  const he = input.locale === "he";
  let text = body;
  if (input.location && msg.include_location) {
    const { lat, lon } = input.location;
    if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) throw new ContactError("invalid_state");
    const coords = `${lat.toFixed(5)},${lon.toFixed(5)}`;
    text += he ? `\n\nהמיקום ששיתפתי כרגע: https://www.openstreetmap.org/?mlat=${lat.toFixed(5)}&mlon=${lon.toFixed(5)} (${coords})` : `\n\nThe location I chose to share right now: https://www.openstreetmap.org/?mlat=${lat.toFixed(5)}&mlon=${lon.toFixed(5)} (${coords})`;
  }
  text += he
    ? `\n\n—\nההודעה נכתבה ואושרה על ידי השולח/ת ונשלחה דרך ${brand.nameHe}. השירות אינו שירות חירום. אם יש חשש לסכנה מיידית, יש לפנות למוקד החירום המקומי.`
    : `\n\n—\nThis message was written and approved by the sender and sent through ${brand.nameEn}. This is not an emergency service. If you fear immediate danger, contact your local emergency number.`;
  try {
    const res = await getEmailProvider().send({ to, idempotencyKey: `msg:${input.messageId}`, subject: he ? "הודעה אישית אליך" : "A personal message for you", text });
    await db.query("UPDATE contact_messages SET status = 'sent', provider_ref = $2, finished_at = now() WHERE id = $1", [input.messageId, res.providerRef]);
    void recordMetric("contact_message_sent", 1);
    return { status: "sent", duplicate: false };
  } catch (e) {
    await db.query("UPDATE contact_messages SET status = 'failed', error_code = $2, finished_at = now() WHERE id = $1", [input.messageId, String((e as Error).message).slice(0, 60)]);
    return { status: "failed", duplicate: false };
  }
}

export async function messageStatus(accountId: string, messageId: string, q?: Queryable): Promise<MessagePreview["status"] | null> {
  const db = q ?? (await getDb());
  const r = await db.query<{ status: MessagePreview["status"] }>("SELECT status FROM contact_messages WHERE id = $1 AND account_id = $2", [messageId, accountId]);
  return r.rows[0]?.status ?? null;
}

/**
 * Human handoff and official emergency integrations: interface only, permanently disabled
 * until written partnerships, staffing, clinical/legal approval and testing exist.
 */
export interface HumanHandoffProvider {
  requestHandoff(input: { country: string; language: string }): Promise<never>;
}
export const disabledHandoff: HumanHandoffProvider = {
  async requestHandoff() {
    throw new Error("human_handoff_disabled_pending_partnership_and_approval");
  },
};
