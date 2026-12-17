import { mkdirSync, writeFileSync } from "node:fs";

/**
 * Simulated concurrency profiles. Usage: BASE_URL=http://localhost:3000 tsx scripts/load.ts <profile> [--allow-large]
 * Profiles: 100, 1000, 10000, 100000 virtual users. Each user: start a text session, three turns, end.
 * Run ONLY against an isolated instance you are authorised to load, with fake providers.
 * Large profiles refuse to run without --allow-large and are reported as NOT RUN: planned load is never reported as tested.
 */
const base = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const users = Number(process.argv[2] ?? 100);
const allowLarge = process.argv.includes("--allow-large");
const concurrency = Math.min(users, Number(process.env.LOAD_CONCURRENCY ?? 200));
const TURNS = ["שלום, רציתי לדבר קצת", "עבר עליי יום עמוס בעבודה", "תודה שהקשבת"];

interface Sample {
  ms: number;
  ok: boolean;
  kind: string;
  status: number;
}
const samples: Sample[] = [];
const timed = async (kind: string, fn: () => Promise<Response>): Promise<Response | null> => {
  const t0 = performance.now();
  try {
    const res = await fn();
    if (kind === "turn") await res.text();
    samples.push({ ms: performance.now() - t0, ok: res.ok, kind, status: res.status });
    return res;
  } catch {
    samples.push({ ms: performance.now() - t0, ok: false, kind, status: 0 });
    return null;
  }
};

async function user(i: number): Promise<void> {
  const headers = { "content-type": "application/json", origin: base, "x-forwarded-for": `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}` };
  const start = await timed("start", () => fetch(`${base}/api/session/start`, { method: "POST", headers, body: JSON.stringify({ channel: "text", locale: "he", country: "IL", adultConfirmed: true, disclosureAccepted: true }) }));
  if (!start?.ok) return;
  const s = (await start.json()) as { credential: string; context: string };
  let context = s.context;
  for (let t = 0; t < TURNS.length; t++) {
    const t0 = performance.now();
    try {
      const res = await fetch(`${base}/api/chat/turn`, { method: "POST", headers: { ...headers, "x-session-credential": s.credential }, body: JSON.stringify({ text: TURNS[t], context, turnId: `load-${i}-${t}-00000` }) });
      const body = await res.text();
      samples.push({ ms: performance.now() - t0, ok: res.ok && body.includes('"type":"final"'), kind: "turn", status: res.status });
      const ctxLine = body.split("\n").find((l) => l.includes('"type":"context"'));
      if (ctxLine) context = (JSON.parse(ctxLine) as { context: string }).context;
    } catch {
      samples.push({ ms: performance.now() - t0, ok: false, kind: "turn", status: 0 });
    }
  }
  await timed("end", () => fetch(`${base}/api/session/end`, { method: "POST", headers: { ...headers, "x-session-credential": s.credential } }));
}

const pct = (xs: number[], p: number) => (xs.length ? Math.round([...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))]!) : null);

async function main() {
  mkdirSync("reports", { recursive: true });
  const out = `reports/load-${users}.json`;
  if (users > 2000 && !allowLarge) {
    const report = { profile: users, status: "NOT RUN", reason: "Exceeds the isolated capacity available for this run. Requires an authorised, isolated environment sized for it and --allow-large.", generatedAt: new Date().toISOString() };
    writeFileSync(out, JSON.stringify(report, null, 2) + "\n");
    console.log(JSON.stringify(report));
    return;
  }
  const ready = (await (await fetch(`${base}/api/ready`)).json()) as { simulated: string[]; environment: string };
  if (!ready.simulated.includes("llm")) throw new Error("refusing to load-test an instance with a real (paid) language model");
  const t0 = performance.now();
  let next = 0;
  let peakActive = 0;
  let active = 0;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (next < users) {
        const i = next++;
        active++;
        peakActive = Math.max(peakActive, active);
        await user(i);
        active--;
      }
    }),
  );
  const seconds = (performance.now() - t0) / 1000;
  const turns = samples.filter((s) => s.kind === "turn");
  const errors = samples.filter((s) => !s.ok);
  const byStatus: Record<string, number> = {};
  for (const e of errors) byStatus[`${e.kind}:${e.status}`] = (byStatus[`${e.kind}:${e.status}`] ?? 0) + 1;
  const report = {
    profile: users,
    status: "RUN",
    target: base,
    environment: ready.environment,
    providers: "fake (simulation). Latencies say nothing about real model latency.",
    client: { concurrency, peakConcurrentUsers: peakActive, node: process.version },
    durationSeconds: Math.round(seconds * 10) / 10,
    requests: samples.length,
    throughputRps: Math.round((samples.length / seconds) * 10) / 10,
    turnLatencyMs: { p50: pct(turns.map((t) => t.ms), 0.5), p95: pct(turns.map((t) => t.ms), 0.95), max: pct(turns.map((t) => t.ms), 1) },
    startLatencyMs: { p50: pct(samples.filter((s) => s.kind === "start").map((t) => t.ms), 0.5), p95: pct(samples.filter((s) => s.kind === "start").map((t) => t.ms), 0.95) },
    errors: { count: errors.length, ratePct: Math.round((errors.length / Math.max(1, samples.length)) * 1000) / 10, byKindAndStatus: byStatus },
    clientMemoryMb: Math.round(process.memoryUsage().rss / 1_048_576),
    generatedAt: new Date().toISOString(),
  };
  writeFileSync(out, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
