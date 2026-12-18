import type { Agent } from "../../data/types";
import { useI18n } from "../../runtime/context";
import { SpendView } from "../../support/SpendView";

export interface SpendText {
  readonly amount: string | null;
  readonly budget: string | null;
  readonly label: string | null;
}

type Translate = ReturnType<typeof useI18n>["t"];
type Format = ReturnType<typeof useI18n>["format"];

export function describeSpend(agent: Agent, t: Translate, format: Format): SpendText {
  const view = SpendView.of(agent);
  const amount = view.amount(format);
  const budget = view.budgetText(format);
  if (amount === null) {
    if (view.turns === 0) return { amount: null, budget, label: null };
    const turns = t("spend.turns", { count: view.turns, time: format.duration(view.milliseconds) });
    return { amount: turns, budget: null, label: turns };
  }
  const estimate = view.estimated ? ` ${t("spend.estimated")}` : "";
  const label = view.overBudget
    ? t("spend.overBudget", { amount, budget: budget ?? amount })
    : budget && !view.closed
      ? t("spend.ofBudget", { amount, budget })
      : t("spend.spent", { amount });
  return { amount, budget: view.closed ? null : budget, label: `${label}${estimate}` };
}

export function SpendFigure({ agent, className }: { readonly agent: Agent; readonly className?: string }) {
  const { t, format } = useI18n();
  const spend = describeSpend(agent, t, format);
  const view = SpendView.of(agent);
  if (!spend.amount) return null;
  const amount = spend.budget && view.figure()?.unit === "tokens" ? format.compact(view.spent) : spend.amount;
  return (
    <span
      className={["ed-spend", className].filter(Boolean).join(" ")}
      data-over={view.overBudget || undefined}
      data-warning={view.warning || undefined}
      data-closed={view.closed || undefined}
      title={spend.label ?? undefined}
    >
      <span className="ed-spend__amount">{amount}</span>
      {spend.budget ? <span className="ed-spend__budget">/ {spend.budget}</span> : null}
    </span>
  );
}
