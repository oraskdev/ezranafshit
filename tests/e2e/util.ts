import { readFileSync } from "node:fs";
import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { totpCode } from "../../src/security/crypto";

export const state = (): { password: string; owner: string; editor: string; totals: Record<string, number> } => JSON.parse(readFileSync("test-results/.e2e-state.json", "utf8"));

let counter = 10;
/** Each context looks like a different client, so rate limits behave as they would behind a real edge. */
export async function newClient(browser: Browser, opts: Parameters<Browser["newContext"]>[0] = {}): Promise<BrowserContext> {
  counter += 1;
  return browser.newContext({ locale: "he-IL", viewport: { width: 390, height: 844 }, permissions: ["microphone"], ...opts, extraHTTPHeaders: { "x-forwarded-for": `10.20.${Math.floor(counter / 250)}.${counter % 250}`, ...(opts?.extraHTTPHeaders ?? {}) } });
}

export async function startChat(page: Page): Promise<void> {
  await page.goto("/chat");
  await page.getByTestId("gate-start").click();
  await expect(page.getByTestId("conversation")).toBeVisible();
}

export async function say(page: Page, text: string): Promise<void> {
  const before = await page.locator('[data-role="ai"]').count();
  await page.getByTestId("composer-input").fill(text);
  await page.getByTestId("composer-send").click();
  await expect.poll(async () => page.locator('[data-role="ai"]').count(), { timeout: 20_000 }).toBeGreaterThan(before);
  await expect(page.getByTestId("composer-send")).toBeDisabled(); // empty draft again: the turn finished
}

export async function adminSignIn(page: Page, who: "owner" | "editor"): Promise<void> {
  const s = state();
  await page.goto("/admin/login");
  await page.getByTestId("admin-email").fill(`${who}@e2e.test`);
  await page.getByTestId("admin-password").fill(s.password);
  await page.getByTestId("admin-submit").click();
  await page.getByTestId("admin-totp").fill(totpCode(s[who]));
  await page.getByTestId("admin-submit").click();
  await page.waitForURL("**/admin");
}

export const reauthCode = (who: "owner" | "editor") => totpCode(state()[who]);
