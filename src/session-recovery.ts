/**
 * Each operation verifies auth first. Retry a failed call only when the
 * subsequent check establishes a fresh session. Ambiguous writes get their
 * own reconciliation callback rather than being blindly repeated.
 */
export async function withShufersalSession<T>(
  ensure: () => Promise<boolean>,
  operation: () => Promise<T>,
  retry: () => Promise<T> = operation,
): Promise<T> {
  await ensure();
  try {
    return await operation();
  } catch (error) {
    if (!(await ensure())) throw error;
    return retry();
  }
}
