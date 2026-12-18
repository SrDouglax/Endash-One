import { AnimatePresence, motion } from "motion/react";
import { EASE_IN, EASE_OUT } from "../../motion/presets";
import { Check, ChevronDown, Search } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import type { LocalePreference } from "../../i18n/LocaleController";
import { SUPPORTED_LOCALES, type LocaleInfo } from "../../i18n/locales";
import { useI18n } from "../../runtime/context";

interface LanguageOption {
  readonly value: LocalePreference;
  readonly primary: string;
  readonly secondary: string;
  readonly lang: string | undefined;
  readonly terms: string;
}

export interface LanguagePickerProps {
  readonly value: LocalePreference;
  readonly onChange: (value: LocalePreference) => void;
  readonly label: string;
  readonly locales?: readonly LocaleInfo[];
}

function scrollBounds(element: HTMLElement | null): { top: number; bottom: number } {
  let node = element?.parentElement ?? null;
  while (node) {
    const overflow = getComputedStyle(node).overflowY;
    if (overflow === "auto" || overflow === "scroll") {
      const rect = node.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom };
    }
    node = node.parentElement;
  }
  return { top: 0, bottom: window.innerHeight };
}

function fold(value: string): string {
  return value.normalize("NFD").replace(/\p{Mn}/gu, "").toLocaleLowerCase();
}

export function LanguagePicker({ value, onChange, label, locales = SUPPORTED_LOCALES }: LanguagePickerProps) {
  const { t, locale } = useI18n();
  const id = useId();
  const labelId = `${id}-label`;
  const triggerId = `${id}-trigger`;
  const listId = `${id}-list`;
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const filterRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [placement, setPlacement] = useState<"bottom" | "top">("bottom");
  const [room, setRoom] = useState(320);

  const resolved = locales.find((entry) => entry.code === locale);
  const options = useMemo<readonly LanguageOption[]>(
    () => [
      {
        value: "system",
        primary: t("topBar.languageSystem"),
        secondary: resolved?.nativeName ?? locale,
        lang: undefined,
        terms: fold([t("topBar.languageSystem"), "system", resolved?.nativeName ?? "", resolved?.englishName ?? ""].join(" ")),
      },
      ...locales.map((entry) => ({
        value: entry.code,
        primary: entry.nativeName,
        secondary: entry.englishName,
        lang: entry.code,
        terms: fold([entry.nativeName, entry.englishName, entry.code].join(" ")),
      })),
    ],
    [locales, locale, resolved, t],
  );
  const needle = fold(query.trim());
  const visible = needle ? options.filter((option) => option.terms.includes(needle)) : options;
  const current = options.find((option) => option.value === value) ?? options[0];
  const optionId = (index: number) => `${id}-option-${index}`;

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  useEffect(() => {
    if (open) filterRef.current?.focus();
  }, [open]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open, query]);

  const place = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const bounds = scrollBounds(triggerRef.current);
    const margin = 8;
    const below = bounds.bottom - rect.bottom - margin;
    const above = rect.top - bounds.top - margin;
    const upward = below < 200 && above > below;
    setPlacement(upward ? "top" : "bottom");
    setRoom(Math.max(140, Math.min(320, upward ? above : below)));
  };

  const show = (initial = "") => {
    place();
    setQuery(initial);
    const selected = options.findIndex((option) => option.value === value);
    setActive(initial ? 0 : Math.max(0, selected));
    setOpen(true);
  };

  const hide = (refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };

  const choose = (option: LanguageOption | undefined) => {
    if (!option) return;
    onChange(option.value);
    hide(true);
  };

  const onTriggerKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      show();
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      show(event.key);
    }
  };

  const onFilterKey = (event: KeyboardEvent<HTMLInputElement>) => {
    const last = visible.length - 1;
    if (event.key === "ArrowDown") setActive((index) => Math.min(last, index + 1));
    else if (event.key === "ArrowUp") setActive((index) => Math.max(0, index - 1));
    else if (event.key === "Home" && event.ctrlKey) setActive(0);
    else if (event.key === "End" && event.ctrlKey) setActive(Math.max(0, last));
    else if (event.key === "PageDown") setActive((index) => Math.min(last, index + 6));
    else if (event.key === "PageUp") setActive((index) => Math.max(0, index - 6));
    else if (event.key === "Enter") choose(visible[active]);
    else if (event.key === "Escape") hide(true);
    else if (event.key === "Tab") {
      setOpen(false);
      return;
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div
      ref={rootRef}
      className="ed-language"
      data-open={open || undefined}
      data-placement={placement}
      style={{ "--ed-language-room": `${room}px` } as CSSProperties}
    >
      <span id={labelId} className="ed-field__label">
        {label}
      </span>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        className="ed-language__trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-labelledby={`${labelId} ${triggerId}`}
        onClick={() => (open ? hide(false) : show())}
        onKeyDown={onTriggerKey}
      >
        <span className="ed-language__value" lang={current?.lang}>
          {current?.primary}
        </span>
        {current?.value === "system" ? <span className="ed-language__hint">{current.secondary}</span> : null}
        <ChevronDown className="ed-language__chevron" aria-hidden="true" />
      </button>
      <AnimatePresence>
        {open ? (
          <motion.div
            className="ed-language__popup"
            initial={{ opacity: 0, y: placement === "top" ? 6 : -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.2, ease: EASE_OUT } }}
            exit={{ opacity: 0, y: placement === "top" ? 4 : -4, scale: 0.98, transition: { duration: 0.12, ease: EASE_IN } }}
            style={{ transformOrigin: placement === "top" ? "50% 100%" : "50% 0%" }}
          >
            <div className="ed-language__search">
              <Search aria-hidden="true" />
              <input
                ref={filterRef}
                className="ed-language__filter"
                role="combobox"
                aria-expanded="true"
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={visible[active] ? optionId(active) : undefined}
                aria-label={t("topBar.languageSearch")}
                placeholder={t("topBar.languageSearch")}
                value={query}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActive(0);
                }}
                onKeyDown={onFilterKey}
              />
            </div>
            <ul ref={listRef} id={listId} role="listbox" aria-labelledby={labelId} className="ed-language__list">
              {visible.map((option, index) => {
                const selected = option.value === value;
                return (
                  <li
                    key={option.value}
                    id={optionId(index)}
                    data-index={index}
                    role="option"
                    aria-selected={selected}
                    data-active={index === active || undefined}
                    className="ed-language__option"
                    onPointerMove={() => setActive(index)}
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={() => choose(option)}
                  >
                    <span className="ed-language__names">
                      <span className="ed-language__native" lang={option.lang}>
                        {option.primary}
                      </span>
                      {option.secondary !== option.primary ? (
                        <span className="ed-language__english">{option.secondary}</span>
                      ) : null}
                    </span>
                    {selected ? <Check className="ed-language__check" aria-hidden="true" /> : null}
                  </li>
                );
              })}
            </ul>
            {visible.length === 0 ? (
              <p className="ed-language__empty" role="status">
                {t("topBar.languageEmpty")}
              </p>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
