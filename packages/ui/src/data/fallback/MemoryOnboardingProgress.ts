import type { OnboardingProgress, OnboardingProgressStore } from "../OnboardingProgress";

export class MemoryOnboardingProgress implements OnboardingProgressStore {
  private progress: OnboardingProgress | null = null;

  async load(): Promise<OnboardingProgress | null> {
    return this.progress;
  }

  async save(progress: OnboardingProgress): Promise<void> {
    this.progress = progress;
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
