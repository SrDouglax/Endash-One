import { MessageCircleQuestionMark, Reply } from "lucide-react";
import { useLayoutEffect, useRef, type CSSProperties } from "react";
import { ACTION_STYLES } from "../../actions/actionCatalog";
import { useMotionSnapshot } from "../../runtime/context";
import { RopeAnimator, type PulseView } from "./RopeAnimator";

export interface RopeEdgeProps {
  readonly path: string;
  readonly pulses: readonly PulseView[];
  readonly className: string;
  readonly shape?: string;
  readonly draw?: "in" | "out";
  readonly drawDelay?: number;
  readonly leaving?: boolean;
  readonly badgeOffset?: number;
}

export function RopeEdge({ path, pulses, className, shape, draw, drawDelay, leaving, badgeOffset }: RopeEdgeProps) {
  const lineRef = useRef<SVGPathElement>(null);
  const measureRef = useRef<SVGPathElement>(null);
  const badgeRef = useRef<SVGGElement>(null);
  const animatorRef = useRef<RopeAnimator | null>(null);
  const { reduced } = useMotionSnapshot();
  const latest = pulses[pulses.length - 1];

  useLayoutEffect(() => {
    const line = lineRef.current;
    const measure = measureRef.current;
    if (!line || !measure) return;
    const animator = new RopeAnimator(line, measure, badgeOffset);
    animatorRef.current = animator;
    return () => {
      animator.dispose();
      animatorRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    animatorRef.current?.setGeometry(path);
  }, [path]);

  useLayoutEffect(() => {
    animatorRef.current?.setBadge(badgeRef.current);
  }, [latest?.kind, latest?.answer]);

  useLayoutEffect(() => {
    animatorRef.current?.play(pulses, reduced);
  }, [pulses, reduced]);

  const style = latest ? ACTION_STYLES[latest.kind] : null;
  const Icon = latest?.kind === "consult" ? (latest.answer ? Reply : MessageCircleQuestionMark) : style?.icon;

  return (
    <g
      className={className}
      data-shape={shape}
      data-draw={draw}
      data-leaving={leaving || undefined}
      style={drawDelay ? ({ "--ed-draw-delay": `${drawDelay}s` } as CSSProperties) : undefined}
    >
      <path ref={measureRef} d={path} className="ed-edge__measure" />
      <path ref={lineRef} d={path} className="ed-edge__line" pathLength={1} />
      {style && Icon ? (
        <g ref={badgeRef} className="ed-edge__badge" data-kind={style.kind} style={{ opacity: 0 }}>
          <circle r={9} style={{ fill: style.color }} />
          <Icon x={-5.5} y={-5.5} width={11} height={11} strokeWidth={2.6} className="ed-edge__badge-icon" aria-hidden="true" />
        </g>
      ) : null}
    </g>
  );
}
