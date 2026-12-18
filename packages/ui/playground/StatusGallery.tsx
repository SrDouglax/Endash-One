import { useEffect, useRef } from "react";
import { RuntimeContext, StatusLine, type AgentState, type WorkspaceRuntime } from "../src";

const STATES: readonly AgentState[] = [
  "idle",
  "thinking",
  "usingTool",
  "waitingForYou",
  "delegating",
  "finishing",
  "done",
  "error",
  "overBudget",
];

export function StatusGallery({ runtime }: { readonly runtime: WorkspaceRuntime }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const detachTheme = runtime.theme.attach(element);
    const detachMotion = runtime.motion.attach(element);
    return () => {
      detachMotion();
      detachTheme();
    };
  }, [runtime]);
  return (
    <RuntimeContext.Provider value={runtime}>
    <div ref={ref} className="ed-root playground-gallery">
      {STATES.map((state) => (
        <div key={state} className="playground-gallery__row">
          <StatusLine state={state} size="sm" />
          <StatusLine state={state} size="md" />
          <StatusLine state={state} size="lg" />
          <span>{runtime.i18n.t(`state.${state}`)}</span>
        </div>
      ))}
    </div>
    </RuntimeContext.Provider>
  );
}
