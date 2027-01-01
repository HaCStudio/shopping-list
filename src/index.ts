import { Bot } from "grammy";
import fs from "node:fs";
import path from "node:path";
import { processShoppingMessage } from "./shopping.js";
import { CONFIG } from "./config.js";
import { ShufersalMcpClient } from "./mcp-client.js";
import { parseShoppingMessage } from "./parser.js";
import { SequentialQueue } from "./queue.js";
import { retryTelegram, runShoppingJob } from "./telegram-feedback.js";

const bot = new Bot(CONFIG.telegramBotToken);
const mcp = new ShufersalMcpClient();
const queue = new SequentialQueue();
// Serialize Telegram feedback separately from the single-browser cart queue.
const feedbackQueue = new SequentialQueue();

function send<T>(request: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  return feedbackQueue.enqueue(() => retryTelegram(request, signal));
}

// grammY otherwise stops long polling on an unhandled middleware error.
bot.catch(error => console.error("Telegram update failed:", error.error));

// Keep the selected product codes for reply operations across restarts.
// The browser data directory is already persisted by the Home Assistant add-on.
const messageFile = path.join(CONFIG.puppeteerUserDataDir, "telegram-shopping-messages.json");
const messageProducts = new Map<string, string[]>();
if (fs.existsSync(messageFile)) {
  const saved = JSON.parse(fs.readFileSync(messageFile, "utf8")) as [string, string[]][];
  for (const [key, codes] of saved) messageProducts.set(key, codes);
}

function saveMessages(): void {
  fs.mkdirSync(path.dirname(messageFile), { recursive: true });
  fs.writeFileSync(messageFile + ".tmp", JSON.stringify([...messageProducts]));
  fs.renameSync(messageFile + ".tmp", messageFile);
}

function isAuthorized(chatId: number): boolean {
  if (CONFIG.allowedChatIds.size === 0) return true;
  return CONFIG.allowedChatIds.has(String(chatId));
}

bot.command("start", async (ctx) => {
  if (!isAuthorized(ctx.chat.id)) return;
  void send(() => ctx.reply(
    `Shopping List Bot ready!\nChat ID: \`${ctx.chat.id}\`\nSend any item name (e.g. "2 חלב 3%") to add it to your Shufersal cart.`,
    { parse_mode: "Markdown" }
  )).catch(error => console.warn("Failed to send /start reply:", error));
});

bot.command("status", async (ctx) => {
  if (!isAuthorized(ctx.chat.id)) return;
  try {
    await queue.enqueue(() => mcp.ensureOpened());
  } catch (err) {
    void send(() => ctx.reply(`Shufersal MCP error: ${(err as Error).message}`)).catch(error => console.warn("Failed to send /status reply:", error));
    return;
  }
  void send(() => ctx.reply("Authenticated to Shufersal.")).catch(error => console.warn("Failed to send /status reply:", error));
});

bot.on("message:text", async (ctx) => {
  if (!isAuthorized(ctx.chat.id)) {
    console.warn(`Ignored message from unauthorized chat ${ctx.chat.id}`);
    return;
  }

  const text = ctx.message.text;
  if (parseShoppingMessage(text).length === 0) return;

  const chatId = ctx.chat.id;
  const messageId = ctx.message.message_id;
  const reply = ctx.message.reply_to_message;
  // A reply to a bot response or a non-shopping message must not search or
  // accidentally remove a similarly named item.
  if (reply && (!reply.text || reply.from?.is_bot || parseShoppingMessage(reply.text).length === 0)) return;

  // Acknowledge the update only after cart processing, not Telegram feedback.
  // Telegram reaction/reply failures never hold the cart queue.
  const job = runShoppingJob(() => queue.enqueue(async () => {
    const targetKey = reply ? `${chatId}:${reply.message_id}` : undefined;
    const result = await processShoppingMessage(mcp, text, reply && targetKey ? {
      text: reply.text!,
      codes: messageProducts.get(targetKey),
    } : undefined);
    if (targetKey) messageProducts.set(targetKey, []);
    messageProducts.set(`${chatId}:${messageId}`, result.codes);
    saveMessages();
    console.log(`Processed shopping message ${messageId}: ${result.reaction}`);
    return result;
  }), {
    react: async (emoji, signal) => {
      await send(() => bot.api.setMessageReaction(chatId, messageId, [
        { type: "emoji", emoji },
      ]), signal);
    },
    reply: message => send(() => ctx.reply(message, {
      reply_parameters: { message_id: messageId },
    })),
    log: (message, error) => console.warn(`Shopping message ${messageId}: ${message}`, error),
  });
  void job.delivered.catch(error => console.error(`Unexpected shopping job error (${messageId}):`, error));
  await job.processed;
});

async function start() {
  console.log("Starting Shufersal Shopping Bot...");
  await mcp.connect();

  try {
    console.log("Opening Shufersal browser session...");
    await mcp.ensureOpened();
    console.log("Shufersal browser session is ready.");
  } catch (err) {
    console.warn("Initial open_shufersal failed (will retry on first message):", err);
  }

  const shutdown = async () => {
    console.log("Shutting down...");
    bot.stop();
    await mcp.close();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  await bot.start({
    onStart: (botInfo) => {
      console.log(`Bot @${botInfo.username} is running and ready for items.`);
    },
  });
}

start().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
