export function scrollBounds(element: HTMLElement | null): { top: number; bottom: number } {
  let node = element?.parentElement ?? null;
  while (node) {
    const overflow = getComputedStyle(node).overflowY;
    if (overflow === "auto" || overflow === "scroll") {
      const rect = node.getBoundingClientRect();
      const floor = node.querySelector<HTMLElement>("[data-floor]");
      const limit = floor ? floor.getBoundingClientRect().top : rect.bottom;
      return { top: Math.max(0, rect.top), bottom: Math.min(window.innerHeight, rect.bottom, limit) };
    }
    node = node.parentElement;
  }
  return { top: 0, bottom: window.innerHeight };
}
