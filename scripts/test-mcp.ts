import "dotenv/config";
import path from "node:path";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const mcpPath = path.resolve(
  process.env.SHUFERSAL_MCP_PATH || "./shufersal-mcp/dist/index.js"
);
const userDataDir = path.resolve(
  process.env.PUPPETEER_USER_DATA_DIR || "./puppeteer-user-data"
);

const args = process.argv.slice(2);
const listOnly = args.includes("--list-only");
const autoAdd = args.includes("--add");
const queryArg = args.find((a) => a.startsWith("--query="))?.split("=")[1];

async function main() {
  console.log(`Starting shufersal-mcp from: ${mcpPath}`);
  console.log(`Using PUPPETEER_USER_DATA_DIR: ${userDataDir}`);

  const transport = new StdioClientTransport({
    command: "node",
    args: [mcpPath],
    env: {
      ...process.env,
      PUPPETEER_USER_DATA_DIR: userDataDir,
    },
  });

  const client = new Client(
    { name: "shufersal-mcp-tester", version: "0.1.0" },
    { capabilities: {} }
  );

  await client.connect(transport);
  console.log("Connected to shufersal-mcp!");

  const toolsResult = await client.listTools();
  console.log(
    "Available tools:",
    toolsResult.tools.map((t) => t.name).join(", ")
  );

  if (listOnly) {
    await client.close();
    return;
  }

  console.log("\n1) Calling open_shufersal...");
  const openRes = await client.callTool({
    name: "open_shufersal",
    arguments: { hasCreatedShoppingList: true },
  });
  console.log("open_shufersal:", JSON.stringify(openRes.content, null, 2));

  const rl = readline.createInterface({ input, output });
  await rl.question(
    "\nIf this is your first run, log into Shufersal in the opened browser window, then press Enter to continue..."
  );

  const query = queryArg || (await rl.question("Enter search query (e.g. חלב): "));
  console.log(`\n2) Calling search_shufersal for "${query}"...`);
  const searchRes = await client.callTool({
    name: "search_shufersal",
    arguments: { query },
  });
  console.log("search_shufersal:", JSON.stringify(searchRes.content, null, 2));

  if (autoAdd) {
    const text =
      (searchRes.content as Array<{ type: string; text?: string }>)?.[0]
        ?.text || "";
    const jsonMatch = text.match(/\[[\s\S]*\]/);
    if (jsonMatch) {
      const items = JSON.parse(jsonMatch[0]) as Array<{
        code: string;
        name: string;
        sellingMethod: string;
      }>;
      if (items.length > 0) {
        const first = items[0];
        console.log(`\n3) Adding top item: ${first.name} (${first.code})...`);
        const addRes = await client.callTool({
          name: "add_to_shufersal_cart",
          arguments: {
            product_id: first.code,
            sellingMethod: first.sellingMethod,
            qty: 1,
          },
        });
        console.log(
          "add_to_shufersal_cart:",
          JSON.stringify(addRes.content, null, 2)
        );
      } else {
        console.log("No items returned to add.");
      }
    } else {
      console.log("Could not parse JSON array from search results.");
    }
  }

  rl.close();
  await client.close();
}

main().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
