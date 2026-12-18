import type { Agent } from "../data/types";

export class CreditView {
  private constructor(
    readonly assigned: boolean,
    readonly closed: boolean,
    readonly overBudget: boolean,
    readonly ratio: number,
    readonly remaining: number,
    readonly spent: number,
    readonly granted: number,
  ) {}

  static of(agent: Agent): CreditView {
    const { granted, remaining } = agent.credit;
    const spent = agent.credit.spent ?? Math.max(0, granted - remaining);
    const closed = agent.credit.closed === true;
    const assigned = granted > 0;
    const overBudget = agent.state === "overBudget" || (assigned && !closed && remaining <= 0);
    const ratio = assigned && !closed ? Math.max(0, Math.min(1, remaining / granted)) : 0;
    return new CreditView(assigned, closed, overBudget, ratio, remaining, spent, granted);
  }

  get figure(): number {
    return this.closed ? this.spent : this.remaining;
  }
}
