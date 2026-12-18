import { GitMerge, Undo2 } from "lucide-react";
import { useState } from "react";
import type { WorktreeState } from "../../../data/ServicesSource";
import type { AgentId } from "../../../data/types";
import { useI18n, useRuntime, useWorkspace } from "../../../runtime/context";
import { Button } from "../../common/Button";
import { AgentSelect, Empty, Group, Row, Rows, Section, ServiceStatus, useServiceData } from "./kit";

const TONES: Readonly<Record<WorktreeState, "ok" | "warn" | "danger" | "muted">> = {
  active: "muted",
  pending: "warn",
  available: "muted",
  merged: "ok",
  rejected: "danger",
};

export function WorkSection() {
  const { t } = useI18n();
  return (
    <Section id="ed-work-title" title={t("services.work.title")} detail={t("services.work.detail")}>
      <WorktreeGroup />
      <CheckpointGroup />
    </Section>
  );
}

function WorktreeGroup() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const agents = useWorkspace((state) => state.agents);
  const worktrees = useServiceData(["worktrees"], (source) => source.listWorktrees());
  const [merging, setMerging] = useState<string | null>(null);

  const merge = async (id: string) => {
    setMerging(id);
    const merged = await runtime.services.run((source) => source.mergeWorktree(id));
    setMerging(null);
    if (merged === false) runtime.view.toast(t("services.work.mergeDeclined"));
    if (merged) runtime.view.toast(t("services.work.merged"));
    worktrees.reload();
  };

  return (
    <Group title={t("services.work.worktrees")} detail={t("services.work.worktreesDetail")}>
      <ServiceStatus service={worktrees} />
      {worktrees.data && worktrees.data.length === 0 ? <Empty>{t("services.work.noWorktrees")}</Empty> : null}
      <Rows>
        {(worktrees.data ?? []).map((entry) => (
          <Row
            key={entry.id}
            title={<code className="ed-code">{entry.branch}</code>}
            meta={[agents[entry.agentId]?.name ?? entry.agentId, entry.root].join(" · ")}
            aside={
              <span className="ed-chip" data-tone={TONES[entry.state]}>
                {t(`services.work.state.${entry.state}`)}
              </span>
            }
            actions={
              entry.state === "pending" ? (
                <Button size="sm" tone="primary" icon={GitMerge} busy={merging === entry.id} onClick={() => void merge(entry.id)}>
                  {t("services.work.merge")}
                </Button>
              ) : null
            }
          />
        ))}
      </Rows>
    </Group>
  );
}

function CheckpointGroup() {
  const runtime = useRuntime();
  const { t, format } = useI18n();
  const mainAgentId = useWorkspace((state) => state.mainAgentId);
  const [agentId, setAgentId] = useState<AgentId | null>(mainAgentId);
  const target = agentId ?? mainAgentId ?? "";
  const checkpoints = useServiceData(["checkpoints"], (source) => source.listCheckpoints(target), target);

  return (
    <Group title={t("services.work.checkpoints")} detail={t("services.work.checkpointsDetail")}>
      <div className="ed-form__row">
        <AgentSelect value={target} label={t("services.work.agent")} onChange={setAgentId} />
      </div>
      <ServiceStatus service={checkpoints} />
      {checkpoints.data && checkpoints.data.length === 0 ? <Empty>{t("services.work.noCheckpoints")}</Empty> : null}
      <Rows key={target}>
        {[...(checkpoints.data ?? [])]
          .filter((entry) => entry.agentId === target)
          .sort((a, b) => b.at - a.at)
          .map((entry) => (
            <Row
              key={entry.id}
              title={<code className="ed-code">{entry.path}</code>}
              meta={[entry.existed ? t("services.work.changed") : t("services.work.created"), format.relativeTime(entry.at)].join(" · ")}
              actions={
                <Button
                  size="sm"
                  tone="ghost"
                  icon={Undo2}
                  disabled={checkpoints.loading}
                  onClick={() => {
                    if (entry.agentId !== target) return;
                    void runtime.services.attempt((source) => source.undoCheckpoint(entry.id, entry.agentId), t("services.work.undone", { path: entry.path }));
                  }}
                >
                  {t("services.work.undo")}
                </Button>
              }
            />
          ))}
      </Rows>
    </Group>
  );
}
