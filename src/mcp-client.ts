import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { CONFIG } from "./config.js";
import { withShufersalSession } from "./session-recovery.js";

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

export interface CartEntry {
  code: string;
  qty: number;
}

type TextContent = Array<{ type: string; text?: string }>;

export class ShufersalMcpClient {
  private client: Client | null = null;
  private transport: StdioClientTransport | null = null;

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

  /** Check real authentication every time, not just whether the browser once opened. */
  async ensureOpened(): Promise<void> {
    await this.ensureSession();
  }

  private async ensureSession(): Promise<boolean> {
    await this.connect();
    const res = await this.client!.callTool({
      name: "open_shufersal",
      arguments: { hasCreatedShoppingList: true },
    });
    const text = this.extractText(res.content as TextContent);
    if (res.isError) throw new Error(text || "Shufersal session verification failed");
    const result = JSON.parse(text) as { reauthenticated?: boolean };
    if (typeof result.reauthenticated !== "boolean") {
      throw new Error("Invalid Shufersal session response. Rebuild the patched MCP server.");
    }
    if (result.reauthenticated) console.info("Shufersal login restored successfully.");
    return result.reauthenticated;
  }

  async search(query: string): Promise<ShufersalProduct[]> {
    return withShufersalSession(() => this.ensureSession(), async () => {
      const res = await this.client!.callTool({
        name: "search_shufersal",
        arguments: { query },
      });
      const text = this.extractText(res.content as TextContent);
      if (res.isError) throw new Error(text || `Search failed for "${query}"`);
      const jsonMatch = text.match(/\[[\s\S]*\]/);
      return jsonMatch ? JSON.parse(jsonMatch[0]) as ShufersalProduct[] : [];
    });
  }

  async getCart(): Promise<CartEntry[]> {
    return withShufersalSession(() => this.ensureSession(), () => this.readCart());
  }

  private async readCart(): Promise<CartEntry[]> {
    const res = await this.client!.callTool({ name: "get_shufersal_cart", arguments: {} });
    const text = this.extractText(res.content as TextContent);
    if (res.isError) throw new Error(text || "Failed to read cart");
    const entries: unknown = JSON.parse(text);
    if (!Array.isArray(entries) || !entries.every(entry =>
      typeof entry?.code === "string" && entry.code.length > 0 &&
      typeof entry.qty === "number" && Number.isFinite(entry.qty) && entry.qty > 0
    )) throw new Error("Invalid Shufersal cart response");
    return entries as CartEntry[];
  }

  async setCartQuantity(
    code: string,
    qty: number,
    sellingMethod?: ShufersalProduct["sellingMethod"]
  ): Promise<void> {
    // Setting the absolute quantity (including zero) is safe to retry.
    await withShufersalSession(() => this.ensureSession(), async () => {
      const res = await this.client!.callTool({
        name: "set_shufersal_cart_quantity",
        arguments: { product_id: code, qty, sellingMethod: this.sellingMethodCode(sellingMethod, "") },
      });
      if (res.isError) {
        throw new Error(this.extractText(res.content as TextContent) || `Failed to update ${code}`);
      }
    });
  }

  async addToCart(
    productId: string,
    sellingMethod: ShufersalProduct["sellingMethod"],
    qty: number
  ): Promise<void> {
    const add = async () => {
      const res = await this.client!.callTool({
        name: "add_to_shufersal_cart",
        arguments: {
          product_id: productId,
          sellingMethod: this.sellingMethodCode(sellingMethod, "BY_UNIT"),
          qty,
        },
      });
      if (res.isError) {
        throw new Error(this.extractText(res.content as TextContent) || `Failed to add ${productId} to cart`);
      }
      if (!(await this.readCart()).some(entry => entry.code === productId)) {
        throw new Error(`Product ${productId} was not added to the cart`);
      }
    };
    // The session may have changed since the caller's original duplicate
    // check, or a previous write may have succeeded before its response failed.
    const addIfAbsent = async () => {
      if (!(await this.readCart()).some(entry => entry.code === productId)) await add();
    };
    await withShufersalSession(() => this.ensureSession(), addIfAbsent);
  }

  private sellingMethodCode(method: ShufersalProduct["sellingMethod"] | undefined, fallback: string): string {
    return typeof method === "string" ? method : method?.code || fallback;
  }

  async close(): Promise<void> {
    if (this.client) {
      await this.client.close();
      this.client = null;
      this.transport = null;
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
