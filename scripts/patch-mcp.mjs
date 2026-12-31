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

// 2. Replace the upstream opener with verified session recovery.
fs.copyFileSync(new URL("./open-shufersal.ts", import.meta.url), path.join(mcpDir, "src/tools/open-shufersal.ts"));
fs.copyFileSync(new URL("./session-policy.ts", import.meta.url), path.join(mcpDir, "src/session-policy.ts"));
console.log("Installed Shufersal session verification and automatic login.");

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
