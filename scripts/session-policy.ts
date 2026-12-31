/**
 * Shared session policy. The browser adapter supplies the actual authenticated
 * session probe and login. Never attempt a login when the probe itself fails.
 */
export class SessionGuard {
  private lastAttempt = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly cooldownMs = 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  async ensure(
    check: () => Promise<boolean>,
    login?: () => Promise<void>,
  ): Promise<{ reauthenticated: boolean }> {
    if (await check()) return { reauthenticated: false };
    if (!login) {
      throw new Error("Shufersal login required. Configure shufersal_email and shufersal_password or log in using the add-on Web UI.");
    }
    if (this.now() - this.lastAttempt < this.cooldownMs) {
      throw new Error("Shufersal login temporarily paused after a recent attempt. Check your credentials and try again in one minute.");
    }
    this.lastAttempt = this.now();
    await login();
    if (!(await check())) {
      throw new Error("Shufersal login could not be verified. Check your email and password.");
    }
    return { reauthenticated: true };
  }
}
