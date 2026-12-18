export interface WindowFrameState {
  readonly maximized: boolean;
  readonly focused: boolean;
}

export interface WindowFrame {
  getSnapshot(): WindowFrameState;
  subscribe(listener: () => void): () => void;
  minimize(): void;
  toggleMaximize(): void;
  close(): void;
}
