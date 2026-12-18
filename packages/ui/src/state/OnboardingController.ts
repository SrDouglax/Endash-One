import { createStore, type StoreApi } from "zustand/vanilla";
import { ONBOARDING_STEPS, type OnboardingProgressStore, type OnboardingStep } from "../data/OnboardingProgress";
import type { ViewStore } from "./ViewStore";

export interface OnboardingState {
  readonly open: boolean;
  readonly step: OnboardingStep;
  readonly direction: 1 | -1;
  readonly completed: boolean;
  readonly closedAt: number;
}

export class OnboardingController {
  readonly api: StoreApi<OnboardingState>;
  readonly steps: readonly OnboardingStep[];
  private loading: Promise<void> | null = null;

  constructor(
    private readonly progress: OnboardingProgressStore | null,
    private readonly view: ViewStore,
    exclude: readonly OnboardingStep[],
  ) {
    this.steps = ONBOARDING_STEPS.filter((step) => !exclude.includes(step));
    this.api = createStore<OnboardingState>(() => ({ open: false, step: this.first, direction: 1, completed: false, closedAt: -Infinity }));
  }

  get state(): OnboardingState {
    return this.api.getState();
  }

  get index(): number {
    return Math.max(0, this.steps.indexOf(this.state.step));
  }

  start(): Promise<void> {
    this.loading ??= this.restore();
    return this.loading;
  }

  next(): void {
    const following = this.steps[this.index + 1];
    if (!following) {
      this.finish();
      return;
    }
    this.move(following, 1);
  }

  back(): void {
    const previous = this.steps[this.index - 1];
    if (previous) this.move(previous, -1);
  }

  reopen(): void {
    this.view.openSettings(null);
    this.api.setState({ open: true, step: this.first, direction: 1 });
    this.persist();
  }

  later(): void {
    this.api.setState({ open: false, closedAt: performance.now() });
    this.view.focusComposer();
  }

  finish(): void {
    this.api.setState({ open: false, completed: true, closedAt: performance.now() });
    this.persist();
    this.view.focusComposer();
  }

  private get first(): OnboardingStep {
    return this.steps[0] ?? "welcome";
  }

  private async restore(): Promise<void> {
    if (!this.progress) return;
    const saved = await this.progress.load().catch(() => null);
    if (saved?.completed) {
      this.api.setState({ completed: true });
      return;
    }
    const step = saved && this.steps.includes(saved.step) ? saved.step : this.first;
    this.api.setState({ open: true, step, direction: 1 });
  }

  private move(step: OnboardingStep, direction: 1 | -1): void {
    this.api.setState({ step, direction });
    this.persist();
  }

  private persist(): void {
    void this.progress?.save({ step: this.state.step, completed: this.state.completed }).catch(() => undefined);
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
