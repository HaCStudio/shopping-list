import { parseShoppingMessage } from "./parser.js";
import type { ShufersalProduct, CartEntry } from "./mcp-client.js";

export interface ShoppingCart {
  search(query: string): Promise<ShufersalProduct[]>;
  getCart(): Promise<CartEntry[]>;
  addToCart(code: string, method: ShufersalProduct["sellingMethod"], qty: number): Promise<void>;
  setCartQuantity(code: string, qty: number, method?: ShufersalProduct["sellingMethod"]): Promise<void>;
}

export interface ShoppingResult {
  reaction: "👍" | "🤝";
  codes: string[];
}

interface ResolvedItem {
  product: ShufersalProduct;
  qty: number;
  explicitQuantity: boolean;
}

async function resolve(cart: ShoppingCart, text: string, highestExplicitQuantity = false) {
  const products = new Map<string, ResolvedItem>();
  for (const item of parseShoppingMessage(text)) {
    const [product] = await cart.search(item.query);
    if (!product) throw new Error(`No results found for "${item.query}"`);
    const previous = products.get(product.code);
    if (!previous || (highestExplicitQuantity && item.explicitQuantity &&
      (!previous.explicitQuantity || item.qty > previous.qty))) {
      products.set(product.code, { product, qty: item.qty, explicitQuantity: item.explicitQuantity });
    }
  }
  return products;
}

/** All calls must run within the same sequential queue. */
export async function processShoppingMessage(
  cart: ShoppingCart,
  text: string,
  target?: { text: string; codes?: string[] }
): Promise<ShoppingResult> {
  const remove = !!target && ["הסר", "מחק"].includes(text.trim());
  const incoming = remove ? new Map<string, ResolvedItem>() : await resolve(cart, text, !target);
  if (!remove && incoming.size === 0) throw new Error("No shopping items found");

  let originalCodes: string[] = [];
  if (target) {
    originalCodes = target.codes ?? [...(await resolve(cart, target.text)).keys()];
    if (originalCodes.length === 0) throw new Error("The replied-to message has no active shopping items");
  }

  const entries = await cart.getCart();
  const existing = new Map(entries.map(entry => [entry.code, entry]));
  if (target && !originalCodes.every(code => existing.has(code))) {
    throw new Error("One or more items from the replied-to message are no longer in the cart");
  }

  let changed = false;
  // Resolve every product before writing; add replacements before removing originals
  // so a failed search or add cannot discard the original item.
  for (const [code, { product, qty, explicitQuantity }] of incoming) {
    const current = existing.get(code);
    if (!current) {
      await cart.addToCart(code, product.sellingMethod, qty);
      changed = true;
    } else if (
      (originalCodes.includes(code) && current.qty !== qty) ||
      (!target && explicitQuantity && qty > current.qty)
    ) {
      await cart.setCartQuantity(code, qty, product.sellingMethod);
      changed = true;
    }
  }

  for (const code of originalCodes) {
    if (!incoming.has(code)) {
      await cart.setCartQuantity(code, 0);
      changed = true;
    }
  }
  return { reaction: changed ? "👍" : "🤝", codes: [...incoming.keys()] };
}
