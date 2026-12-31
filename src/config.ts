import "dotenv/config";
import fs from "node:fs";
import path from "node:path";

interface HaOptions {
  telegram_bot_token?: string;
  allowed_chat_ids?: string[];
  shufersal_email?: string;
  shufersal_password?: string;
}

function loadHaOptions(): HaOptions {
  const optionsPath = "/data/options.json";
  if (fs.existsSync(optionsPath)) {
    try {
      return JSON.parse(fs.readFileSync(optionsPath, "utf-8")) as HaOptions;
    } catch (err) {
      console.warn("Failed to parse /data/options.json:", err);
    }
  }
  return {};
}

const haOptions = loadHaOptions();

const token =
  process.env.TELEGRAM_BOT_TOKEN || haOptions.telegram_bot_token || "";

if (!token) {
  throw new Error(
    "Missing TELEGRAM_BOT_TOKEN (set in .env or Home Assistant add-on options)"
  );
}

const envChatIds = (process.env.ALLOWED_CHAT_IDS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const allowedChatIds = new Set<string>(
  envChatIds.length > 0 ? envChatIds : haOptions.allowed_chat_ids || []
);

export const CONFIG = {
  telegramBotToken: token,
  allowedChatIds,
  shufersalEmail:
    process.env.SHUFERSAL_EMAIL || haOptions.shufersal_email || "",
  shufersalPassword:
    process.env.SHUFERSAL_PASSWORD || haOptions.shufersal_password || "",
  shufersalMcpPath: path.resolve(
    process.env.SHUFERSAL_MCP_PATH || "./shufersal-mcp/dist/index.js"
  ),
  puppeteerUserDataDir: path.resolve(
    process.env.PUPPETEER_USER_DATA_DIR || "./puppeteer-user-data"
  ),
};
