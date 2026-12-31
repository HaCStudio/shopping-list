export interface ParsedItem {
  query: string;
  qty: number;
  explicitQuantity: boolean;
}

/**
 * Parses a Telegram message into one or more shopping list items.
 * Supports multi-line messages and leading/trailing quantities:
 *   "2 חלב 3%"       -> { query: "חלב 3%", qty: 2, explicitQuantity: true }
 *   "חלב 3% x2"      -> { query: "חלב 3%", qty: 2, explicitQuantity: true }
 *   "לחם אחיד"       -> { query: "לחם אחיד", qty: 1, explicitQuantity: false }
 */
export function parseShoppingMessage(text: string): ParsedItem[] {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("/"));

  return lines.map((line) => {
    // Leading quantity: "2 חלב" or "2x חלב" or "2 x חלב"
    const leadingMatch = line.match(/^(\d+)\s*[xX*×]?\s+(.+)$/);
    if (leadingMatch) {
      const qty = Math.max(1, parseInt(leadingMatch[1], 10));
      return { query: leadingMatch[2].trim(), qty, explicitQuantity: true };
    }

    // Trailing quantity: "חלב x2" or "חלב * 2"
    const trailingMatch = line.match(/^(.+?)\s+[xX*×]\s*(\d+)$/);
    if (trailingMatch) {
      const qty = Math.max(1, parseInt(trailingMatch[2], 10));
      return { query: trailingMatch[1].trim(), qty, explicitQuantity: true };
    }

    return { query: line, qty: 1, explicitQuantity: false };
  });
}
