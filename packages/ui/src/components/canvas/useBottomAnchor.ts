import { useLayoutEffect, useRef } from "react";

export function useBottomAnchor<T extends HTMLElement>(positionY: number) {
  const ref = useRef<T>(null);
  const bottom = useRef<number | null>(null);
  const position = useRef(positionY);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    position.current = positionY;
    bottom.current = positionY + element.offsetHeight;
    element.style.translate = "";
  }, [positionY]);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (bottom.current === null) return;
      const offset = bottom.current - (position.current + element.offsetHeight);
      element.style.translate = Math.abs(offset) < 0.5 ? "" : `0 ${offset}px`;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return ref;
}
