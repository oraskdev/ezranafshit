import { getEnv, isSimulated } from "@/config/env";
import { getFlags } from "@/config/flags";
import { getDb } from "@/db";
import { getKv } from "@/session/store";

export const dynamic = "force-dynamic";

declare global {
  var __hfyDraining: boolean | undefined;
}
if (!globalThis.__hfyDraining && typeof process !== "undefined" && process.env.NEXT_RUNTIME !== "edge") {
  globalThis.__hfyDraining = false;
  // Graceful draining: after SIGTERM readiness fails so the load balancer stops sending new work.
  process.once("SIGTERM", () => {
    globalThis.__hfyDraining = true;
  });
}

/** Readiness: dependencies answer and configuration is valid. Reveals no secret values. */
export async function GET() {
  const checks: Record<string, "ok" | "fail"> = {};
  let env;
  try {
    env = getEnv();
    checks.config = "ok";
  } catch {
    checks.config = "fail";
  }
  try {
    await (await getDb()).query("SELECT 1");
    checks.database = "ok";
  } catch {
    checks.database = "fail";
  }
  try {
    checks.coordination = (await getKv().ping()) ? "ok" : "fail";
  } catch {
    checks.coordination = "fail";
  }
  const draining = globalThis.__hfyDraining === true;
  const ready = !draining && Object.values(checks).every((c) => c === "ok");
  let flags: Record<string, boolean> | null = null;
  try {
    flags = await getFlags();
  } catch {
    flags = null;
  }
  return new Response(JSON.stringify({ status: ready ? "ready" : draining ? "draining" : "not_ready", checks, environment: env?.APP_ENV ?? "unknown", simulated: env ? isSimulated(env).parts : [], flags }), {
    status: ready ? 200 : 503,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}
