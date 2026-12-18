import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { EndashWorkspace, MockProviderSource, MockWorkspaceSource, WorkspaceRuntime } from "../src";
import { StatusGallery } from "./StatusGallery";
import "./playground.css";

const params = new URLSearchParams(window.location.search);
const speed = Number(params.get("speed") ?? "1") || 1;

const providers = new MockProviderSource({ speed });
const source = new MockWorkspaceSource({ speed, resolveModel: (modelId) => providers.modelOption(modelId) });
const runtime = new WorkspaceRuntime({ source, providers });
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
