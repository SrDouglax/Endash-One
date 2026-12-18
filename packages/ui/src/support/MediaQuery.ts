export interface MediaQuerySource {
  matches(): boolean;
  watch(onChange: () => void): () => void;
}

export class BrowserMediaQuery implements MediaQuerySource {
  private readonly list: MediaQueryList | null;

  constructor(query: string) {
    this.list = typeof window !== "undefined" && "matchMedia" in window ? window.matchMedia(query) : null;
  }

  matches(): boolean {
    return this.list?.matches ?? false;
  }

  watch(onChange: () => void): () => void {
    const list = this.list;
    if (!list) return () => undefined;
    list.addEventListener("change", onChange);
    return () => list.removeEventListener("change", onChange);
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
