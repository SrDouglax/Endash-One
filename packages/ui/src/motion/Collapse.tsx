import { AnimatePresence, motion, useReducedMotionConfig } from "motion/react";
import type { CSSProperties, ReactNode } from "react";
import { EASE_IN_OUT } from "./presets";

const EASE_OUT_SOFT = [0.25, 0.1, 0.25, 1] as const;

export const COLLAPSE = {
  initial: { height: 0, opacity: 0 },
  animate: { height: "auto", opacity: 1, transition: { height: { duration: 0.32, ease: EASE_OUT_SOFT }, opacity: { duration: 0.2, delay: 0.14 } } },
  exit: { height: 0, opacity: 0, transition: { height: { duration: 0.32, ease: EASE_IN_OUT }, opacity: { duration: 0.2, ease: EASE_IN_OUT } } },
} as const;

const FADE = {
  initial: { height: "auto", opacity: 0 },
  animate: { height: "auto", opacity: 1, transition: { opacity: { duration: 0.16 } } },
  exit: { height: 0, opacity: 0, transition: { opacity: { duration: 0.12 }, height: { duration: 0, delay: 0.12 } } },
} as const;

export function useCollapse(): typeof COLLAPSE | typeof FADE {
  return useReducedMotionConfig() ? FADE : COLLAPSE;
}

export interface CollapseProps {
  readonly open: boolean;
  readonly id?: string;
  readonly className?: string;
  readonly gap?: number;
  readonly children: ReactNode;
}

export function Collapse({ open, id, className, gap = 0, children }: CollapseProps) {
  const motionProps = useCollapse();
  return (
    <AnimatePresence initial={false}>
      {open ? (
        <motion.div
          key="collapse"
          id={id}
          className={["ed-collapse", className].filter(Boolean).join(" ")}
          style={{ "--ed-collapse-gap": `${gap}px` } as CSSProperties}
          {...motionProps}
        >
          <div className="ed-collapse__inner">{children}</div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
