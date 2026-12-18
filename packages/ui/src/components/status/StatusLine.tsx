import { animate, type AnimationPlaybackControls } from "motion";
import { useEffect, useRef } from "react";
import type { AgentState } from "../../data/types";
import { useMotionSnapshot, useThemeSnapshot } from "../../runtime/context";
import { IDLE_POSE, statusPhase } from "./statusChoreography";

export interface StatusLineProps {
  readonly state: AgentState;
  readonly size?: "sm" | "md" | "lg";
}

export function StatusLine({ state, size = "md" }: StatusLineProps) {
  const barRef = useRef<HTMLSpanElement>(null);
  const echoRef = useRef<HTMLSpanElement>(null);
  const { reduced } = useMotionSnapshot();
  const { tokens } = useThemeSnapshot();

  useEffect(() => {
    const bar = barRef.current;
    const echo = echoRef.current;
    if (!bar || !echo) return;
    const phase = statusPhase(state, reduced);
    const running: AnimationPlaybackControls[] = [];
    let cancelled = false;
    const settle = tokens.motion.durationMicro / 1000;

    bar.style.willChange = "transform, opacity";
    const toIdle = animate(bar, IDLE_POSE, { duration: settle, ease: tokens.motion.easeOut });
    running.push(toIdle, animate(echo, { opacity: 0, y: 0 }, { duration: settle }));

    void toIdle.finished.then(() => {
      if (cancelled) return;
      if (!phase) {
        bar.style.willChange = "";
        return;
      }
      bar.style.transformOrigin = phase.origin;
      echo.style.transformOrigin = phase.origin;
      const transition = {
        duration: phase.durationS,
        ease: tokens.motion.easeInOut,
        repeat: phase.repeat ? Infinity : 0,
        ...(phase.times ? { times: [...phase.times] } : {}),
      };
      const main = animate(bar, phase.bar, transition);
      running.push(main);
      if (phase.echo) running.push(animate(echo, phase.echo, transition));
      if (!phase.repeat) {
        void main.finished.then(() => {
          if (!cancelled) bar.style.willChange = "";
        });
      }
    });

    return () => {
      cancelled = true;
      for (const controls of running) controls.stop();
    };
  }, [state, reduced, tokens]);

  return (
    <span className={`ed-status ed-status--${size}`} data-state={state} aria-hidden="true">
      <span ref={echoRef} className="ed-status__echo" />
      <span ref={barRef} className="ed-status__bar" />
    </span>
  );
}
