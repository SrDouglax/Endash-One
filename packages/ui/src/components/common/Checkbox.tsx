import { motion } from "motion/react";
import { useEffect, useRef, type InputHTMLAttributes } from "react";
import { EASE_IN, EASE_OUT } from "../../motion/presets";
import { useMotionSnapshot } from "../../runtime/context";

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  readonly indeterminate?: boolean;
}

export function Checkbox({ indeterminate = false, checked, className, ...rest }: CheckboxProps) {
  const ref = useRef<HTMLInputElement>(null);
  const { reduced } = useMotionSnapshot();
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  const ticked = Boolean(checked) && !indeterminate;
  const draw = reduced ? { duration: 0 } : { duration: 0.24, ease: EASE_OUT, delay: 0.04 };
  return (
    <span className={["ed-checkbox", className].filter(Boolean).join(" ")}>
      <input ref={ref} type="checkbox" className="ed-checkbox__input" checked={checked} {...rest} />
      <svg className="ed-checkbox__mark" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <motion.path
          d="M3.5 8.5 L6.5 11.5 L12.5 4.5"
          initial={false}
          animate={{ pathLength: ticked ? 1 : 0, opacity: ticked ? 1 : 0 }}
          transition={ticked ? { pathLength: draw, opacity: { duration: 0.06 } } : { duration: 0.12, ease: EASE_IN }}
        />
        <motion.path
          d="M4 8 L12 8"
          initial={false}
          animate={{ scaleX: indeterminate ? 1 : 0, opacity: indeterminate ? 1 : 0 }}
          transition={{ duration: 0.18, ease: EASE_OUT }}
        />
      </svg>
    </span>
  );
}
