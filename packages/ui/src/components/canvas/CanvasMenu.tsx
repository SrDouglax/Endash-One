import {
  ChevronsDownUp,
  ChevronsUpDown,
  Link,
  ListCollapse,
  PanelRight,
  Plus,
  Square,
  Trash,
  type LucideIcon,
  Unlink,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { Agent, BudgetPresetId } from "../../data/types";
import { useI18n, useProviders, useRuntime, useThemeSnapshot, useView, useWorkspace } from "../../runtime/context";
import { AgentGraph } from "../../state/AgentGraph";
import type { CanvasMenu as CanvasMenuState } from "../../state/ViewStore";
import { Button } from "../common/Button";
import { ModelPicker } from "../models/ModelPicker";
import { SpendView } from "../../support/SpendView";
import { childModels, matchPickerModel, usePickerModels } from "../models/pickerModels";
import { Segmented } from "../common/Segmented";
import { useDismiss } from "../common/useDismiss";

interface MenuItem {
  readonly id: string;
  readonly label: string;
  readonly icon: LucideIcon;
  readonly danger?: boolean;
  readonly run: () => void;
}

const MARGIN = 12;

function usePlacement(menu: CanvasMenuState | null) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!menu || !element) return;
    const rect = element.getBoundingClientRect();
    const left = Math.min(menu.screen.x, window.innerWidth - rect.width - MARGIN);
    const top = Math.min(menu.screen.y, window.innerHeight - rect.height - MARGIN);
    setPosition({ left: Math.max(MARGIN, left), top: Math.max(MARGIN, top) });
  }, [menu]);
  return { ref, position };
}

const PRESET_IDS: readonly BudgetPresetId[] = ["small", "medium", "large"];

