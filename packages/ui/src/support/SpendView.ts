import type { Agent, AgentSpend, BudgetUnit } from "../data/types";
import type { Formatter } from "../i18n/Formatter";

export class SpendView {
  private constructor(
    private readonly spend: AgentSpend,
    readonly overBudget: boolean,
  ) {}

  static of(agent: Agent): SpendView {
    return new SpendView(agent.spend, agent.state === "overBudget" || agent.spend.level === "overBudget");
  }

  get unit(): BudgetUnit | null {
    return this.spend.unit;
  }

  get budgeted(): boolean {
    return this.spend.unit !== null && this.spend.budget !== null;
  }

  get closed(): boolean {
    return this.spend.closed;
  }

  get budget(): number {
    return this.spend.budget ?? 0;
  }

  get spent(): number {
    return this.spend.spent ?? 0;
  }

  get remaining(): number {
    return this.spend.remaining ?? Math.max(0, this.budget - this.spent);
  }

  get ratio(): number {
    if (!this.budgeted || this.closed || this.budget <= 0) return 0;
    return Math.max(0, Math.min(1, this.remaining / this.budget));
  }

  get warning(): boolean {
    return this.spend.level === "warning" || this.spend.level === "finishNow";
  }

  get measured(): boolean {
    return this.figure() !== null || this.spend.turns > 0;
  }

  figure(): { readonly value: number; readonly unit: BudgetUnit } | null {
    if (this.spend.unit && this.spend.spent !== null) return { value: this.spend.spent, unit: this.spend.unit };
    if (this.spend.usd !== null) return { value: this.spend.usd, unit: "usd" };
    if (this.spend.percent !== null) return { value: this.spend.percent, unit: "percent" };
    return null;
  }

  amount(format: Formatter): string | null {
    const figure = this.figure();
    return figure ? format.budget(figure.value, figure.unit) : null;
  }

  budgetText(format: Formatter): string | null {
    return this.spend.unit && this.spend.budget !== null ? format.budget(this.spend.budget, this.spend.unit) : null;
  }

  get turns(): number {
    return this.spend.turns;
  }

  get milliseconds(): number {
    return this.spend.milliseconds;
  }

  get estimated(): boolean {
    return this.spend.estimated;
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
