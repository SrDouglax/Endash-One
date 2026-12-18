import { useId } from "react";

export interface SegmentedOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly disabled?: boolean;
  readonly hint?: string;
}

export interface SegmentedProps<T extends string> {
  readonly label: string;
  readonly value: T;
  readonly options: readonly SegmentedOption<T>[];
  readonly onChange: (value: T) => void;
  readonly hideLabel?: boolean;
}

export function Segmented<T extends string>({ label, value, options, onChange, hideLabel = false }: SegmentedProps<T>) {
  const id = useId();
  return (
    <div className="ed-segmented-field">
      <span id={id} className={hideLabel ? "ed-visually-hidden" : "ed-field__label"}>
        {label}
      </span>
      <div className="ed-segmented" role="radiogroup" aria-labelledby={id}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={option.value === value}
            disabled={option.disabled}
            title={option.hint}
            className="ed-segmented__option"
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
              event.preventDefault();
              const enabled = options.filter((candidate) => !candidate.disabled);
              const index = enabled.findIndex((candidate) => candidate.value === value);
              const step = event.key === "ArrowRight" ? 1 : -1;
              const next = enabled[(index + step + enabled.length) % enabled.length];
              if (!next) return;
              onChange(next.value);
              const group = event.currentTarget.parentElement;
              const target = group?.querySelector<HTMLButtonElement>(`[data-value="${CSS.escape(next.value)}"]`);
              target?.focus();
            }}
            data-value={option.value}
            tabIndex={option.value === value ? 0 : -1}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
