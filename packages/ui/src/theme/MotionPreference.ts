import { BrowserMediaQuery, type MediaQuerySource } from "../support/MediaQuery";
import { Observable } from "../support/Observable";

export type MotionChoice = "system" | "reduced" | "full";

export interface MotionSnapshot {
  readonly choice: MotionChoice;
  readonly reduced: boolean;
}

export class MotionPreference extends Observable {
  private snapshotValue: MotionSnapshot;
  private stopWatching: (() => void) | null = null;

  constructor(
    private choiceValue: MotionChoice = "system",
    private readonly systemReduced: MediaQuerySource = new BrowserMediaQuery("(prefers-reduced-motion: reduce)"),
  ) {
    super();
    this.snapshotValue = this.resolve();
  }

  readonly getSnapshot = (): MotionSnapshot => this.snapshotValue;

  get reduced(): boolean {
    return this.snapshotValue.reduced;
  }

  attach(target: HTMLElement): () => void {
    this.stopWatching = this.systemReduced.watch(() => this.refresh(target));
    this.write(target);
    const unsubscribe = this.subscribe(() => this.write(target));
    return () => {
      unsubscribe();
      this.stopWatching?.();
      this.stopWatching = null;
    };
  }

  setChoice(choice: MotionChoice): void {
    if (choice === this.choiceValue) return;
    this.choiceValue = choice;
    this.snapshotValue = this.resolve();
    this.notify();
  }

  private refresh(target: HTMLElement): void {
    this.snapshotValue = this.resolve();
    this.write(target);
    this.notify();
  }

  private resolve(): MotionSnapshot {
    const reduced = this.choiceValue === "reduced" || (this.choiceValue === "system" && this.systemReduced.matches());
    return { choice: this.choiceValue, reduced };
  }

  private write(target: HTMLElement): void {
    target.dataset.motion = this.snapshotValue.reduced ? "reduced" : "full";
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
