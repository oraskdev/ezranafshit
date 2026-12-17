import { existsSync, readFileSync } from "node:fs";

/** Validates the task ledger: every brief section is covered, states are legal, evidence paths exist. */
interface Task {
  id: string;
  section: string;
  title: string;
  deps: string[];
  acceptance: string[];
  status: string;
  validation: { simulated: string; live: string };
  evidence: string[];
  blocker: string | null;
  next: string | null;
}
const STATES = ["planned", "active", "blocked", "implemented", "verified", "external-review"];
const ledger = JSON.parse(readFileSync("tasks.json", "utf8")) as { tasks: Task[] };
const problems: string[] = [];
const ids = new Set(ledger.tasks.map((t) => t.id));
if (ids.size !== ledger.tasks.length) problems.push("duplicate task ids");
for (const section of ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13"]) {
  if (!ledger.tasks.some((t) => t.section === section)) problems.push(`section ${section} has no task`);
}
for (const t of ledger.tasks) {
  if (!STATES.includes(t.status)) problems.push(`${t.id}: illegal status "${t.status}"`);
  if (!t.acceptance?.length) problems.push(`${t.id}: no acceptance tests`);
  if (!t.validation?.simulated || !t.validation?.live) problems.push(`${t.id}: simulated and live validation must both be stated`);
  for (const d of t.deps ?? []) if (!ids.has(d)) problems.push(`${t.id}: unknown dependency ${d}`);
  if (t.status === "blocked" && !t.blocker) problems.push(`${t.id}: blocked without a blocker`);
  if ((t.status === "verified" || t.status === "implemented") && !(t.evidence?.length > 0)) problems.push(`${t.id}: ${t.status} without evidence`);
  for (const e of t.evidence ?? []) {
    const file = e.split("#")[0]!.split(" ")[0]!;
    if (!/^https?:/.test(file) && !existsSync(file)) problems.push(`${t.id}: evidence path missing: ${file}`);
  }
}
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
const count = (s: string) => ledger.tasks.filter((t) => t.status === s).length;
console.log(`task ledger ok: ${ledger.tasks.length} tasks (${STATES.map((s) => `${s} ${count(s)}`).join(", ")})`);
