import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { CONFIG } from "./config.js";

export interface ShufersalProduct {
  code: string;
  name: string;
  price?: {
    value?: number;
    formattedValue?: string;
  };
  sellingMethod: string | { code?: string };
  unitDescription?: string;
  brandName?: string;
}

type TextContent = Array<{ type: string; text?: string }>;

export class ShufersalMcpClient {
  private client: Client | null = null;
  private transport: StdioClientTransport | null = null;
  private siteOpened = false;

  async connect(): Promise<void> {
    if (this.client) return;

    this.transport = new StdioClientTransport({
      command: "node",
      args: [CONFIG.shufersalMcpPath],
      env: {
        ...process.env,
        PUPPETEER_USER_DATA_DIR: CONFIG.puppeteerUserDataDir,
        SHUFERSAL_EMAIL: CONFIG.shufersalEmail,
        SHUFERSAL_PASSWORD: CONFIG.shufersalPassword,
      },
    });

    this.client = new Client(
      { name: "telegram-shopping-bot", version: "0.1.0" },
      { capabilities: {} }
    );

    await this.client.connect(this.transport);
    console.log("Connected to shufersal-mcp");
  }

  async ensureOpened(): Promise<void> {
    await this.connect();
    if (this.siteOpened) return;

    const res = await this.client!.callTool({
      name: "open_shufersal",
      arguments: { hasCreatedShoppingList: true },
    });

    if (res.isError) {
      const msg = this.extractText(res.content as TextContent);
      throw new Error(`open_shufersal failed: ${msg}`);
    }

    this.siteOpened = true;
  }

  async search(query: string): Promise<ShufersalProduct[]> {
    await this.ensureOpened();

    const res = await this.client!.callTool({
      name: "search_shufersal",
      arguments: { query },
    });

    const text = this.extractText(res.content as TextContent);
    if (res.isError) {
      // Reset siteOpened in case page navigated away or session closed
      this.siteOpened = false;
      throw new Error(text || `Search failed for "${query}"`);
    }

    const jsonMatch = text.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
      return [];
    }

    return JSON.parse(jsonMatch[0]) as ShufersalProduct[];
  }

  async addToCart(
    productId: string,
    sellingMethod: string | { code?: string },
    qty: number
  ): Promise<void> {
    await this.ensureOpened();

    const sellingMethodCode =
      typeof sellingMethod === "string"
        ? sellingMethod
        : sellingMethod?.code || "BY_UNIT";

    const res = await this.client!.callTool({
      name: "add_to_shufersal_cart",
      arguments: {
        product_id: productId,
        sellingMethod: sellingMethodCode,
        qty,
      },
    });

    if (res.isError) {
      const text = this.extractText(res.content as TextContent);
      throw new Error(text || `Failed to add ${productId} to cart`);
    }
  }

  async close(): Promise<void> {
    if (this.client) {
      await this.client.close();
      this.client = null;
      this.transport = null;
      this.siteOpened = false;
    }
  }

  private extractText(content: TextContent | undefined): string {
    if (!content) return "";
    return content
      .filter((c) => c.type === "text" && c.text)
      .map((c) => c.text)
      .join("\n");
  }
}
