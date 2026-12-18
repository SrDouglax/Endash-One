import { test } from "node:test";
import assert from "node:assert/strict";
import { SpendView } from "../src/support/SpendView";
import { Formatter } from "../src/i18n/Formatter";
import { NO_SPEND, type Agent, type AgentSpend } from "../src/data/types";

const format = new Formatter("en-US");

function view(spend: Partial<AgentSpend>, state: Agent["state"] = "thinking"): SpendView {
  return SpendView.of({ state, spend: { ...NO_SPEND, ...spend } } as Agent);
}

test("an agent without a budget has no ratio, figure or budget text", () => {
  const spend = view({});
  assert.equal(spend.budgeted, false);
  assert.equal(spend.ratio, 0);
  assert.equal(spend.remaining, 0);
  assert.equal(spend.figure(), null);
  assert.equal(spend.amount(format), null);
  assert.equal(spend.budgetText(format), null);
  assert.equal(spend.measured, false);
});

test("remaining falls back to budget minus spent and the ratio is clamped", () => {
  assert.equal(view({ unit: "usd", budget: 2, spent: 0.5 }).remaining, 1.5);
  assert.equal(view({ unit: "usd", budget: 2, spent: 0.5 }).ratio, 0.75);
  assert.equal(view({ unit: "usd", budget: 2, spent: 3 }).ratio, 0);
  assert.equal(view({ unit: "usd", budget: 2, spent: 0, remaining: 5 }).ratio, 1);
  assert.equal(view({ unit: "usd", budget: 0, spent: 0 }).ratio, 0);
  assert.equal(view({ unit: "usd", budget: 2, spent: 0.5, closed: true }).ratio, 0);
});

test("the figure prefers the budget unit, then dollars, then plan points", () => {
  assert.deepEqual(view({ unit: "tokens", budget: 5000, spent: 1200, usd: 0.4, percent: 3 }).figure(), { value: 1200, unit: "tokens" });
  assert.deepEqual(view({ usd: 0.4, percent: 3 }).figure(), { value: 0.4, unit: "usd" });
  assert.deepEqual(view({ percent: 3 }).figure(), { value: 3, unit: "percent" });
  assert.equal(view({ unit: "tokens", budget: 5000, spent: 1200 }).amount(format), "1.2K tokens");
  assert.equal(view({ unit: "tokens", budget: 5000, spent: 1200 }).budgetText(format), "5K tokens");
});

test("over budget comes from the agent state or the spend level", () => {
  assert.equal(view({}, "overBudget").overBudget, true);
  assert.equal(view({ level: "overBudget" }).overBudget, true);
  assert.equal(view({ level: "warning" }).overBudget, false);
  assert.equal(view({ level: "warning" }).warning, true);
  assert.equal(view({ level: "finishNow" }).warning, true);
});

test("turns alone count as measured", () => {
  assert.equal(view({ turns: 2 }).measured, true);
});
