export const dynamic = "force-dynamic";

/** Liveness: the process answers. No dependencies are touched. */
export function GET() {
  return new Response(JSON.stringify({ status: "ok" }), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
}
