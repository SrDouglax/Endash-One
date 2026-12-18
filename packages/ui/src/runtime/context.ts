import { createContext, useContext, useSyncExternalStore } from "react";
import { useStore } from "zustand";
import type { ConnectionState } from "../data/ConnectionMonitor";
import type { WindowFrame, WindowFrameState } from "../data/WindowFrame";
import type { OnboardingState } from "../state/OnboardingController";
import type { I18nSnapshot } from "../i18n/I18n";
import type { ProviderState } from "../state/ProviderStore";
import type { ViewState } from "../state/ViewStore";
import type { WorkspaceState } from "../state/WorkspaceStore";
import type { MotionSnapshot } from "../theme/MotionPreference";
import type { ThemeSnapshot } from "../theme/ThemeController";
import type { WorkspaceRuntime } from "./WorkspaceRuntime";

export const RuntimeContext = createContext<WorkspaceRuntime | null>(null);

export function useRuntime(): WorkspaceRuntime {
  const runtime = useContext(RuntimeContext);
  if (!runtime) throw new Error("useRuntime must be used inside EndashWorkspace");
  return runtime;
}

export function useWorkspace<T>(selector: (state: WorkspaceState) => T): T {
  return useStore(useRuntime().workspace.api, selector);
}

export function useView<T>(selector: (state: ViewState) => T): T {
  return useStore(useRuntime().view.api, selector);
}

export function useI18n(): I18nSnapshot {
  const { i18n } = useRuntime();
  return useSyncExternalStore(i18n.subscribe, i18n.getSnapshot);
}

export function useFavoriteModels(): readonly string[] {
  const { favorites } = useRuntime();
  return useSyncExternalStore(favorites.subscribe, favorites.getSnapshot);
}

export function useThemeSnapshot(): ThemeSnapshot {
  const { theme } = useRuntime();
  return useSyncExternalStore(theme.subscribe, theme.getSnapshot);
}

export function useMotionSnapshot(): MotionSnapshot {
  const { motion } = useRuntime();
  return useSyncExternalStore(motion.subscribe, motion.getSnapshot);
}

const OFFLINE = () => "connected" as const;
const NO_SUBSCRIPTION = () => () => {};

export function useConnectionState(): ConnectionState {
  const { connection } = useRuntime();
  return useSyncExternalStore(connection?.subscribe ?? NO_SUBSCRIPTION, connection?.getSnapshot ?? OFFLINE);
}

export function useProviders<T>(selector: (state: ProviderState) => T): T {
  return useStore(useRuntime().providerStore.api, selector);
}

export function useWindowState(frame: WindowFrame): WindowFrameState {
  return useSyncExternalStore(frame.subscribe, frame.getSnapshot);
}

export function useOnboarding<T>(selector: (state: OnboardingState) => T): T {
  return useStore(useRuntime().onboarding.api, selector);
}
