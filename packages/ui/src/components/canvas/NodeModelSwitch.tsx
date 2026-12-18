import { ChevronDown, CircleAlert } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useOnViewportChange } from "@xyflow/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { isUsable } from "../../data/ProviderSource";
import type { Agent } from "../../data/types";
import { useI18n, useMotionSnapshot, useProviders, useRuntime, useThemeSnapshot, useView, useWorkspace } from "../../runtime/context";
import { useDismiss } from "../common/useDismiss";
import { ModelPicker } from "../models/ModelPicker";
import { childModels, matchPickerModel, usePickerModels } from "../models/pickerModels";
import { ProviderCompanies } from "../../data/providerCompanies";

const GAP = 6;
const CLEAR = 8;
const REVEAL_SETTLE = 480;
const FLOATING = ".ed-stage .ed-approvals__compact, .ed-stage .ed-approvals__full, .ed-toasts > *";
const EDGE = 12;

interface NodeModelSwitchProps {
  readonly agent: Agent;
}

export function NodeModelSwitch({ agent }: NodeModelSwitchProps) {
  const runtime = useRuntime();
  const { t, text } = useI18n();
  const kind = text(ProviderCompanies.kind(agent.harness));
  const connection = agent.harness ? text(ProviderCompanies.harnessConnection(agent.harness)) : t("panel.apiKey");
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
  const selected = useMemo(() => (agent.needsModel ? "" : (matchPickerModel(models, agent)?.id ?? agent.model.id)), [models, agent]);
  const request = useView((state) => (state.modelSwitch?.agentId === agent.id ? state.modelSwitch.nonce : null));
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const [side, setSide] = useState<"below" | "above">("below");
  useDismiss(popoverRef, open, close, buttonRef);
  useOnViewportChange({ onStart: close });
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const button = buttonRef.current;
      const popover = popoverRef.current;
      if (!button || !popover) return;
      const anchor = button.getBoundingClientRect();
      const width = popover.offsetWidth;
      const height = popover.offsetHeight;
      const panel = document.querySelector<HTMLElement>(".ed-stage .ed-panel")?.getBoundingClientRect();
      const right = panel && panel.width > 0 ? panel.left - EDGE : window.innerWidth - EDGE;
      const left = Math.min(Math.max(EDGE, anchor.left), right - width);
      const floating = [...document.querySelectorAll<HTMLElement>(FLOATING)]
        .map((element) => element.getBoundingClientRect())
        .filter((rect) => rect.height > 0 && rect.left < left + width && rect.right > left && rect.top > anchor.bottom);
      const room = Math.min(window.innerHeight - EDGE, ...floating.map((rect) => rect.top - EDGE));
      const ceiling = (document.querySelector<HTMLElement>(".ed-topbar")?.getBoundingClientRect().bottom ?? 0) + CLEAR;
      const nodeTop = button.closest<HTMLElement>(".ed-node")?.getBoundingClientRect().top ?? anchor.top;
      const fitsBelow = anchor.bottom + GAP + height <= room;
      const fitsAbove = nodeTop - CLEAR - height >= ceiling;
      const below = fitsBelow || (!fitsAbove && room - anchor.bottom >= nodeTop - ceiling);
      const top = below ? Math.min(anchor.bottom + GAP, room - height) : nodeTop - CLEAR - height;
      popover.style.top = `${Math.max(ceiling, top)}px`;
      popover.style.left = `${left}px`;
      setSide(below ? "below" : "above");
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open]);
  useEffect(() => {
    if (request === null) return;
    const timer = setTimeout(() => setOpen(true), REVEAL_SETTLE);
    return () => clearTimeout(timer);
  }, [request]);
  const host = buttonRef.current?.closest<HTMLElement>(".ed-root") ?? null;
  const name = agent.needsModel ? t("node.needsModel") : agent.model.name;
  const editable = runtime.services.available && models.length > 0;

  const choose = async (modelId: string) => {
    if (modelId === selected) {
      close();
      return;
    }
    const keyboard = popoverRef.current?.querySelector(":focus-visible") != null;
    setBusy(true);
    const done = await runtime.services.attempt((source) => source.setAgentModel(agent.id, modelId));
    setBusy(false);
    if (done) {
      close();
      if (keyboard) buttonRef.current?.focus();
    }
  };

  if (!editable) {
    return (
      <span className="ed-node__model" title={agent.needsModel ? name : `${name}, ${connection}`} data-needs={agent.needsModel || undefined}>
        <span className="ed-node__model-name">{name}</span>
        {agent.needsModel ? null : <span className="ed-node__model-kind">{kind}</span>}
      </span>
    );
  }

  return (
    <span className="ed-node__model-anchor nodrag nopan nowheel">
      <button
        ref={buttonRef}
        type="button"
        className="ed-node__model ed-node__model-switch"
        data-needs={agent.needsModel || undefined}
        title={t("node.changeModel")}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-open={open || undefined}
        onClick={(event) => {
          event.stopPropagation();
          setOpen(!open);
        }}
      >
        {agent.needsModel ? <CircleAlert className="ed-node__model-alert" aria-hidden="true" /> : null}
        <AnimatePresence initial={false} mode="popLayout">
          <motion.span
            key={name}
            className="ed-node__model-name"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0, transition: { duration: 0.18, ease: tokens.motion.easeOut } }}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.12, ease: tokens.motion.easeIn } }}
          >
            {name}
          </motion.span>
        </AnimatePresence>
        {agent.needsModel ? null : (
          <span className="ed-node__model-kind" title={connection}>
            {kind}
          </span>
        )}
        <ChevronDown className="ed-node__model-chevron" aria-hidden="true" />
      </button>
      {host
        ? createPortal(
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
            data-side={side}
            style={{ transformOrigin: side === "below" ? "16px 0px" : "16px 100%" }}
            initial={{ opacity: 0, y: reduced ? 0 : side === "below" ? -6 : 6, scale: reduced ? 1 : 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: reduced ? 0 : side === "below" ? -3 : 3, scale: reduced ? 1 : 0.98, transition: { duration: 0.1, ease: tokens.motion.easeIn } }}
            transition={{ opacity: { duration: 0.1, ease: tokens.motion.easeOut }, default: { duration: tokens.motion.durationComponent / 1000, ease: tokens.motion.easeOut } }}
          >
            <ModelPicker label={t("node.changeModel")} hideLabel tall models={models} value={selected} onChange={(id) => void choose(id)} />
          </motion.div>
        ) : null}
      </AnimatePresence>,
            host,
          )
        : null}
    </span>
  );
}
