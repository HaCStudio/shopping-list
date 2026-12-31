import assert from "node:assert/strict";
import { test } from "node:test";
import { processShoppingMessage, type ShoppingCart } from "../src/shopping.js";

function fake(initial: Record<string, number> = {}) {
  const entries = new Map(Object.entries(initial));
  const calls: string[] = [];
  const cart: ShoppingCart = {
    async search(query) {
      if (query === "missing") return [];
      const code = query === "milk alias" ? "milk" : query;
      return [{ code, name: query, sellingMethod: "BY_UNIT" }];
    },
    async getCart() { return [...entries].map(([code, qty]) => ({ code, qty })); },
    async addToCart(code, _method, qty) {
      calls.push("add:" + code);
      entries.set(code, qty);
    },
    async setCartQuantity(code, qty) {
      calls.push("set:" + code + ":" + qty);
      if (qty) entries.set(code, qty);
      else entries.delete(code);
    },
  };
  return { cart, entries, calls };
}

test("higher explicit quantity updates existing product by code, not name", async () => {
  const { cart, entries, calls } = fake({ milk: 2 });
  assert.deepEqual(await processShoppingMessage(cart, "4 milk alias"), { reaction: "👍", codes: ["milk"] });
  assert.equal(entries.get("milk"), 4);
  assert.deepEqual(calls, ["set:milk:4"]);
});

test("equal or lower quantities use the already-existing reaction without writes", async () => {
  const { cart, entries, calls } = fake({ milk: 3 });
  for (const message of ["3 milk", "2 milk", "1 milk alias", "milk"]) {
    assert.deepEqual(await processShoppingMessage(cart, message), { reaction: "🤝", codes: ["milk"] });
  }
  assert.equal(entries.get("milk"), 3);
  assert.deepEqual(calls, []);
});

test("implicit quantity never increases an existing item", async () => {
  const { cart, entries, calls } = fake({ milk: 0.5 });
  assert.equal((await processShoppingMessage(cart, "milk")).reaction, "🤝");
  assert.equal(entries.get("milk"), 0.5);
  assert.deepEqual(calls, []);
});

test("supported explicit quantity formats increase the existing quantity", async () => {
  for (const message of ["3 milk", "3x milk", "3 x milk", "milk x3"]) {
    const { cart, entries, calls } = fake({ milk: 2 });
    assert.equal((await processShoppingMessage(cart, message)).reaction, "👍");
    assert.equal(entries.get("milk"), 3);
    assert.deepEqual(calls, ["set:milk:3"]);
  }
});

test("multi-line duplicates use the highest explicit requested quantity", async () => {
  for (const message of ["milk\n2 milk\n4 milk alias", "4 milk alias\n2 milk\nmilk"]) {
    const { cart, entries, calls } = fake({ milk: 1 });
    assert.equal((await processShoppingMessage(cart, message)).reaction, "👍");
    assert.equal(entries.get("milk"), 4);
    assert.deepEqual(calls, ["set:milk:4"]);
  }
});

test("a multi-item message updates higher quantities and adds new items only", async () => {
  const { cart, entries, calls } = fake({ milk: 2, eggs: 4 });
  assert.equal((await processShoppingMessage(cart, "3 milk\n2 eggs\n5 bread")).reaction, "👍");
  assert.deepEqual([...entries], [["milk", 3], ["eggs", 4], ["bread", 5]]);
  assert.deepEqual(calls, ["set:milk:3", "add:bread"]);
});

test("mixed multi-item messages add only missing products", async () => {
  const { cart, calls } = fake({ milk: 1 });
  const result = await processShoppingMessage(cart, "milk\nbread\nbread");
  assert.equal(result.reaction, "👍");
  assert.deepEqual(calls, ["add:bread"]);
});

for (const command of ["הסר", "מחק"]) {
  test("reply " + command + " removes the original product using its saved code", async () => {
    const { cart, entries } = fake({ milk: 1, bread: 2 });
    assert.equal((await processShoppingMessage(cart, " " + command + " ", { text: "old search", codes: ["milk"] })).reaction, "👍");
    assert.deepEqual([...entries], [["bread", 2]]);
  });
}

test("legacy messages can be resolved by text", async () => {
  const { cart, entries } = fake({ milk: 1 });
  await processShoppingMessage(cart, "מחק", { text: "milk alias" });
  assert.equal(entries.size, 0);
});

test("replacement adds the new product before removing the original", async () => {
  const { cart, entries, calls } = fake({ milk: 1 });
  assert.deepEqual(await processShoppingMessage(cart, "2 bread", { text: "milk", codes: ["milk"] }), { reaction: "👍", codes: ["bread"] });
  assert.deepEqual(calls, ["add:bread", "set:milk:0"]);
  assert.deepEqual([...entries], [["bread", 2]]);
});

test("replacing with existing product removes original without duplication", async () => {
  const { cart, entries, calls } = fake({ milk: 1, bread: 3 });
  await processShoppingMessage(cart, "bread", { text: "milk" });
  assert.deepEqual(calls, ["set:milk:0"]);
  assert.deepEqual([...entries], [["bread", 3]]);
});

test("reply can correct quantity for same product", async () => {
  const { cart, entries, calls } = fake({ milk: 1 });
  await processShoppingMessage(cart, "2 milk", { text: "milk" });
  assert.deepEqual(calls, ["set:milk:2"]);
  assert.equal(entries.get("milk"), 2);
});

test("no results or missing original prevents destructive changes", async () => {
  const { cart, calls } = fake({ milk: 1 });
  await assert.rejects(processShoppingMessage(cart, "missing", { text: "milk" }), /No results/);
  await assert.rejects(processShoppingMessage(cart, "bread", { text: "eggs" }), /no longer/);
  await assert.rejects(processShoppingMessage(cart, "bread", { text: "milk", codes: [] }), /no active/);
  assert.deepEqual(calls, []);
});

test("failed replacement add does not remove original", async () => {
  const { cart, entries, calls } = fake({ milk: 1 });
  cart.addToCart = async () => { throw new Error("add failed"); };
  await assert.rejects(processShoppingMessage(cart, "bread", { text: "milk" }), /add failed/);
  assert.equal(entries.get("milk"), 1);
  assert.deepEqual(calls, []);
});

test("reply still allows decreasing the original product quantity", async () => {
  const { cart, entries, calls } = fake({ milk: 4 });
  assert.equal((await processShoppingMessage(cart, "2 milk", { text: "4 milk", codes: ["milk"] })).reaction, "👍");
  assert.equal(entries.get("milk"), 2);
  assert.deepEqual(calls, ["set:milk:2"]);
});

test("reply replacing a product with a different existing product keeps its quantity", async () => {
  const { cart, entries, calls } = fake({ milk: 1, bread: 2 });
  await processShoppingMessage(cart, "5 bread", { text: "milk", codes: ["milk"] });
  assert.deepEqual([...entries], [["bread", 2]]);
  assert.deepEqual(calls, ["set:milk:0"]);
});
