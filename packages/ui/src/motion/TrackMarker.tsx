import { useLayoutEffect, useRef, type HTMLAttributes } from "react";
import { useReducedMotionConfig } from "motion/react";
import { trackStyle, type Track } from "./useTrack";

interface TrackMarkerProps extends HTMLAttributes<HTMLSpanElement> {
  readonly track: Track;
  readonly base: number;
  readonly duration?: number;
  readonly appear?: number;
  readonly appearFrom?: number;
}

const EASING = "cubic-bezier(0.22, 1, 0.36, 1)";

export function play(element: HTMLElement, keyframes: Keyframe[], options: KeyframeAnimationOptions): Animation {
  const animation = element.animate(keyframes, options);
  animation.startTime = performance.now();
  return animation;
}

export function TrackMarker({ track, base, duration = 280, appear, appearFrom = 0, style, ...rest }: TrackMarkerProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const previous = useRef<Track | null>(null);
  const reduced = useReducedMotionConfig();
  const target = trackStyle(track, base);

  useLayoutEffect(() => {
    const element = ref.current;
    const from = previous.current;
    previous.current = track;
    if (!element) return;
    if (!from) {
      if (appear !== undefined) play(element, [{ opacity: appearFrom }, { opacity: 1 }], { duration: 220, delay: appear, easing: EASING, fill: "backwards" });
      return;
    }
    if (track.instant || reduced) return;
    if (from.y === track.y && from.height === track.height) return;
    const running = element.getAnimations().find((animation) => animation.id === "track");
    const origin = running ? getComputedStyle(element).transform : trackStyle(from, base).transform;
    running?.cancel();
    play(element, [{ transform: origin }, { transform: target.transform }], { duration, easing: EASING, id: "track" });
  }, [track, base, duration, appear, appearFrom, reduced, target.transform]);

  return <span ref={ref} style={{ ...style, ...target }} aria-hidden="true" {...rest} />;
}
