import { useEffect, useRef, type InputHTMLAttributes } from "react";

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  readonly indeterminate?: boolean;
}

export function Checkbox({ indeterminate = false, checked, className, ...rest }: CheckboxProps) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <span className={["ed-checkbox", className].filter(Boolean).join(" ")}>
      <input ref={ref} type="checkbox" className="ed-checkbox__input" checked={checked} {...rest} />
      <svg className="ed-checkbox__mark" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <path className="ed-checkbox__tick" d="M3.5 8.5 L6.5 11.5 L12.5 4.5" pathLength={1} />
        <path className="ed-checkbox__dash" d="M4 8 L12 8" />
      </svg>
    </span>
  );
}
