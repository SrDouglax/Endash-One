export type OnboardingStep = "welcome" | "providers" | "model" | "permissions" | "import" | "privacy";

export const ONBOARDING_STEPS: readonly OnboardingStep[] = ["welcome", "providers", "model", "permissions", "import", "privacy"];

export interface OnboardingProgress {
  readonly step: OnboardingStep;
  readonly completed: boolean;
}

export interface OnboardingProgressStore {
  load(): Promise<OnboardingProgress | null>;
  save(progress: OnboardingProgress): Promise<void>;
}
