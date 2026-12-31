import assert from "node:assert/strict";
import { test } from "node:test";
import { SessionGuard } from "../scripts/session-policy.js";
import { withShufersalSession } from "../src/session-recovery.js";

test("reuse a valid authenticated session without logging in", async () => {
  const guard = new SessionGuard();
  assert.deepEqual(await guard.ensure(async () => true, async () => {
    assert.fail("login should not be called");
  }), { reauthenticated: false });
});

test("expired session is restored and verified", async () => {
  const guard = new SessionGuard();
  let authenticated = false;
  let checks = 0;
  const result = await guard.ensure(
    async () => { checks++; return authenticated; },
    async () => { authenticated = true; },
  );
  assert.deepEqual(result, { reauthenticated: true });
  assert.equal(checks, 2);
});

test("login that fails to authenticate is not reported successful", async () => {
  const guard = new SessionGuard();
  await assert.rejects(guard.ensure(async () => false, async () => {}), /could not be verified/);
});

test("login attempts are rate limited even after failure", async () => {
  let now = 0;
  const guard = new SessionGuard(60_000, () => now);
  let attempts = 0;
  const login = async () => { attempts++; throw new Error("login rejected"); };
  await assert.rejects(guard.ensure(async () => false, login), /login rejected/);
  await assert.rejects(guard.ensure(async () => false, login), /temporarily paused/);
  assert.equal(attempts, 1);
  now += 60_000;
  await assert.rejects(guard.ensure(async () => false, login), /login rejected/);
  assert.equal(attempts, 2);
});

test("missing credentials permits existing manual login but fails clearly when expired", async () => {
  const guard = new SessionGuard();
  assert.deepEqual(await guard.ensure(async () => true), { reauthenticated: false });
  await assert.rejects(guard.ensure(async () => false), /Configure shufersal_email and shufersal_password/);
});

test("a network error on the session probe does not trigger login", async () => {
  const guard = new SessionGuard();
  await assert.rejects(guard.ensure(async () => { throw new Error("network"); }, async () => {
    assert.fail("unexpected login");
  }), /network/);
});

test("check authentication before operation and retry once on confirmed re-login", async () => {
  const sequence: string[] = [];
  const result = await withShufersalSession(
    async () => { sequence.push("check"); return sequence.length > 1; },
    async () => { sequence.push("operation"); throw new Error("expired"); },
    async () => { sequence.push("retry"); return 42; },
  );
  assert.equal(result, 42);
  assert.deepEqual(sequence, ["check", "operation", "check", "retry"]);
});

test("ordinary operation errors are not retried", async () => {
  let checks = 0;
  await assert.rejects(withShufersalSession(
    async () => { checks++; return false; },
    async () => { throw new Error("ordinary error"); },
    async () => assert.fail("unexpected retry"),
  ), /ordinary error/);
  assert.equal(checks, 2);
});

test("authentication failure prevents any cart operation", async () => {
  await assert.rejects(withShufersalSession(
    async () => { throw new Error("login required"); },
    async () => assert.fail("unexpected operation"),
  ), /login required/);
});

test("a second failed operation is not retried again", async () => {
  let calls = 0;
  await assert.rejects(withShufersalSession(
    async () => true,
    async () => { calls++; throw new Error("failed"); },
  ), /failed/);
  assert.equal(calls, 2);
});
