import { AnimatePresence, motion, useReducedMotionConfig } from "motion/react";
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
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
  readonly reveal?: boolean;
  readonly children: ReactNode;
}

export function Collapse({ open, id, className, gap = 0, reveal = false, children }: CollapseProps) {
  const motionProps = useCollapse();
  const innerRef = useRef<HTMLDivElement>(null);
  const opening = useRef(false);
  const follow = () => {
    if (opening.current) innerRef.current?.scrollIntoView({ block: "nearest" });
  };
  const initiallyOpen = useRef(open);
  useEffect(() => {
    if (!reveal || !initiallyOpen.current) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => innerRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
    });
    return () => cancelAnimationFrame(frame);
  }, [reveal]);
  return (
    <AnimatePresence initial={false}>
      {open ? (
        <motion.div
          key="collapse"
          id={id}
          className={["ed-collapse", className].filter(Boolean).join(" ")}
          style={{ "--ed-collapse-gap": `${gap}px` } as CSSProperties}
          {...motionProps}
          onAnimationStart={(definition) => {
            opening.current = reveal && definition === motionProps.animate;
          }}
          onUpdate={follow}
          onAnimationComplete={() => {
            follow();
            opening.current = false;
          }}
        >
          <div ref={innerRef} className="ed-collapse__inner">
            {children}
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
