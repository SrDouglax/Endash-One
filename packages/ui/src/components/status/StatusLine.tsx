import { useEffect, useRef } from "react";
import type { AgentState } from "../../data/types";
import { useMotionSnapshot } from "../../runtime/context";
import { StatusLineAnimator } from "./StatusLineAnimator";
import { LINE } from "./statusShapes";

export interface StatusLineProps {
  readonly state: AgentState;
  readonly size?: "sm" | "md" | "lg";
}

const IDLE_PATH = `M${LINE.left} ${LINE.middle} L${LINE.right} ${LINE.middle}`;

export function StatusLine({ state, size = "md" }: StatusLineProps) {
  const pathRef = useRef<SVGPathElement>(null);
  const animatorRef = useRef<StatusLineAnimator | null>(null);
  const { reduced } = useMotionSnapshot();

  useEffect(() => {
    const path = pathRef.current;
    if (!path) return;
    const animator = new StatusLineAnimator(path);
    animatorRef.current = animator;
    return () => {
      animator.dispose();
      animatorRef.current = null;
    };
  }, []);

  useEffect(() => {
    animatorRef.current?.show(state, reduced);
  }, [state, reduced]);

  return (
    <svg className={`ed-status ed-status--${size}`} data-state={state} viewBox="0 0 24 12" aria-hidden="true" focusable="false">
      <path ref={pathRef} className="ed-status__path" d={IDLE_PATH} />
    </svg>
  );
}
