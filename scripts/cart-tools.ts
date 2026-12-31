// Copied into the upstream MCP server by patch-mcp.mjs.
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ensureBrowser } from "../browser.js";
import { CONFIG } from "../config.js";

async function cartOperation(productId?: string, quantity?: number, sellingMethod = "") {
  const page = await ensureBrowser();
  return page.evaluate(async ({ base, productId, quantity, sellingMethod }) => {
    if (location.origin !== new URL(base).origin) throw new Error("Open Shufersal first");
    const xhr = { "X-Requested-With": "XMLHttpRequest" };
    const read = async () => {
      const response = await fetch(new URL("cart/load?restoreCart=true", base), {
        credentials: "include", headers: xhr, redirect: "error",
      });
      if (!response.ok) throw new Error("Cart read failed: HTTP " + response.status);
      const html = await response.text();
      const doc = new DOMParser().parseFromString(html, "text/html");
      const rows = Array.from(doc.querySelectorAll("article[data-product-code]"));
      // Do not treat a login/error page as an empty cart.
      if (!rows.length && !/miglog-cart|miglog\.cart|הסל שלי|העגלה שלך|הסל שלך/.test(html)) {
        throw new Error("Unrecognized Shufersal cart response");
      }
      const entries = rows.map(row => {
        const code = row.getAttribute("data-product-code");
        const number = row.getAttribute("data-entry-number");
        const qtyRaw = row.getAttribute("data-entry-qty");
        const qty = Number(qtyRaw);
        if (!code || number === null || !/^\d+$/.test(number) ||
          !qtyRaw || !Number.isFinite(qty) || qty <= 0) {
          throw new Error("Invalid Shufersal cart entry");
        }
        return { code, number, qty };
      });
      return [...new Map(entries.map(entry => [entry.number, entry])).values()];
    };

    let entries = await read();
    if (productId !== undefined && quantity !== undefined) {
      const matches = entries.filter(entry => entry.code === productId);
      if (!matches.length) {
        if (quantity !== 0) throw new Error("Product is no longer in cart");
        return entries;
      }
      if (quantity !== 0 && matches.length !== 1) throw new Error("Ambiguous cart entries");
      // The server may renumber entries after deletion, so re-read each time.
      for (let remaining = matches.length; remaining > 0; remaining--) {
        const entry = entries.find(e => e.code === productId);
        if (!entry) break;
        const csrf = document.querySelector('meta[name="_csrf"]')?.getAttribute("content")
          || document.querySelector('input[name="CSRFToken"]')?.getAttribute("value")
          || document.cookie.split("; ").find(c => c.startsWith("XSRF-TOKEN="))?.slice("XSRF-TOKEN=".length);
        if (!csrf) throw new Error("Missing Shufersal CSRF token");
        const token = decodeURIComponent(csrf);
        const query = new URLSearchParams({
          entryNumber: entry.number,
          qty: String(quantity),
          sellingMethod,
          comment: "",
          "cartContext[openFrom]": "CART",
          "cartContext[recommendationType]": "REGULAR",
        });
        if (quantity === 0) query.set("cartContext[action]", "remove");
        const response = await fetch(new URL("cart/update?" + query.toString(), base), {
          method: "POST", credentials: "include", redirect: "error",
          headers: { ...xhr, "CSRFToken": token, "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ quantity: String(quantity), CSRFToken: token }),
        });
        if (!response.ok) throw new Error("Cart update failed: HTTP " + response.status);
        entries = await read();
        if (quantity > 0) break;
      }
      const after = entries.filter(entry => entry.code === productId);
      if (quantity === 0 ? after.length !== 0 : after.length !== 1 || after[0].qty !== quantity) {
        throw new Error("Shufersal did not apply the requested cart change");
      }
    }
    return entries;
  }, { base: CONFIG.SHUFERSAL_BASE_URL, productId, quantity, sellingMethod });
}

export function registerCartTools(server: McpServer) {
  const errorResult = (error: unknown) => ({
    content: [{ type: "text" as const, text: (error as Error).message }],
    isError: true,
  });
  server.registerTool("get_shufersal_cart", {
    description: "Read the current Shufersal cart",
    inputSchema: {},
  }, async () => {
    try {
      const entries = await cartOperation();
      return { content: [{ type: "text" as const, text: JSON.stringify(entries) }] };
    } catch (error) { return errorResult(error); }
  });
  server.registerTool("set_shufersal_cart_quantity", {
    description: "Set an existing product's quantity (zero removes it)",
    inputSchema: { product_id: z.string(), qty: z.number().min(0), sellingMethod: z.string().optional() },
  }, async ({ product_id, qty, sellingMethod }) => {
    try {
      await cartOperation(product_id, qty, sellingMethod);
      return { content: [{ type: "text" as const, text: "Cart updated" }] };
    } catch (error) { return errorResult(error); }
  });
}
