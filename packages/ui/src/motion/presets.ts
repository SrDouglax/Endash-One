import type { Transition, Variants } from "motion/react";

export const EASE_OUT = [0.22, 1, 0.36, 1] as const;
export const EASE_IN = [0.55, 0, 1, 0.45] as const;
export const EASE_IN_OUT = [0.65, 0, 0.35, 1] as const;

export const SNAP: Transition = { type: "spring", stiffness: 520, damping: 42, mass: 0.8 };
export const SETTLE: Transition = { type: "spring", stiffness: 380, damping: 28, mass: 0.9 };
export const POP: Transition = { duration: 0.32, ease: [0.34, 1.56, 0.64, 1] };

export const ENTER: Transition = { duration: 0.3, ease: EASE_OUT };
export const LEAVE: Transition = { duration: 0.16, ease: EASE_IN };
export const MICRO: Transition = { duration: 0.16, ease: EASE_OUT };
export const FOLD: Transition = { duration: 0.16, ease: [0.2, 0, 0.4, 1] };

export const rise: Variants = {
  hidden: { opacity: 0, y: 10 },
  shown: { opacity: 1, y: 0, transition: ENTER },
};

export const popover: Variants = {
  hidden: { opacity: 0, y: -4, scale: 0.98 },
  shown: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.18, ease: EASE_OUT } },
  gone: { opacity: 0, y: -4, scale: 0.98, transition: { duration: 0.12, ease: EASE_IN } },
};

export function stagger(gap: number, delay = 0): Variants {
  return {
    hidden: {},
    shown: { transition: { staggerChildren: gap, delayChildren: delay } },
  };
}
