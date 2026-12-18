import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";

export interface Track {
  readonly y: number;
  readonly height: number;
  readonly instant: boolean;
}

function offsetWithin(element: HTMLElement, container: HTMLElement): number {
  let top = 0;
  let node: HTMLElement | null = element;
  while (node && node !== container) {
    top += node.offsetTop;
    const parent: Element | null = node.offsetParent;
    if (parent === container) return top;
    if (!(parent instanceof HTMLElement) || !container.contains(parent)) {
      return element.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
    }
    node = parent;
  }
  return top;
}

export function useTrack(container: RefObject<HTMLElement | null>, selector: string | null, moveKey: unknown, jumpKey: unknown = null): Track | null {
  const [track, setTrack] = useState<Track | null>(null);
  const lastJump = useRef(jumpKey);
  const placed = useRef(false);

  const measure = useCallback(
    (instant: boolean) => {
      const root = container.current;
      const target = root && selector ? root.querySelector<HTMLElement>(selector) : null;
      if (!root || !target) {
        placed.current = false;
        setTrack(null);
        return;
      }
      const next = { y: offsetWithin(target, root), height: target.offsetHeight, instant: instant || !placed.current };
      placed.current = true;
      setTrack((current) => (current && current.y === next.y && current.height === next.height && current.instant === next.instant ? current : next));
    },
    [container, selector],
  );

  useLayoutEffect(() => {
    const jumped = lastJump.current !== jumpKey;
    lastJump.current = jumpKey;
    measure(jumped);
  }, [measure, moveKey, jumpKey]);

  useLayoutEffect(() => {
    const root = container.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    let width = root.clientWidth;
    let height = root.clientHeight;
    const observer = new ResizeObserver(() => {
      if (root.clientWidth === width && root.clientHeight === height) return;
      width = root.clientWidth;
      height = root.clientHeight;
      measure(true);
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [container, measure]);

  return track;
}

export function trackStyle(track: Track, base: number) {
  return { height: base, transform: `translateY(${track.y}px) scaleY(${track.height / base})` };
}
