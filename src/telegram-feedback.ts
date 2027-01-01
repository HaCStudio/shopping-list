import { setTimeout as delay } from "node:timers/promises";

const MAX_RETRIES = 3;
const DEFAULT_RETRY_AFTER = 60;

export class TelegramRateLimitError extends Error {
  constructor(readonly retryAfterSeconds: number) {
    const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
    super(`Telegram rate limit reached. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`);
    this.name = "TelegramRateLimitError";
  }
}

function retryAfter(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return;
  const response = error as { error_code?: number; parameters?: { retry_after?: number } };
  if (response.error_code !== 429) return;
  const seconds = response.parameters?.retry_after;
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0
    ? seconds : DEFAULT_RETRY_AFTER;
}

type Sleep = (ms: number, signal?: AbortSignal) => Promise<unknown>;

/** Retry only explicit Telegram rate limits, never the cart operation. */
export async function retryTelegram<T>(
  request: () => Promise<T>,
  signal?: AbortSignal,
  sleep: Sleep = (ms, signal) => delay(ms, undefined, { signal }),
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    try {
      return await request();
    } catch (error) {
      signal?.throwIfAborted();
      const seconds = retryAfter(error);
      if (seconds === undefined) throw error;
      if (attempt === MAX_RETRIES) throw new TelegramRateLimitError(seconds);
      console.warn(`Telegram 429: retry ${attempt + 1}/${MAX_RETRIES} in ${seconds}s`);
      await sleep(seconds * 1000, signal);
    }
  }
}

type Reaction = "👀" | "👍" | "👎" | "🤝";
interface Feedback {
  react(emoji: Reaction, signal?: AbortSignal): Promise<void>;
  reply(text: string): Promise<unknown>;
  log(message: string, error?: unknown): void;
}

/**
 * Cart work and Telegram delivery are independent. Stop retrying a stale
 * processing reaction once the cart is done, and never let a failed notification
 * reject the shopping job or overwrite its final reaction.
 */
export function runShoppingJob(
  work: () => Promise<{ reaction: "👍" | "🤝" }>,
  feedback: Feedback,
) {
  const processing = new AbortController();
  const eyes = feedback.react("👀", processing.signal).catch(error => {
    if (!processing.signal.aborted) feedback.log("Failed to set processing reaction", error);
  });

  const processed = (async () => {
    try {
      return { result: await work(), errorMessage: "" };
    } catch (error) {
      const errorMessage = `Could not update cart: ${error instanceof Error ? error.message : String(error)}`;
      feedback.log(errorMessage, error);
      return { result: undefined, errorMessage };
    } finally {
      processing.abort();
    }
  })();

  const delivered = processed.then(async ({ result, errorMessage }) => {
    // An in-flight eyes request must finish before sending the final reaction.
    // Its retry sleep is abortable, so a completed job does not wait out a flood limit.
    await eyes;
    let rateLimitMessage = "";
    try {
      await feedback.react(result?.reaction ?? "👎");
    } catch (error) {
      feedback.log("Failed to set final reaction", error);
      if (error instanceof TelegramRateLimitError) rateLimitMessage = error.message;
    }

    const message = [errorMessage || (rateLimitMessage ? "Cart processing completed, but the Telegram reaction could not be sent." : ""), rateLimitMessage]
      .filter(Boolean).join("\n");
    if (message) {
      try {
        await feedback.reply(message);
      } catch (error) {
        // Even an error reply can be rate-limited. Never crash the polling loop.
        feedback.log("Failed to send Telegram feedback", error);
      }
    }
  });
  return { processed, delivered };
}
