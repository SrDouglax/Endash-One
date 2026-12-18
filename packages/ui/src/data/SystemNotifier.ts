export interface SystemNotice {
  readonly id: string;
  readonly title: string;
  readonly body: string;
}

export interface SystemNotifier {
  show(notice: SystemNotice): void;
  dismiss(id: string): void;
  onActivate(listener: (id: string) => void): () => void;
}
