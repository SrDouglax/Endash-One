import { ONBOARDING_STEPS, type OnboardingProgress, type OnboardingProgressStore } from "../OnboardingProgress";

export class LocalOnboardingProgress implements OnboardingProgressStore {
  constructor(private readonly key = "endash.onboarding") {}

  async load(): Promise<OnboardingProgress | null> {
    try {
      const raw = globalThis.localStorage?.getItem(this.key);
      if (!raw) return null;
      const value = JSON.parse(raw) as Partial<OnboardingProgress>;
      const step = ONBOARDING_STEPS.find((candidate) => candidate === value.step);
      if (!step || typeof value.completed !== "boolean") return null;
      return { step, completed: value.completed };
    } catch {
      return null;
    }
  }

  async save(progress: OnboardingProgress): Promise<void> {
    try {
      globalThis.localStorage?.setItem(this.key, JSON.stringify(progress));
    } catch {
      return;
    }
  }

  async reset(): Promise<void> {
    globalThis.localStorage?.removeItem(this.key);
  }
}
