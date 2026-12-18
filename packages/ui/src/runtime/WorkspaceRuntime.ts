import type { AppUpdates } from "../data/AppUpdates";
import { SoundSynth } from "../audio/SoundSynth";
import { AgentSounds } from "../state/AgentSounds";
import { SoundPreference } from "../theme/SoundPreference";
import { ClientLog } from "../support/ClientLog";
import { FavoriteModels, type FavoriteModelsStore } from "../state/FavoriteModels";
import { cubicBezier } from "motion";
import type { AgentWorkspaceSource } from "../data/AgentWorkspaceSource";
import type { ConnectionMonitor } from "../data/ConnectionMonitor";
import type { OnboardingProgressStore, OnboardingStep } from "../data/OnboardingProgress";
import type { SystemNotifier } from "../data/SystemNotifier";
import type { WindowFrame } from "../data/WindowFrame";
import type { ProviderSource } from "../data/ProviderSource";
import type { ServicesSource } from "../data/ServicesSource";
import { I18n } from "../i18n/I18n";
import { LayoutAnimator } from "../layout/LayoutAnimator";
import { defaultLayoutMetrics, TreeLayout, type LayoutMetrics } from "../layout/TreeLayout";
import { ApprovalNotifier } from "../state/ApprovalNotifier";
import { OnboardingController } from "../state/OnboardingController";
import { ProviderController } from "../state/ProviderController";
import { ProviderStore } from "../state/ProviderStore";
import { ServicesController, type ScreenCapture } from "../state/ServicesController";
import { ViewStore } from "../state/ViewStore";
import { WorkspaceController } from "../state/WorkspaceController";
import { WorkspaceStore } from "../state/WorkspaceStore";
import { MotionPreference } from "../theme/MotionPreference";
import { ThemeController } from "../theme/ThemeController";

export interface WorkspaceRuntimeOptions {
  readonly source: AgentWorkspaceSource;
  readonly providers?: ProviderSource;
  readonly services?: ServicesSource;
  readonly connection?: ConnectionMonitor;
  readonly capture?: ScreenCapture;
  readonly window?: WindowFrame;
  readonly updates?: AppUpdates;
  readonly notifier?: SystemNotifier;
  readonly onboarding?: OnboardingProgressStore;
  readonly favorites?: FavoriteModelsStore;
  readonly i18n?: I18n;
  readonly theme?: ThemeController;
  readonly motion?: MotionPreference;
  readonly sound?: SoundPreference;
  readonly layoutMetrics?: LayoutMetrics;
}

export class WorkspaceRuntime {
  readonly workspace: WorkspaceStore;
  readonly view: ViewStore;
  readonly i18n: I18n;
  readonly theme: ThemeController;
  readonly motion: MotionPreference;
  readonly sound: SoundPreference;
  private readonly sounds: AgentSounds;
  private readonly synth = new SoundSynth();
  readonly controller: WorkspaceController;
  readonly providerStore: ProviderStore;
  readonly providers: ProviderController;
  readonly services: ServicesController;
  readonly connection: ConnectionMonitor | null;
  readonly window: WindowFrame | null;
  readonly updates: AppUpdates | null;
  readonly onboarding: OnboardingController;
  readonly favorites: FavoriteModels;
  readonly approvals: ApprovalNotifier;
  readonly layout: TreeLayout;
  readonly animator: LayoutAnimator;
  readonly metrics: LayoutMetrics;

  constructor(options: WorkspaceRuntimeOptions) {
    ClientLog.install();
    this.workspace = new WorkspaceStore();
    this.view = new ViewStore();
    this.i18n = options.i18n ?? new I18n();
    this.theme = options.theme ?? new ThemeController();
    this.motion = options.motion ?? new MotionPreference();
    this.sound = options.sound ?? new SoundPreference();
    this.metrics = options.layoutMetrics ?? defaultLayoutMetrics;
    this.layout = new TreeLayout(this.metrics);
    const tokens = this.theme.tokens.motion;
    this.animator = new LayoutAnimator(tokens.durationLayout, cubicBezier(...tokens.easeOut));
    this.controller = new WorkspaceController(options.source, this.workspace, this.view, this.i18n);
    this.providerStore = new ProviderStore(Boolean(options.providers));
    this.providers = new ProviderController(options.providers ?? null, this.providerStore, this.view, this.i18n);
    this.services = new ServicesController(options.services ?? null, this.view, this.i18n, this.theme, options.capture ?? null);
    this.connection = options.connection ?? null;
    this.window = options.window ?? null;
    this.updates = options.updates ?? null;
    const exclude: OnboardingStep[] = [];
    if (!options.providers) exclude.push("providers");
    if (!options.services) exclude.push("permissions", "import", "privacy");
    this.onboarding = new OnboardingController(options.onboarding ?? null, this.view, exclude);
    this.favorites = new FavoriteModels(options.favorites ?? null);
    this.approvals = new ApprovalNotifier(this.workspace, this.view, this.i18n, options.notifier ?? null);
    this.sounds = new AgentSounds(this.workspace, this.sound, this.motion, this.synth, this.view, this.animator);
  }

  attach(element: HTMLElement): () => void {
    const detachTheme = this.theme.attach(element);
    const detachMotion = this.motion.attach(element);
    const detachLocale = this.i18n.locales.attach(element);
    void this.controller.start();
    void this.providers.start();
    this.services.start();
    void this.onboarding.start();
    this.favorites.start();
    this.approvals.start();
    this.sounds.start();
    return () => {
      this.sounds.stop();
      this.favorites.stop();
      this.approvals.stop();
      this.controller.stop();
      this.providers.stop();
      this.services.stop();
      detachLocale();
      detachMotion();
      detachTheme();
    };
  }

  dispose(): void {
    this.sounds.stop();
    this.synth.close();
    this.animator.dispose();
    this.controller.dispose();
    this.providers.dispose();
    this.services.dispose();
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
