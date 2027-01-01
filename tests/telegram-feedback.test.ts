import assert from "node:assert/strict";
import { test } from "node:test";
import { retryTelegram, runShoppingJob, TelegramRateLimitError } from "../src/telegram-feedback.js";
import { SequentialQueue } from "../src/queue.js";

const limited = (seconds: number) => ({ error_code: 429, parameters: { retry_after: seconds } });

test("rate limits retry three times respecting each retry_after", async () => {
  const waits: number[] = [];
  let calls = 0;
  const result = await retryTelegram(async () => {
    calls++;
    if (calls < 4) throw limited(calls * 2);
    return "ok";
  }, undefined, async ms => { waits.push(ms); });
  assert.equal(result, "ok");
  assert.equal(calls, 4);
  assert.deepEqual(waits, [2000, 4000, 6000]);
});

test("final 429 reports rounded-up minutes and makes no fourth retry", async () => {
  let calls = 0;
  await assert.rejects(retryTelegram(async () => {
    if (++calls === 4) throw limited(121);
    throw limited(1);
  }, undefined, async () => {}), /Try again in 3 minutes/);
  assert.equal(calls, 4);
});

test("non-429 errors are not retried", async () => {
  let calls = 0;
  await assert.rejects(retryTelegram(async () => {
    calls++;
    throw new Error("other");
  }), /other/);
  assert.equal(calls, 1);
});

test("a failed cart and failed error reply do not hold the next cart job", async () => {
  const cart = new SequentialQueue();
  const notifications = new SequentialQueue();
  const operations: string[] = [];
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  const feedback = (id: string) => ({
    react: async (emoji: string, signal?: AbortSignal) => notifications.enqueue(async () => {
      signal?.throwIfAborted();
      operations.push(id + emoji);
      if (id === "one" && emoji === "👎") {
        await blocked;
        throw new TelegramRateLimitError(125);
      }
    }),
    reply: async (message: string) => {
      operations.push(message);
      throw new Error("reply failed too");
    },
    log: () => {},
  });
  const first = runShoppingJob(() => cart.enqueue(async () => {
    operations.push("cart one");
    throw new Error("missing");
  }), feedback("one"));
  await first.processed;
  const second = runShoppingJob(() => cart.enqueue(async () => {
    operations.push("cart two");
    return { reaction: "👍" as const };
  }), feedback("two"));
  await second.processed;
  assert.ok(operations.includes("cart two"));
  release();
  await Promise.all([first.delivered, second.delivered]);
  assert.ok(operations.includes("two👍"));
  assert.ok(operations.some(s => s.includes("Try again in 3 minutes")));
});

test("stale eyes retry is cancelled so it cannot overwrite the final reaction", async () => {
  const reactions: string[] = [];
  const job = runShoppingJob(async () => ({ reaction: "🤝" }), {
    react: async (emoji, signal) => {
      reactions.push(emoji);
      if (emoji === "👀") {
        await retryTelegram(async () => { throw limited(3600); }, signal);
      }
    },
    reply: async () => { assert.fail("no error reply expected"); },
    log: () => {},
  });
  await job.delivered;
  assert.deepEqual(reactions, ["👀", "🤝"]);
});

test("a notification-only 429 does not report a cart failure or rerun cart work", async () => {
  let calls = 0;
  const replies: string[] = [];
  const job = runShoppingJob(async () => {
    calls++;
    return { reaction: "👍" };
  }, {
    react: async emoji => {
      if (emoji === "👍") throw new TelegramRateLimitError(60);
    },
    reply: async message => { replies.push(message); },
    log: () => {},
  });
  await job.delivered;
  assert.equal(calls, 1);
  assert.match(replies[0], /Cart processing completed/);
  assert.match(replies[0], /Try again in 1 minute\./);
});
