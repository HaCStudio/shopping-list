import { Bot } from "grammy";
import { CONFIG } from "./config.js";
import { ShufersalMcpClient } from "./mcp-client.js";
import { parseShoppingMessage } from "./parser.js";
import { SequentialQueue } from "./queue.js";

const bot = new Bot(CONFIG.telegramBotToken);
const mcp = new ShufersalMcpClient();
const queue = new SequentialQueue();

function isAuthorized(chatId: number): boolean {
  if (CONFIG.allowedChatIds.size === 0) return true;
  return CONFIG.allowedChatIds.has(String(chatId));
}

async function safeReact(
  chatId: number,
  messageId: number,
  emoji: "👀" | "👍" | "👎"
): Promise<void> {
  try {
    await bot.api.setMessageReaction(chatId, messageId, [
      { type: "emoji", emoji },
    ]);
  } catch (err) {
    console.warn(`Failed to set reaction ${emoji}:`, err);
  }
}

bot.command("start", async (ctx) => {
  if (!isAuthorized(ctx.chat.id)) return;
  await ctx.reply(
    `Shopping List Bot ready!\nChat ID: \`${ctx.chat.id}\`\nSend any item name (e.g. "2 חלב 3%") to add it to your Shufersal cart.`,
    { parse_mode: "Markdown" }
  );
});

bot.command("status", async (ctx) => {
  if (!isAuthorized(ctx.chat.id)) return;
  try {
    await queue.enqueue(() => mcp.ensureOpened());
    await ctx.reply("Connected to Shufersal MCP.");
  } catch (err) {
    await ctx.reply(`Shufersal MCP error: ${(err as Error).message}`);
  }
});

bot.on("message:text", async (ctx) => {
  if (!isAuthorized(ctx.chat.id)) {
    console.warn(`Ignored message from unauthorized chat ${ctx.chat.id}`);
    return;
  }

  const items = parseShoppingMessage(ctx.message.text);
  if (items.length === 0) return;

  const chatId = ctx.chat.id;
  const messageId = ctx.message.message_id;

  // Mark as read/processing immediately
  await safeReact(chatId, messageId, "👀");

  try {
    const addedNames: string[] = [];

    await queue.enqueue(async () => {
      for (const item of items) {
        const results = await mcp.search(item.query);
        if (results.length === 0) {
          throw new Error(`No results found for "${item.query}"`);
        }

        const top = results[0];
        await mcp.addToCart(top.code, top.sellingMethod, item.qty);
        addedNames.push(`${item.qty}x ${top.name}`);
      }
    });

    // Replace 👀 with 👍 once added to cart
    await safeReact(chatId, messageId, "👍");
    console.log(`Added to cart: ${addedNames.join(", ")}`);
  } catch (err) {
    await safeReact(chatId, messageId, "👎");
    await ctx.reply(`Could not add to cart: ${(err as Error).message}`, {
      reply_parameters: { message_id: messageId },
    });
  }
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
