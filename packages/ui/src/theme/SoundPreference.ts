import { Observable } from "../support/Observable";

export type SoundChoice = "on" | "off";

export class SoundPreference extends Observable {
  constructor(private choiceValue: SoundChoice = "on") {
    super();
  }

  readonly getSnapshot = (): SoundChoice => this.choiceValue;

  get enabled(): boolean {
    return this.choiceValue === "on";
  }

  setChoice(choice: SoundChoice): void {
    if (choice === this.choiceValue) return;
    this.choiceValue = choice;
    this.notify();
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
