import { AnimatePresence, motion, useReducedMotionConfig } from "motion/react";
import type { ReactNode } from "react";
import { EASE_IN_OUT } from "./presets";

export const COLLAPSE = {
  initial: { height: 0, opacity: 0 },
  animate: { height: "auto", opacity: 1, transition: { height: { duration: 0.32, ease: EASE_IN_OUT }, opacity: { duration: 0.2, delay: 0.1 } } },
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
  readonly children: ReactNode;
}

export function Collapse({ open, id, className, children }: CollapseProps) {
  const motionProps = useCollapse();
  return (
    <AnimatePresence initial={false}>
      {open ? (
        <motion.div key="collapse" id={id} className={["ed-collapse", className].filter(Boolean).join(" ")} {...motionProps}>
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
