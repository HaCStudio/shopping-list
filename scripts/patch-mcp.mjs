import fs from "node:fs";
import path from "node:path";

const mcpDir = path.resolve(process.argv[2] || "./shufersal-mcp");

// 1. Patch src/browser.ts for Docker (--no-sandbox, --disable-dev-shm-usage, executablePath)
const browserPath = path.join(mcpDir, "src/browser.ts");
let browserTs = fs.readFileSync(browserPath, "utf-8");

const oldLaunch = `        const browser = await puppeteer.launch({
            args: ["--enable-save-password-bubble"],
            userDataDir: CONFIG.USER_DATA_DIR,
            headless: false,
        });`;

const newLaunch = `        const browser = await puppeteer.launch({
            executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
            args: [
                "--no-sandbox",
                "--disable-setuid-sandbox",
                "--disable-dev-shm-usage",
                "--enable-save-password-bubble",
            ],
            userDataDir: CONFIG.USER_DATA_DIR,
            headless: false,
        });`;

if (!browserTs.includes(oldLaunch)) {
  if (!browserTs.includes("--no-sandbox")) {
    throw new Error("Could not find puppeteer.launch block in src/browser.ts");
  }
} else {
  browserTs = browserTs.replace(oldLaunch, newLaunch);
  fs.writeFileSync(browserPath, browserTs, "utf-8");
  console.log("Patched src/browser.ts for Docker/Chromium.");
}

// 2. Patch src/tools/open-shufersal.ts to auto-login when SHUFERSAL_EMAIL & SHUFERSAL_PASSWORD are set
const openPath = path.join(mcpDir, "src/tools/open-shufersal.ts");
let openTs = fs.readFileSync(openPath, "utf-8");

const oldGoto = `				const page = await ensureBrowser();
				await page.goto(CONFIG.SHUFERSAL_BASE_URL);`;

const newGoto = `				const page = await ensureBrowser();
				await page.goto(CONFIG.SHUFERSAL_BASE_URL, { waitUntil: "domcontentloaded" });

				const email = process.env.SHUFERSAL_EMAIL;
				const password = process.env.SHUFERSAL_PASSWORD;
				if (email && password) {
					try {
						const needsLogin = await page.evaluate(() => {
							return !!document.querySelector('a[href*="/login"], .login-link, [data-target*="login"]');
						});
						if (needsLogin) {
							await page.goto(\`\${CONFIG.SHUFERSAL_BASE_URL}login\`, { waitUntil: "networkidle2" });
							const emailSel = 'input[name="j_username"], #j_username, input[type="email"]';
							const passSel = 'input[name="j_password"], #j_password, input[type="password"]';
							if (await page.$(emailSel) && await page.$(passSel)) {
								await page.type(emailSel, email, { delay: 20 });
								await page.type(passSel, password, { delay: 20 });
								await Promise.all([
									page.waitForNavigation({ waitUntil: "networkidle2", timeout: 15000 }).catch(() => {}),
									page.click('button[type="submit"], input[type="submit"]'),
								]);
							}
						}
					} catch (loginErr) {
						console.error("Auto-login attempt failed:", loginErr);
					}
				}`;

if (!openTs.includes(oldGoto)) {
  if (!openTs.includes("SHUFERSAL_EMAIL")) {
    throw new Error("Could not find page.goto block in src/tools/open-shufersal.ts");
  }
} else {
  openTs = openTs.replace(oldGoto, newGoto);
  fs.writeFileSync(openPath, openTs, "utf-8");
  console.log("Patched src/tools/open-shufersal.ts for auto-login.");
}

// 3. Add live cart tools to the upstream MCP server.
const cartToolsPath = new URL("./cart-tools.ts", import.meta.url);
fs.copyFileSync(cartToolsPath, path.join(mcpDir, "src/tools/cart-tools.ts"));
const indexPath = path.join(mcpDir, "src/index.ts");
let indexTs = fs.readFileSync(indexPath, "utf-8");
const anchor = "registerAddToShufersalCartTool(server);";
if (!indexTs.includes("registerCartTools(server);")) {
  if (!indexTs.includes(anchor)) throw new Error("Could not locate MCP tool registration");
  indexTs = 'import { registerCartTools } from "./tools/cart-tools.js";\n' + indexTs.replace(anchor, anchor + "\nregisterCartTools(server);");
  // Preserve the shebang as the first line.
  indexTs = indexTs.replace(/^(.*\n)(#!.*\n)/, "$2$1");
  fs.writeFileSync(indexPath, indexTs, "utf-8");
}
