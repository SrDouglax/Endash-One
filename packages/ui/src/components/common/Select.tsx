import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronDown } from "lucide-react";
import { Fragment, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { EASE_IN, EASE_OUT } from "../../motion/presets";
import { scrollBounds } from "../../support/scrollBounds";

export interface SelectOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly detail?: string;
  readonly group?: string;
}

export interface SelectProps<T extends string> {
  readonly value: T;
  readonly options: readonly SelectOption<T>[];
  readonly onChange: (value: T) => void;
  readonly id?: string;
  readonly label?: string;
  readonly className?: string;
  readonly disabled?: boolean;
}

const ROW = 40;
const GROUP_ROW = 28;

export function Select<T extends string>({ value, options, onChange, id, label, className, disabled }: SelectProps<T>) {
  const own = useId();
  const triggerId = id ?? `${own}-trigger`;
  const listId = `${own}-list`;
  const optionId = (index: number) => `${own}-option-${index}`;
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [placement, setPlacement] = useState<"bottom" | "top">("bottom");
  const [room, setRoom] = useState(320);
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const current = options[selectedIndex];

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  useEffect(() => {
    if (open) listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const show = (index = selectedIndex) => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const bounds = scrollBounds(triggerRef.current);
      const below = bounds.bottom - rect.bottom - 8;
      const above = rect.top - bounds.top - 8;
      const headings = new Set(options.map((option) => option.group).filter(Boolean)).size;
      const needed = Math.min(options.length * ROW + headings * GROUP_ROW + 10, 320);
      const upward = below < needed && above > below;
      setPlacement(upward ? "top" : "bottom");
      setRoom(Math.max(ROW * 3, Math.min(320, upward ? above : below)));
    }
    setActive(index);
    setOpen(true);
  };

  const hide = () => setOpen(false);

  const choose = (index: number) => {
    const option = options[index];
    if (option) onChange(option.value);
    hide();
    triggerRef.current?.focus();
  };

  const seek = (key: string) => {
    const needle = key.toLocaleLowerCase();
    const start = open ? active + 1 : selectedIndex + 1;
    for (let step = 0; step < options.length; step += 1) {
      const index = (start + step) % options.length;
      if (options[index]?.label.toLocaleLowerCase().startsWith(needle)) return index;
    }
    return -1;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const last = options.length - 1;
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
        event.preventDefault();
        show();
      } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const index = seek(event.key);
        if (index >= 0) onChange(options[index]!.value);
      }
      return;
    }
    if (event.key === "ArrowDown") setActive((index) => Math.min(last, index + 1));
    else if (event.key === "ArrowUp") setActive((index) => Math.max(0, index - 1));
    else if (event.key === "Home") setActive(0);
    else if (event.key === "End") setActive(last);
    else if (event.key === "Enter" || event.key === " ") choose(active);
    else if (event.key === "Escape") hide();
    else if (event.key === "Tab") {
      hide();
      return;
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const index = seek(event.key);
      if (index >= 0) setActive(index);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div
      ref={rootRef}
      className={["ed-select", className].filter(Boolean).join(" ")}
      data-open={open || undefined}
      data-placement={placement}
      style={{ "--ed-select-room": `${room}px` } as CSSProperties}
    >
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        role="combobox"
        className="ed-select__trigger"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? optionId(active) : undefined}
        disabled={disabled}
        onClick={(event) => {
          event.preventDefault();
          if (open) hide();
          else show();
        }}
        onKeyDown={onKeyDown}
      >
        <span className="ed-select__value">
          {current?.group ? <span className="ed-select__value-group">{current.group}</span> : null}
          {current?.group ? <span className="ed-select__value-label">{current.label}</span> : current?.label}
        </span>
        <ChevronDown className="ed-select__chevron" aria-hidden="true" />
      </button>
      <AnimatePresence>
        {open ? (
          <motion.ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-labelledby={triggerId}
            className="ed-select__popup"
            initial={{ opacity: 0, scaleY: 0.9 }}
            animate={{ opacity: 1, scaleY: 1, transition: { opacity: { duration: 0.04, ease: EASE_OUT }, scaleY: { duration: 0.2, ease: EASE_OUT } } }}
            exit={{ opacity: 0, scaleY: 0.94, transition: { duration: 0.05, ease: EASE_IN } }}
            style={{ transformOrigin: placement === "top" ? "50% 100%" : "50% 0%" }}
            onClick={(event) => event.preventDefault()}
          >
            {options.map((option, index) => {
              const selected = index === selectedIndex;
              const heading = option.group && option.group !== options[index - 1]?.group ? option.group : null;
              return (
                <Fragment key={option.value}>
                  {heading ? (
                    <li role="presentation" className="ed-select__group">
                      {heading}
                    </li>
                  ) : null}
                  <li
                    id={optionId(index)}
                    data-index={index}
                    role="option"
                    aria-label={option.group ? `${option.group}, ${option.label}` : undefined}
                    aria-selected={selected}
                    data-active={index === active || undefined}
                    className="ed-select__option"
                    onPointerMove={() => setActive(index)}
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={() => choose(index)}
                  >
                    <span className="ed-select__names">
                      <span className="ed-select__label">{option.label}</span>
                      {option.detail ? <span className="ed-select__detail">{option.detail}</span> : null}
                    </span>
                    {selected ? <Check className="ed-select__check" aria-hidden="true" /> : null}
                  </li>
                </Fragment>
              );
            })}
          </motion.ul>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
