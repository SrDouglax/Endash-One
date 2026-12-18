import { test } from "node:test";
import assert from "node:assert/strict";
import { IdleRestart } from "../src/support/IdleRestart";
import type { AppUpdateState, AppUpdates } from "../src/data/AppUpdates";

class FakeUpdates implements AppUpdates {
  restarts = 0;
  constructor(public state: AppUpdateState) {}
  getSnapshot() { return this.state; }
  subscribe() { return () => undefined; }
  restart() { this.restarts += 1; }
}

const ready: AppUpdateState = { status: "ready", version: "0.1.3" };

test("restarts once the user has been quiet for a minute and no agent works", () => {
  let now = 0;
  const updates = new FakeUpdates(ready);
  const idle = new IdleRestart(updates, { hidden: () => false, now: () => now });
  now = 30_000;
  assert.equal(idle.tick(), false);
  idle.touch();
  now = 30_000 + IdleRestart.QUIET_MS;
  assert.equal(idle.tick(), true);
  assert.equal(idle.tick(), false);
  assert.equal(updates.restarts, 1);
});

test("restarts right away when the window is hidden", () => {
  const updates = new FakeUpdates(ready);
  const idle = new IdleRestart(updates, { hidden: () => true, now: () => 0 });
  assert.equal(idle.tick(), true);
  assert.equal(updates.restarts, 1);
});

test("does nothing until an update is ready", () => {
  const updates = new FakeUpdates({ status: "idle" });
  const idle = new IdleRestart(updates, { hidden: () => true, now: () => 1e9 });
  assert.equal(idle.tick(), false);
  assert.equal(updates.restarts, 0);
});
