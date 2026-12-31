// Installed in shufersal-mcp/src/tools by patch-mcp.mjs.
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Page } from "puppeteer";
import { ensureBrowser } from "../browser.js";
import { CONFIG } from "../config.js";
import { SessionGuard } from "../session-policy.js";

const guard = new SessionGuard();
const base = new URL(CONFIG.SHUFERSAL_BASE_URL);
const loginUrl = new URL("login", base);
const timeout = 30_000;

function isShufersalPage(page: Page): boolean {
  try { return new URL(page.url()).origin === base.origin; }
  catch { return false; }
}

/** Probe a protected page rather than trusting the old browser's DOM/cookies. */
async function sessionIsAuthenticated(page: Page): Promise<boolean> {
  return page.evaluate(async (baseUrl) => {
    const protectedUrl = new URL("wish-lists/main", baseUrl);
    const response = await fetch(protectedUrl, {
      credentials: "include",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    const finalUrl = new URL(response.url);
    if (finalUrl.origin !== protectedUrl.origin) {
      throw new Error("Unexpected Shufersal session redirect");
    }
    if (response.status === 401 || /\/login(?:\/|$)/.test(finalUrl.pathname)) return false;
    if (!response.ok) throw new Error("Shufersal session check failed: HTTP " + response.status);
    const html = await response.text();
    const doc = new DOMParser().parseFromString(html, "text/html");
    if (doc.querySelector(".title-notAnonymous")) return true;
    if (doc.querySelector("#j_username, #j_password, .title-anonymous")) return false;
    throw new Error("Could not verify Shufersal account session");
  }, base.href);
}

/** Use the normal first-party login form; never log the entered credentials. */
async function login(page: Page, email: string, password: string): Promise<void> {
  try {
    await page.goto(loginUrl.href, { waitUntil: "domcontentloaded", timeout });

    // Another browser session may have already authenticated.
    if (!isShufersalPage(page)) throw new Error("Unexpected login redirect");
    if (!/\/login(?:\/|$)/.test(new URL(page.url()).pathname)) {
      if (await sessionIsAuthenticated(page)) return;
      throw new Error("Unexpected login page");
    }
    const userSelector = "#j_username";
    const passwordSelector = "#j_password";
    const submitSelector = ".btn-login";
    for (const selector of [userSelector, passwordSelector, submitSelector]) {
      await page.waitForSelector(selector, { visible: true, timeout });
    }
    const trustedForm = await page.evaluate((user, pass, submit, origin) => {
      if (location.origin !== origin) return false;
      const userInput = document.querySelector<HTMLInputElement>(user);
      const passInput = document.querySelector<HTMLInputElement>(pass);
      const button = document.querySelector(submit);
      const form = passInput?.form;
      return !!(userInput && passInput && button && form &&
        userInput.form === form && form.contains(button) &&
        new URL(form.action, location.href).origin === origin);
    }, userSelector, passwordSelector, submitSelector, base.origin);
    if (!trustedForm) throw new Error("Unexpected login form");

    for (const [selector, value] of [[userSelector, email], [passwordSelector, password]]) {
      await page.click(selector, { clickCount: 3 });
      await page.keyboard.press("Backspace");
      await page.type(selector, value);
    }
    await page.click(submitSelector);

    // The website either navigates away from /login or shows an error modal.
    const outcome = await page.waitForFunction(() => {
      if (!/\/login(?:\/|$)/.test(location.pathname)) return "navigation";
      const modal = document.querySelector<HTMLElement>(".modal.message-modal.error.in");
      if (modal && modal.offsetWidth && modal.offsetHeight) return "error";
      return false;
    }, { timeout });
    if (await outcome.jsonValue() !== "navigation" || !isShufersalPage(page)) {
      throw new Error("Login rejected");
    }

    // Reload the main page so cart JS and CSRF state belong to the new session.
    await page.goto(base.href, { waitUntil: "domcontentloaded", timeout });
    if (!isShufersalPage(page)) throw new Error("Unexpected redirect after login");
  } catch {
    // Browser errors may contain form or request details; keep diagnostics generic.
    throw new Error("Automatic Shufersal login failed. Check your email and password or open the add-on Web UI.");
  }
}

export const registerOpenShufersalTool = (server: McpServer) => {
  server.registerTool("open_shufersal", {
    description: "Open Shufersal and verify or restore the authenticated browser session.",
    inputSchema: { hasCreatedShoppingList: z.boolean() },
  }, async ({ hasCreatedShoppingList }) => {
    try {
      if (!hasCreatedShoppingList) throw new Error("Create a shopping list before opening Shufersal.");
      const page = await ensureBrowser();
      if (!isShufersalPage(page)) {
        await page.goto(base.href, { waitUntil: "domcontentloaded", timeout });
        if (!isShufersalPage(page)) throw new Error("Unexpected Shufersal redirect");
      }

      const email = process.env.SHUFERSAL_EMAIL;
      const password = process.env.SHUFERSAL_PASSWORD;
      const result = await guard.ensure(
        () => sessionIsAuthenticated(page),
        email && password ? () => login(page, email, password) : undefined,
      );
      // The user may have manually completed login in the Web UI.
      if (/\/login(?:\/|$)/.test(new URL(page.url()).pathname)) {
        await page.goto(base.href, { waitUntil: "domcontentloaded", timeout });
      }
      if (!isShufersalPage(page)) throw new Error("Unexpected Shufersal redirect");
      return { content: [{ type: "text" as const, text: JSON.stringify(result) }] };
    } catch (error) {
      return { content: [{ type: "text" as const, text: (error as Error).message }], isError: true };
    }
  });
};
