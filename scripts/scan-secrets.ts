import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

/** Scans tracked and untracked (non-ignored) files for credential-shaped strings. Prints file and pattern name only. */
const PATTERNS: [string, RegExp][] = [
  ["openai_key", /sk-(?:proj-)?[A-Za-z0-9_-]{32,}/],
  ["anthropic_key", /sk-ant-[A-Za-z0-9_-]{24,}/],
  ["xai_key", /xai-[A-Za-z0-9]{40,}/],
  ["render_key", /rnd_[A-Za-z0-9]{24,}/],
  ["resend_key", /re_[A-Za-z0-9]{6,}_[A-Za-z0-9]{16,}/],
  ["stripe_key", /(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/],
  ["private_key", /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ["aws_key", /AKIA[0-9A-Z]{16}/],
  ["connection_string_with_password", /postgres(?:ql)?:\/\/[^:\s"']+:(?!hfy_local_dev|postgres@|\$\{|password@|<)[^@\s"']{8,}@(?!127\.0\.0\.1|localhost|db[:/]|postgres[:/])/],
];
const files = execSync("git ls-files --cached --others --exclude-standard", { encoding: "utf8" }).split("\n").filter(Boolean);
let hits = 0;
for (const file of files) {
  if (/\.(png|jpg|ico|woff2?)$/.test(file) || file === "pnpm-lock.yaml") continue;
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    continue;
  }
  for (const [name, re] of PATTERNS) {
    if (re.test(text)) {
      hits++;
      console.error(`SECRET PATTERN ${name} in ${file}`);
    }
  }
}
if (hits > 0) {
  console.error(`${hits} potential secret(s) found`);
  process.exit(1);
}
console.log(`secret scan clean (${files.length} files)`);
