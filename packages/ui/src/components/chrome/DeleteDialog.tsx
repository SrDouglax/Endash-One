import { useId } from "react";
import { useI18n, useRuntime, useView, useWorkspace } from "../../runtime/context";
import { AgentGraph } from "../../state/AgentGraph";
import { Button } from "../common/Button";
import { Dialog } from "../common/Dialog";

export function DeleteDialog() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const pending = useView((state) => state.pendingDelete);
  const agent = useWorkspace((state) => (pending ? state.agents[pending] : undefined));
  const descendants = useWorkspace((state) => (pending ? AgentGraph.of(state).descendants(pending).length : 0));
  const bodyId = useId();
  const close = () => runtime.view.requestDelete(null);
  const name = agent?.name ?? "";
  return (
    <Dialog open={Boolean(agent)} title={t("deleteDialog.title", { name })} onClose={close} role="alertdialog" describedBy={bodyId}>
      <p id={bodyId} className="ed-dialog__body">
        {t("deleteDialog.body", { name, count: descendants })}
      </p>
      <div className="ed-dialog__actions">
        <Button tone="ghost" onClick={close} data-autofocus="">
          {t("deleteDialog.cancel")}
        </Button>
        <Button
          tone="danger"
          onClick={() => {
            if (pending) void runtime.controller.deleteAgent(pending);
            close();
          }}
        >
          {t("deleteDialog.confirm")}
        </Button>
      </div>
    </Dialog>
  );
}
