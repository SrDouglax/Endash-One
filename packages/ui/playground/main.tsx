import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import {
  EndashWorkspace,
  I18n,
  MemoryOnboardingProgress,
  MockProviderSource,
  MockServicesSource,
  MockWindowFrame,
  MockWorkspaceSource,
  ProtocolBackend,
  WorkspaceRuntime,
} from "../src";
import { SoundPreference } from "../src/theme/SoundPreference";
import type { AppUpdates } from "../src/data/AppUpdates";
import { StatusGallery } from "./StatusGallery";
import "./playground.css";

const params = new URLSearchParams(window.location.search);
const READY_STATE = { status: "ready", version: "0.2.0" } as const;
const READY_UPDATE: AppUpdates = {
  getSnapshot: () => READY_STATE,
  subscribe: () => () => undefined,
  restart: () => window.location.reload(),
};
const speed = Number(params.get("speed") ?? "1") || 1;

const i18n = new I18n();
const backendUrl = params.get("backend");
const token = params.get("token");
const frame = params.has("frame") ? new MockWindowFrame() : undefined;
const onboarding = new MemoryOnboardingProgress();

function createRuntime(): WorkspaceRuntime {
  if (backendUrl && token) {
    const backend = new ProtocolBackend(
      { url: backendUrl, token },
      { label: (origin, index) => (origin === "main" ? i18n.t("agentLabel.main") : i18n.t("agentLabel.numbered", { index })) },
    );
    const runtime = new WorkspaceRuntime({
      source: backend.workspace,
      providers: backend.providers,
      services: backend.services,
      connection: backend.connection,
      window: frame,
      onboarding: backend.preferences,
      favorites: backend.preferences,
      i18n,
    });
    backend.preferences.bind({ i18n, theme: runtime.theme, motion: runtime.motion });
    i18n.locales.subscribe(() => backend.workspace.relabel());
    return runtime;
  }
  const providers = new MockProviderSource({ speed });
  const source = new MockWorkspaceSource({ speed, resolveModel: (modelId) => providers.modelOption(modelId) });
  if (params.has("idle")) setInterval(() => void source.stopAll(), 500);
  const services = new MockServicesSource({
    onAgentMode: (agentId, permissionMode) => source.updateAgent(agentId, { permissionMode }),
    onAgentModel: (agentId, modelId) => source.updateAgent(agentId, { modelId }),
  });
  return new WorkspaceRuntime({
    source,
    providers,
    services,
    window: frame,
    updates: params.has("update") ? READY_UPDATE : undefined,
    onboarding: params.has("onboarding") ? onboarding : undefined,
    sound: new SoundPreference(params.get("sound") === "on" ? "on" : "off"),
    i18n,
  });
}

const runtime = createRuntime();
const motion = params.get("motion");
if (motion === "reduced" || motion === "full") runtime.motion.setChoice(motion);
const theme = params.get("theme");
if (theme === "light" || theme === "dark") runtime.theme.setPreference(theme);
const lang = params.get("lang");
if (lang === "en" || lang === "es" || lang === "ru" || lang === "pt-BR") runtime.i18n.setPreference(lang);

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>{params.has("gallery") ? <StatusGallery runtime={runtime} /> : <EndashWorkspace runtime={runtime} />}</StrictMode>,
);
