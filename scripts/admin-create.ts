import { randomBytes } from "node:crypto";
import { createAdmin, ROLES, type Role } from "../src/admin/auth";
import { createPgDb, setDbForTests } from "../src/db";

/**
 * Creates an admin user. There are no default accounts.
 * Usage: tsx scripts/admin-create.ts <email> <role> [--print-secret]
 * The password is read from ADMIN_PASSWORD or generated. Secrets are printed once to this terminal only.
 */
async function main() {
  const [email, role] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  if (!email || !role || !ROLES.includes(role as Role)) throw new Error(`usage: admin-create <email> <${ROLES.join("|")}>`);
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  const db = await createPgDb(process.env.DATABASE_URL, { max: 1 });
  setDbForTests(db);
  const generated = !process.env.ADMIN_PASSWORD;
  const password = process.env.ADMIN_PASSWORD ?? randomBytes(18).toString("base64url");
  try {
    const out = await createAdmin(email, password, role as Role, db);
    console.log(`admin created: ${email} (${role})`);
    if (generated) console.log(`one-time password (store it in a password manager now): ${password}`);
    console.log(`authenticator setup key: ${out.totpSecret}`);
    console.log(`authenticator URI: ${out.otpauthUrl}`);
  } finally {
    await db.close();
  }
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
