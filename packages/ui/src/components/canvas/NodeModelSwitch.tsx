import { ChevronDown } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useMemo, useRef, useState } from "react";
import { isUsable } from "../../data/ProviderSource";
import type { Agent } from "../../data/types";
import { useI18n, useMotionSnapshot, useProviders, useRuntime, useThemeSnapshot, useWorkspace } from "../../runtime/context";
import { useDismiss } from "../common/useDismiss";
import { ModelPicker } from "../models/ModelPicker";
import { childModels, usePickerModels } from "../models/pickerModels";

interface NodeModelSwitchProps {
  readonly agent: Agent;
  readonly suffix?: string;
}

export function NodeModelSwitch({ agent, suffix }: NodeModelSwitchProps) {
  const runtime = useRuntime();
  const { t } = useI18n();
  const { tokens } = useThemeSnapshot();
  const { reduced } = useMotionSnapshot();
  const all = usePickerModels();
  const providers = useProviders((state) => state.providers);
  const parentMode = useWorkspace((state) => (agent.parentId ? state.agents[agent.parentId]?.permissionMode : null));
  const models = useMemo(() => {
    const usable = new Set(providers.filter((entry) => isUsable(entry.health)).map((entry) => entry.id));
    const ready = providers.length > 0 ? all.filter((model) => !model.entryId || usable.has(model.entryId)) : all;
    return parentMode ? childModels(ready, providers, parentMode) : ready;
  }, [all, providers, parentMode]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(popoverRef, open, close, buttonRef);
  const editable = runtime.services.available && models.length > 0;

  const choose = async (modelId: string) => {
    if (modelId === agent.model.id) {
      close();
      return;
    }
    setBusy(true);
    const done = await runtime.services.attempt((source) => source.setAgentModel(agent.id, modelId));
    setBusy(false);
    if (done) {
      close();
      buttonRef.current?.focus();
    }
  };

  if (!editable) {
    return (
      <span className="ed-node__model" title={agent.model.name}>
        {agent.model.name}
        {suffix ?? ""}
      </span>
    );
  }

  return (
    <span className="ed-node__model-anchor nodrag nopan nowheel">
      <button
        ref={buttonRef}
        type="button"
        className="ed-node__model ed-node__model-switch"
        title={t("node.changeModel")}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-open={open || undefined}
        onClick={(event) => {
          event.stopPropagation();
          setOpen(!open);
        }}
      >
        <span className="ed-node__model-name">
          {agent.model.name}
          {suffix ?? ""}
        </span>
        <ChevronDown className="ed-node__model-chevron" aria-hidden="true" />
      </button>
      <AnimatePresence>
        {open ? (
          <motion.div
            ref={popoverRef}
            className="ed-popover ed-node__model-popover"
            role="dialog"
            aria-label={t("node.changeModel")}
            aria-busy={busy || undefined}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Escape") {
                close();
                buttonRef.current?.focus();
              }
            }}
            initial={{ opacity: 0, y: reduced ? 0 : -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: reduced ? 0 : -2, transition: { duration: 0.08, ease: tokens.motion.easeIn } }}
            transition={{ opacity: { duration: 0.06, ease: tokens.motion.easeOut }, y: { duration: tokens.motion.durationMicro / 1000, ease: tokens.motion.easeOut } }}
          >
            <ModelPicker label={t("node.changeModel")} hideLabel models={models} value={agent.model.id} onChange={(id) => void choose(id)} />
          </motion.div>
        ) : null}
      </AnimatePresence>
    </span>
  );
}
