import { animate, motion, useMotionValue, useTransform, type AnimationPlaybackControls, type MotionValue } from "motion/react";
import { useEffect, type RefObject } from "react";
import { ACTION_STYLES, type ActionStyle } from "../../actions/actionCatalog";
import type { ActionKind } from "../../data/types";
import { useMotionSnapshot, useThemeSnapshot } from "../../runtime/context";

export interface PulseView {
  readonly id: string;
  readonly kind: ActionKind;
  readonly reverse: boolean;
}

interface ActionPulseProps {
  readonly pulse: PulseView;
  readonly path: string;
  readonly pathRef: RefObject<SVGPathElement | null>;
}

const MARKER = 9;

function usePointOnPath(progress: MotionValue<number>, pathRef: RefObject<SVGPathElement | null>, reverse: boolean) {
  const point = (value: number) => {
    const element = pathRef.current;
    if (!element) return { x: 0, y: 0 };
    const length = element.getTotalLength();
    const along = Math.max(0, Math.min(1, reverse ? 1 - value : value)) * length;
    return element.getPointAtLength(along);
  };
  const x = useTransform(progress, (value) => point(value).x);
  const y = useTransform(progress, (value) => point(value).y);
  return { x, y };
}

function MarkerShape({ style }: { readonly style: ActionStyle }) {
  const Icon = style.icon;
  const icon = <Icon x={-5} y={-5} width={10} height={10} strokeWidth={2.6} className="ed-pulse__icon" aria-hidden="true" />;
  switch (style.shape) {
    case "circle":
      return (
        <>
          <circle r={MARKER} className="ed-pulse__body" style={{ fill: style.color }} />
          {icon}
        </>
      );
    case "square":
      return (
        <>
          <rect x={-MARKER} y={-MARKER} width={MARKER * 2} height={MARKER * 2} rx={4} className="ed-pulse__body" style={{ fill: style.color }} />
          {icon}
        </>
      );
    case "diamond":
      return (
        <>
          <rect
            x={-7.5}
            y={-7.5}
            width={15}
            height={15}
            rx={3}
            transform="rotate(45)"
            className="ed-pulse__body"
            style={{ fill: style.color }}
          />
          {icon}
        </>
      );
    case "drop":
      return (
        <>
          <rect x={-12} y={-MARKER} width={24} height={MARKER * 2} rx={MARKER} className="ed-pulse__body" style={{ fill: style.color }} />
          {icon}
        </>
      );
    case "ring":
      return (
        <>
          <circle r={MARKER} className="ed-pulse__ring" style={{ stroke: style.color }} />
          <Icon x={-5} y={-5} width={10} height={10} strokeWidth={2.6} style={{ color: style.color }} aria-hidden="true" />
        </>
      );
  }
}

export function ActionPulse({ pulse, path, pathRef }: ActionPulseProps) {
  const style = ACTION_STYLES[pulse.kind];
  const { reduced } = useMotionSnapshot();
  const { tokens } = useThemeSnapshot();
  const progress = useMotionValue(0);
  const trailA = useMotionValue(0);
  const trailB = useMotionValue(0);
  const head = usePointOnPath(progress, pathRef, pulse.reverse);
  const echoA = usePointOnPath(trailA, pathRef, pulse.reverse);
  const echoB = usePointOnPath(trailB, pathRef, pulse.reverse);
  const durationS = style.durationMs / 1000;

  useEffect(() => {
    if (reduced) {
      progress.set(0.5);
      return;
    }
    const controls: AnimationPlaybackControls[] = [];
    if (pulse.kind === "askParent") {
      controls.push(
        animate(progress, [0, 0.5, 0.5, 1], { duration: durationS, times: [0, 0.4, 0.6, 1], ease: tokens.motion.easeInOut }),
      );
    } else if (pulse.kind === "createAgent" || pulse.kind === "returnResult") {
      controls.push(animate(progress, 1, { duration: durationS, ease: tokens.motion.easeOut }));
    } else {
      controls.push(animate(progress, 1, { duration: durationS, ease: tokens.motion.easeInOut }));
    }
    if (pulse.kind === "sendTask") {
      controls.push(animate(trailA, 1, { duration: durationS, delay: 0.06, ease: tokens.motion.easeInOut }));
      controls.push(animate(trailB, 1, { duration: durationS, delay: 0.12, ease: tokens.motion.easeInOut }));
    }
    return () => {
      for (const control of controls) control.stop();
    };
  }, [reduced, pulse.kind, durationS, progress, trailA, trailB, tokens]);

  const markerAnimation = (() => {
    if (reduced) return { opacity: [0, 1, 1, 0], scale: 1 };
    switch (pulse.kind) {
      case "createAgent":
        return { opacity: [0, 1, 1, 0], scale: [0.4, 1, 1, 1.6] };
      case "returnResult":
        return { opacity: [0, 1, 1, 0], scale: [0.8, 1, 1.35, 1] };
      case "askParent":
        return { opacity: [0, 1, 1, 1, 0], scale: [0.8, 1, 1.25, 1, 1] };
      case "consult":
        return { opacity: [0, 1, 1, 0], scale: 1, rotate: [0, 180] };
      case "sendTask":
        return { opacity: [0, 1, 1, 0], scale: 1 };
    }
  })();

  const total = durationS + 0.3;

  return (
    <g className="ed-pulse" data-kind={pulse.kind}>
      <motion.path
        d={path}
        className="ed-pulse__trace"
        style={{ stroke: style.color }}
        initial={{ opacity: 0 }}
        animate={{ opacity: [0, 0.9, 0.9, 0] }}
        transition={{ duration: total, times: [0, 0.15, 0.75, 1], ease: tokens.motion.easeInOut }}
      />
      {pulse.kind === "sendTask" && !reduced ? (
        <>
          <motion.g style={{ x: echoB.x, y: echoB.y }} initial={{ opacity: 0 }} animate={{ opacity: [0, 0.18, 0.18, 0] }} transition={{ duration: total }}>
            <rect x={-6} y={-6} width={12} height={12} rx={3} style={{ fill: style.color }} />
          </motion.g>
          <motion.g style={{ x: echoA.x, y: echoA.y }} initial={{ opacity: 0 }} animate={{ opacity: [0, 0.36, 0.36, 0] }} transition={{ duration: total }}>
            <rect x={-7} y={-7} width={14} height={14} rx={3} style={{ fill: style.color }} />
          </motion.g>
        </>
      ) : null}
      <motion.g style={{ x: head.x, y: head.y, willChange: "transform, opacity" }}>
        <motion.g
          initial={{ opacity: 0 }}
          animate={markerAnimation}
          transition={{ duration: total, ease: tokens.motion.easeOut }}
        >
          <MarkerShape style={style} />
        </motion.g>
      </motion.g>
    </g>
  );
}
