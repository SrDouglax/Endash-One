import { ReactFlowProvider } from "@xyflow/react";
import { MotionConfig } from "motion/react";
import { useEffect, useRef } from "react";
import { RuntimeContext, useI18n, useMotionSnapshot, useRuntime, useWorkspace } from "../runtime/context";
import type { WorkspaceRuntime } from "../runtime/WorkspaceRuntime";
import { AgentCanvas } from "./canvas/AgentCanvas";
import { DeleteDialog } from "./chrome/DeleteDialog";
import { TopBar } from "./chrome/TopBar";
import { Button } from "./common/Button";
import { LiveRegion } from "./common/LiveRegion";
import { Toasts } from "./common/Toasts";
import { AgentPanel } from "./panel/AgentPanel";
import { SettingsDialog } from "./settings/SettingsDialog";
import { StatusLine } from "./status/StatusLine";

export interface EndashWorkspaceProps {
  readonly runtime: WorkspaceRuntime;
  readonly className?: string;
}

export function EndashWorkspace({ runtime, className }: EndashWorkspaceProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = rootRef.current;
    if (!element) return;
    return runtime.attach(element);
  }, [runtime]);
  return (
    <RuntimeContext.Provider value={runtime}>
      <div ref={rootRef} className={["ed-root", className].filter(Boolean).join(" ")}>
        <WorkspaceShell />
      </div>
    </RuntimeContext.Provider>
  );
}

function WorkspaceShell() {
  const { reduced } = useMotionSnapshot();
  const status = useWorkspace((state) => state.status);
  return (
    <MotionConfig reducedMotion={reduced ? "always" : "never"}>
      <ReactFlowProvider>
        <div className="ed-shell">
          <TopBar />
          <main className="ed-stage">
            {status === "ready" ? <AgentCanvas /> : <StageState failed={status === "failed"} />}
            <AgentPanel />
          </main>
        </div>
        <SettingsDialog />
        <DeleteDialog />
        <Toasts />
        <LiveRegion />
      </ReactFlowProvider>
    </MotionConfig>
  );
}

function StageState({ failed }: { readonly failed: boolean }) {
  const runtime = useRuntime();
  const { t } = useI18n();
  const failure = useWorkspace((state) => state.failure);
  return (
    <div className="ed-stage__state" role={failed ? "alert" : "status"}>
      <StatusLine state={failed ? "error" : "thinking"} size="lg" />
      <p className="ed-stage__title">{failed ? t("app.loadFailed") : t("app.loading")}</p>
      {failed ? (
        <>
          {failure ? <p className="ed-stage__detail">{failure}</p> : null}
          <Button tone="primary" onClick={() => void runtime.controller.start()}>
            {t("app.retry")}
          </Button>
        </>
      ) : null}
    </div>
  );
}
