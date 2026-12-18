import type { InterfacePreferences } from "@endash/protocol";
import type { Unsubscribe } from "../AgentWorkspaceSource";
import type { OnboardingProgress, OnboardingProgressStore } from "../OnboardingProgress";
import type { I18n } from "../../i18n/I18n";
import type { MotionPreference } from "../../theme/MotionPreference";
import type { ThemeController } from "../../theme/ThemeController";
import type { BackendConnection } from "./BackendConnection";

export interface PreferenceTargets {
  readonly i18n: I18n;
  readonly theme: ThemeController;
  readonly motion: MotionPreference;
}

export class ProtocolPreferences implements OnboardingProgressStore {
  private applied: InterfacePreferences | null = null;
  private loading: Promise<InterfacePreferences> | null = null;
  private targets: PreferenceTargets | null = null;
  private applying = false;
  private readonly detachEvents: Unsubscribe;
  private detachTargets: Unsubscribe = () => undefined;

  constructor(private readonly connection: BackendConnection) {
    this.detachEvents = connection.listen((envelope) => {
      const event = envelope.event;
      if (event.type === "preferences.changed") this.apply(event.payload);
    });
  }

  bind(targets: PreferenceTargets): Unsubscribe {
    this.detachTargets();
    this.targets = targets;
    const detachLocale = targets.i18n.locales.subscribe(() => this.push({ locale: targets.i18n.locales.getSnapshot().preference }));
    const detachTheme = targets.theme.subscribe(() => this.push({ theme: targets.theme.preference }));
    const detachMotion = targets.motion.subscribe(() => this.push({ motion: targets.motion.getSnapshot().choice }));
    this.detachTargets = () => {
      detachLocale();
      detachTheme();
      detachMotion();
    };
    void this.fetch()
      .then((preferences) => this.apply(preferences))
      .catch(() => undefined);
    return () => this.detachTargets();
  }

  async load(): Promise<OnboardingProgress | null> {
    const preferences = await this.fetch();
    return preferences.onboarding;
  }

  async save(progress: OnboardingProgress): Promise<void> {
    const preferences = await this.connection.call("preferences.update", { onboarding: progress });
    this.applied = preferences;
  }

  dispose(): void {
    this.detachTargets();
    this.detachEvents();
  }

  private fetch(): Promise<InterfacePreferences> {
    this.loading ??= this.connection.call("preferences.get", {}).catch((error: unknown) => {
      this.loading = null;
      throw error;
    });
    return this.loading;
  }

  private apply(preferences: InterfacePreferences): void {
    this.applied = preferences;
    const targets = this.targets;
    if (!targets) return;
    this.applying = true;
    try {
      targets.i18n.setPreference(preferences.locale);
      targets.theme.setPreference(preferences.theme);
      targets.motion.setChoice(preferences.motion);
    } finally {
      this.applying = false;
    }
  }

  private push(change: Partial<Pick<InterfacePreferences, "locale" | "theme" | "motion">>): void {
    if (this.applying || !this.applied) return;
    const current = this.applied;
    const differs = (Object.keys(change) as (keyof typeof change)[]).some((key) => change[key] !== current[key]);
    if (!differs) return;
    this.applied = { ...current, ...change };
    void this.connection
      .call("preferences.update", change)
      .then((preferences) => {
        this.applied = preferences;
      })
      .catch(() => undefined);
  }
}
