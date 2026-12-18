import { Observable } from "../../support/Observable";
import type { WindowFrame, WindowFrameState } from "../WindowFrame";

export class MockWindowFrame extends Observable implements WindowFrame {
  private state: WindowFrameState = { maximized: false, focused: true };

  readonly getSnapshot = (): WindowFrameState => this.state;

  minimize(): void {
    this.update({ focused: false });
  }

  toggleMaximize(): void {
    this.update({ maximized: !this.state.maximized, focused: true });
  }

  close(): void {
    this.update({ focused: false });
  }

  private update(change: Partial<WindowFrameState>): void {
    this.state = { ...this.state, ...change };
    this.notify();
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
