/**
 * Sequential FIFO queue to ensure Puppeteer / shufersal-mcp
 * processes one request at a time on its single browser page.
 */
export class SequentialQueue {
  private tail: Promise<void> = Promise.resolve();

  enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(() => task());
    // Prevent a failed task from blocking subsequent tasks
    this.tail = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  }
}
