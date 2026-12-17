import { createPgDb, type Db } from "../src/db";

/**
 * Retention job. Run daily (Render cron). Guest sessions need no job: they expire in the
 * volatile store on their own. This prunes rows whose purpose has ended.
 */
export async function runRetention(db: Db): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  const del = async (name: string, sql: string) => {
    out[name] = (await db.query(sql)).rowCount;
  };
  await del("expired_account_sessions", "DELETE FROM account_sessions WHERE expires_at < now() - interval '1 day' OR revoked_at < now() - interval '1 day'");
  await del("expired_admin_sessions", "DELETE FROM admin_sessions WHERE expires_at < now() - interval '7 days' OR revoked_at < now() - interval '7 days'");
  await del("unverified_contacts", "DELETE FROM contacts WHERE status = 'pending' AND verify_expires_at < now()");
  await del("abandoned_previews", "DELETE FROM contact_messages WHERE status = 'previewed' AND created_at < now() - interval '1 day'");
  await del("stuck_pending_marked_failed", "UPDATE contact_messages SET status = 'failed', error_code = 'stuck_pending', finished_at = now() WHERE status = 'pending' AND confirmed_at < now() - interval '1 hour'");
  await del("old_contact_messages", "DELETE FROM contact_messages WHERE status IN ('sent','failed','canceled') AND created_at < now() - interval '90 days'");
  await del("old_webhook_events", "DELETE FROM finance.webhook_events WHERE received_at < now() - interval '180 days'");
  await del("old_usage_buckets", "DELETE FROM usage_buckets WHERE bucket_start < now() - interval '25 months'");
  await del("old_latency", "DELETE FROM latency_histograms WHERE bucket_start < now() - interval '13 months'");
  return out;
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  const db = await createPgDb(process.env.DATABASE_URL, { max: 1 });
  try {
    console.log(JSON.stringify({ event: "retention", ...(await runRetention(db)) }));
  } finally {
    await db.close();
  }
}
if (process.argv[1]?.endsWith("retention.ts")) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