export function CanvasMenu() {
  const menu = useView((state) => state.menu);
  const runtime = useRuntime();
  const close = useCallback(() => runtime.view.closeMenu(), [runtime]);
  const { ref, position } = usePlacement(menu);
  const { tokens } = useThemeSnapshot();
  useDismiss(ref, menu !== null, close);
  return (
    <AnimatePresence>
      {menu ? (
        <motion.div
          key="menu"
          ref={ref}
          className="ed-popover ed-canvas-menu"
          data-kind={menu.kind}
          style={{ left: position?.left ?? menu.screen.x, top: position?.top ?? menu.screen.y, visibility: position ? "visible" : "hidden" }}
          initial={{ opacity: 0, scale: 0.97, y: -4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.08, ease: tokens.motion.easeIn } }}
          transition={{ opacity: { duration: 0.06, ease: tokens.motion.easeOut }, default: { duration: tokens.motion.durationMicro / 1000, ease: tokens.motion.easeOut } }}
        >
          {menu.kind === "actions" ? <ActionList menu={menu} /> : <CreateAgentForm menu={menu} />}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

function ActionList({ menu }: { readonly menu: Extract<CanvasMenuState, { kind: "actions" }> }) {
  const runtime = useRuntime();
  const { t } = useI18n();
  const state = useWorkspace((value) => value);
  const listRef = useRef<HTMLDivElement>(null);
  const graph = AgentGraph.of(state);
  const agent = menu.agentId ? state.agents[menu.agentId] : undefined;
  const mainId = state.mainAgentId;

  const items: MenuItem[] = [];
  if (agent) {
    const mode = runtime.view.branchMode(agent.id);
    const hasChildren = graph.children(agent.id).length > 0;
    items.push({ id: "open", label: t("menu.open"), icon: PanelRight, run: () => runtime.view.select(agent.id) });
    items.push({
      id: "new",
      label: t("menu.newSubagent"),
      icon: Plus,
      run: () => runtime.view.openMenu({ kind: "create", screen: menu.screen, flow: null, parentId: agent.id }),
    });
    items.push({ id: "connect", label: t("menu.connect"), icon: Link, run: () => runtime.view.startConnecting(agent.id) });
    for (const link of state.links) {
      if (link.from !== agent.id && link.to !== agent.id) continue;
      const other = state.agents[link.from === agent.id ? link.to : link.from];
      if (!other || items.some((item) => item.id === `disconnect-${other.id}`)) continue;
      items.push({
        id: `disconnect-${other.id}`,
        label: t("menu.disconnect", { name: other.name }),
        icon: Unlink,
        run: () => void runtime.controller.disconnect(agent.id, other.id),
      });
    }
    if (AgentGraph.isBusy(agent)) {
      items.push({ id: "stop", label: t("menu.stop"), icon: Square, run: () => void runtime.controller.stopAgent(agent.id) });
    }
    if (hasChildren) {
      if (mode !== "expanded") {
        items.push({ id: "expand", label: t("menu.expand"), icon: ChevronsUpDown, run: () => runtime.view.setBranchMode(agent.id, "expanded") });
      }
      if (mode !== "minimized") {
        items.push({ id: "minimize", label: t("menu.minimize"), icon: ListCollapse, run: () => runtime.view.setBranchMode(agent.id, "minimized") });
      }
      if (mode !== "collapsed") {
        items.push({ id: "collapse", label: t("menu.collapse"), icon: ChevronsDownUp, run: () => runtime.view.setBranchMode(agent.id, "collapsed") });
      }
    }
    if (agent.id !== mainId) {
      items.push({ id: "delete", label: t("menu.delete"), icon: Trash, danger: true, run: () => runtime.view.requestDelete(agent.id) });
    }
  } else if (mainId) {
    items.push({
      id: "new-here",
      label: t("menu.newAgentHere"),
      icon: Plus,
      run: () => runtime.view.openMenu({ kind: "create", screen: menu.screen, flow: menu.flow, parentId: mainId }),
    });
  }

  useEffect(() => {
    listRef.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus();
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const buttons = [...(listRef.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? [])];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const focusAt = (next: number) => buttons[(next + buttons.length) % buttons.length]?.focus();
    if (event.key === "ArrowDown") focusAt(index + 1);
    else if (event.key === "ArrowUp") focusAt(index - 1);
    else if (event.key === "Home") focusAt(0);
    else if (event.key === "End") focusAt(buttons.length - 1);
    else if (event.key === "Tab") runtime.view.closeMenu();
    else return;
    event.preventDefault();
  };

  return (
    <div
      ref={listRef}
      role="menu"
      aria-label={agent ? `${t("menu.agentActions")}, ${agent.name}` : t("menu.canvasActions")}
      className="ed-menu"
      onKeyDown={onKeyDown}
    >
      {items.map((item, index) => {
        const Icon = item.icon;
        const separated = item.danger && index > 0;
        return (
          <div key={item.id} role="none">
            {separated ? <div role="separator" className="ed-menu__separator" /> : null}
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="ed-menu__item"
              data-danger={item.danger || undefined}
              onClick={() => {
                if (item.id !== "new" && item.id !== "new-here") runtime.view.closeMenu();
                item.run();
              }}
            >
              <Icon aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          </div>
        );
      })}
    </div>
  );
}

function insideFolder(child: string, parent: string): boolean {
  const normalize = (value: string) => value.trim().replace(/\/+$/, "");
  const a = normalize(child);
  const b = normalize(parent);
  return a === b || a.startsWith(`${b}/`);
}

function CreateAgentForm({ menu }: { readonly menu: Extract<CanvasMenuState, { kind: "create" }> }) {
  const runtime = useRuntime();
  const { t, format } = useI18n();
  const allModels = usePickerModels();
  const providerEntries = useProviders((state) => state.providers);
  const parentMode = useWorkspace((state) => state.agents[menu.parentId]?.permissionMode ?? "readFreely");
  const models = useMemo(() => childModels(allModels, providerEntries, parentMode), [allModels, providerEntries, parentMode]);
  const presets = useWorkspace((state) => state.usage.presets);
  const parent: Agent | undefined = useWorkspace((state) => state.agents[menu.parentId]);
  const [name, setName] = useState("");
  const [modelId, setModelId] = useState(
    () => (parent ? matchPickerModel(models, parent)?.id : undefined) ?? models[0]?.id ?? "",
  );
  const [folder, setFolder] = useState(parent?.folder ?? "");
  const unit = models.find((model) => model.id === modelId)?.harness ? "percent" : "tokens";
  const parentSpend = parent ? SpendView.of(parent) : null;
  const capped = parentSpend !== null && parentSpend.budgeted && !parentSpend.closed && parentSpend.unit === unit;
  const options = PRESET_IDS.map((id) => ({ id, amount: presets[unit][id] }));
  const affordable = options.filter((preset) => !capped || preset.amount <= Math.max(parentSpend.remaining, 0)).map((preset) => preset.id);
  const [chosen, setPresetId] = useState<BudgetPresetId>("medium");
  const presetId = affordable.includes(chosen) ? chosen : (affordable[affordable.length - 1] ?? null);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => nameRef.current?.focus(), []);

  if (!parent) return null;
  const nameError = submitted && name.trim().length === 0 ? t("createForm.nameRequired") : null;
  const folderError =
    folder.trim() && parent.folder && !insideFolder(folder, parent.folder)
      ? t("createForm.folderOutside", { folder: parent.folder })
      : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (name.trim().length === 0 || folderError || !presetId) {
      if (name.trim().length === 0) nameRef.current?.focus();
      return;
    }
    setBusy(true);
    const id = await runtime.controller.createAgent(
      { parentId: parent.id, name: name.trim(), modelId, folder: folder.trim() || null, budgetPresetId: presetId },
    );
    setBusy(false);
    if (id) runtime.view.closeMenu();
  };

  return (
    <form className="ed-create" onSubmit={submit} aria-labelledby="ed-create-title" noValidate>
      <div className="ed-create__head">
        <h2 id="ed-create-title" className="ed-create__title">
          {t("createForm.title")}
        </h2>
        <p className="ed-create__parent">{t("createForm.under", { parent: parent.name })}</p>
      </div>
      <label className="ed-field">
        <span className="ed-field__label">{t("createForm.name")}</span>
        <input
          ref={nameRef}
          className="ed-input"
          value={name}
          placeholder={t("createForm.namePlaceholder")}
          onChange={(event) => setName(event.target.value)}
          aria-invalid={nameError ? true : undefined}
          aria-describedby={nameError ? "ed-create-name-error" : undefined}
          maxLength={48}
        />
        {nameError ? (
          <span id="ed-create-name-error" className="ed-field__error">
            {nameError}
          </span>
        ) : null}
      </label>
      <ModelPicker label={t("createForm.model")} models={models} value={modelId} onChange={setModelId} />
      <label className="ed-field">
        <span className="ed-field__label">{t("createForm.folder")}</span>
        <input
          className="ed-input ed-input--mono"
          value={folder}
          onChange={(event) => setFolder(event.target.value)}
          aria-invalid={folderError ? true : undefined}
          aria-describedby="ed-create-folder-hint"
          spellCheck={false}
        />
        <span id="ed-create-folder-hint" className={folderError ? "ed-field__error" : "ed-field__hint"}>
          {folderError ?? t("createForm.folderHint")}
        </span>
      </label>
      <Segmented<BudgetPresetId>
        label={unit === "tokens" ? t("createForm.budgetTokens") : t("createForm.budgetPlan")}
        value={presetId ?? ("" as BudgetPresetId)}
        onChange={setPresetId}
        options={options.map((preset) => ({
          value: preset.id,
          label: `${t(`budgetPreset.${preset.id}`)} ${format.budget(preset.amount, unit)}`,
          disabled: !affordable.includes(preset.id),
          hint: affordable.includes(preset.id) ? undefined : t("createForm.budgetTooHigh", { parent: parent.name }),
        }))}
      />
      <div className="ed-create__actions">
        <Button tone="ghost" onClick={() => runtime.view.closeMenu()}>
          {t("createForm.cancel")}
        </Button>
        <Button tone="primary" type="submit" busy={busy}>
          {busy ? t("createForm.creating") : t("createForm.create")}
        </Button>
      </div>
    </form>
  );
}
