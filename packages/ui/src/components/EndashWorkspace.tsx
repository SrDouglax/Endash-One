import { ReactFlowProvider } from "@xyflow/react";
import { AnimatePresence, MotionConfig } from "motion/react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { RuntimeContext, useI18n, useMotionSnapshot, useOnboarding, useRuntime, useView, useWorkspace } from "../runtime/context";
import type { WorkspaceRuntime } from "../runtime/WorkspaceRuntime";
import { ApprovalStack } from "./approvals/ApprovalStack";
import { AgentCanvas } from "./canvas/AgentCanvas";
import { DeleteDialog } from "./chrome/DeleteDialog";
import { TopBar } from "./chrome/TopBar";
import { Button } from "./common/Button";
import { LiveRegion } from "./common/LiveRegion";
import { Toasts } from "./common/Toasts";
import { Onboarding } from "./onboarding/Onboarding";
import { AgentPanel } from "./panel/AgentPanel";
import { StatusLine } from "./status/StatusLine";

const SettingsDialog = lazy(() => import("./settings/SettingsDialog").then((module) => ({ default: module.SettingsDialog })));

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
  const onboarding = useOnboarding((state) => state.open);
  const closedAt = useOnboarding((state) => state.closedAt);
  const arriving = !onboarding && performance.now() - closedAt < 900;
  const settingsOpen = useView((state) => state.settings !== null);
  return (
    <MotionConfig reducedMotion={reduced ? "always" : "never"}>
      <ReactFlowProvider>
        <div className="ed-shell" data-arrive={arriving || undefined}>
          <TopBar />
          <main className="ed-stage">
            {onboarding ? null : (
              <>
                {status === "ready" ? <AgentCanvas /> : <StageState failed={status === "failed"} />}
                {status === "ready" && !settingsOpen ? <ApprovalStack /> : null}
                <AgentPanel />
              </>
            )}
            <AnimatePresence>{onboarding ? <Onboarding key="onboarding" /> : null}</AnimatePresence>
          </main>
        </div>
        <DeferredSettings />
        <DeleteDialog />
        <Toasts />
        <LiveRegion />
      </ReactFlowProvider>
    </MotionConfig>
  );
}

function DeferredSettings() {
  const open = useView((state) => state.settings !== null);
  const [wanted, setWanted] = useState(open);
  if (open && !wanted) setWanted(true);
  if (!wanted) return null;
  return (
    <Suspense fallback={null}>
      <SettingsDialog />
    </Suspense>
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
          <Button
            tone="primary"
            onClick={() => {
              void runtime.controller.start();
              void runtime.providers.retry();
            }}
          >
            {t("app.retry")}
          </Button>
        </>
      ) : null}
    </div>
  );
}
