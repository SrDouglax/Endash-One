import type { InterfacePreferences } from "@endash/protocol";
import type { Unsubscribe } from "../AgentWorkspaceSource";
import type { OnboardingProgress, OnboardingProgressStore } from "../OnboardingProgress";
import type { FavoriteModelsStore } from "../../state/FavoriteModels";
import type { I18n } from "../../i18n/I18n";
import type { MotionPreference } from "../../theme/MotionPreference";
import type { SoundPreference } from "../../theme/SoundPreference";
import type { ThemeController } from "../../theme/ThemeController";
import type { BackendConnection } from "./BackendConnection";
import { isSettingsConflict, noteNewer } from "./revisions";

const REVISION = "preferences";

type PreferenceChange = Partial<Omit<InterfacePreferences, "revision">>;

export interface PreferenceTargets {
  readonly i18n: I18n;
  readonly theme: ThemeController;
  readonly motion: MotionPreference;
  readonly sound?: SoundPreference;
}

export class ProtocolPreferences implements OnboardingProgressStore, FavoriteModelsStore {
  private readonly favoriteListeners = new Set<(ids: readonly string[]) => void>();
  private applied: InterfacePreferences | null = null;
  private loading: Promise<InterfacePreferences> | null = null;
  private targets: PreferenceTargets | null = null;
  private applying = false;
  private readonly detachEvents: Unsubscribe;
  private detachTargets: Unsubscribe = () => undefined;

  constructor(private readonly connection: BackendConnection) {
    this.detachEvents = connection.listen((envelope) => {
      const event = envelope.event;
      if (event.type !== "preferences.changed") return;
      noteNewer(connection.revisions, REVISION, event.payload.revision);
      this.apply(event.payload);
      for (const listener of this.favoriteListeners) listener(event.payload.favoriteModels);
    });
  }

  bind(targets: PreferenceTargets): Unsubscribe {
    this.detachTargets();
    this.targets = targets;
    const detachLocale = targets.i18n.locales.subscribe(() => this.push({ locale: targets.i18n.locales.getSnapshot().preference }));
    const detachTheme = targets.theme.subscribe(() => this.push({ theme: targets.theme.preference }));
    const detachMotion = targets.motion.subscribe(() => this.push({ motion: targets.motion.getSnapshot().choice }));
    const sound = targets.sound;
    const detachSound = sound ? sound.subscribe(() => this.push({ sound: sound.getSnapshot() })) : () => undefined;
    this.detachTargets = () => {
      detachLocale();
      detachTheme();
      detachMotion();
      detachSound();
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
    this.applied = await this.update({ onboarding: progress });
  }

  async loadFavorites(): Promise<readonly string[]> {
    const preferences = await this.fetch();
    return preferences.favoriteModels;
  }

  async saveFavorites(ids: readonly string[]): Promise<void> {
    this.applied = await this.update({ favoriteModels: [...ids] });
  }

  onFavoritesChanged(listener: (ids: readonly string[]) => void): Unsubscribe {
    this.favoriteListeners.add(listener);
    return () => {
      this.favoriteListeners.delete(listener);
    };
  }

  dispose(): void {
    this.favoriteListeners.clear();
    this.detachTargets();
    this.detachEvents();
  }

  private fetch(): Promise<InterfacePreferences> {
    this.loading ??= this.connection.call("preferences.get", {}).then(
      (preferences) => {
        noteNewer(this.connection.revisions, REVISION, preferences.revision);
        return preferences;
      },
      (error: unknown) => {
        this.loading = null;
        throw error;
      },
    );
    return this.loading;
  }

  private async update(change: PreferenceChange, retry = true): Promise<InterfacePreferences> {
    try {
      const preferences = await this.connection.call("preferences.update", { ...change, revision: this.connection.revisions.get(REVISION) });
      noteNewer(this.connection.revisions, REVISION, preferences.revision);
      return preferences;
    } catch (error) {
      if (!isSettingsConflict(error)) throw error;
      this.connection.revisions.forget(REVISION);
      this.loading = null;
      const current = await this.fetch();
      if (retry) return this.update(change, false);
      this.apply(current);
      throw error;
    }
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
      targets.sound?.setChoice(preferences.sound ?? "on");
    } finally {
      this.applying = false;
    }
  }

  private push(change: Partial<Pick<InterfacePreferences, "locale" | "theme" | "motion" | "sound">>): void {
    if (this.applying || !this.applied) return;
    const current = this.applied;
    const differs = (Object.keys(change) as (keyof typeof change)[]).some((key) => change[key] !== current[key]);
    if (!differs) return;
    this.applied = { ...current, ...change };
    void this.update(change)
      .then((preferences) => {
        this.applied = preferences;
      })
      .catch(() => undefined);
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
