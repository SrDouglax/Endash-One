export class PanelWidth {
  static readonly DEFAULT = 408;
  static readonly MIN = 320;
  static readonly MAX = 760;
  static readonly STEP = 16;
  private static readonly KEY = "endash.panelWidth";
  private static readonly CANVAS_ROOM = 360;

  static clamp(width: number, viewport: number): number {
    const max = Math.max(PanelWidth.MIN, Math.min(PanelWidth.MAX, viewport - PanelWidth.CANVAS_ROOM));
    return Math.round(Math.min(max, Math.max(PanelWidth.MIN, width)));
  }

  static load(): number {
    try {
      const stored = Number(globalThis.localStorage?.getItem(PanelWidth.KEY));
      return Number.isFinite(stored) && stored > 0 ? stored : PanelWidth.DEFAULT;
    } catch {
      return PanelWidth.DEFAULT;
    }
  }

  static save(width: number): void {
    try {
      if (width === PanelWidth.DEFAULT) globalThis.localStorage?.removeItem(PanelWidth.KEY);
      else globalThis.localStorage?.setItem(PanelWidth.KEY, String(width));
    } catch {
      return;
    }
  }
}
