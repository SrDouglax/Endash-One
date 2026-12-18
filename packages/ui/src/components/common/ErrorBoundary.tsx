import { Component, type ErrorInfo, type ReactNode } from "react";
import { useI18n } from "../../runtime/context";
import { Button } from "./Button";

export type ErrorScope = "app" | "region" | "step";

export interface ErrorBoundaryProps {
  readonly scope?: ErrorScope;
  readonly resetKey?: unknown;
  readonly className?: string;
  readonly dismiss?: { readonly label: string; readonly onDismiss: () => void };
  readonly children: ReactNode;
}

interface ErrorBoundaryState {
  readonly failed: boolean;
  readonly resetKey: unknown;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { failed: false, resetKey: this.props.resetKey };

  static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return { failed: true };
  }

  static getDerivedStateFromProps(props: ErrorBoundaryProps, state: ErrorBoundaryState): Partial<ErrorBoundaryState> | null {
    if (Object.is(props.resetKey, state.resetKey)) return null;
    return { failed: false, resetKey: props.resetKey };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(error, info.componentStack);
  }

  private readonly retry = (): void => {
    this.setState({ failed: false });
  };

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return <ErrorFallback scope={this.props.scope ?? "region"} className={this.props.className} dismiss={this.props.dismiss} onRetry={this.retry} />;
  }
}

interface ErrorFallbackProps {
  readonly scope: ErrorScope;
  readonly className: string | undefined;
  readonly dismiss: ErrorBoundaryProps["dismiss"];
  readonly onRetry: () => void;
}

function ErrorFallback({ scope, className, dismiss, onRetry }: ErrorFallbackProps) {
  const { t } = useI18n();
  return (
    <div className={["ed-fallback", `ed-fallback--${scope}`, className].filter(Boolean).join(" ")} role="alert">
      <p className="ed-fallback__title">{t(scope === "app" ? "app.crash.appTitle" : scope === "step" ? "app.crash.stepTitle" : "app.crash.title")}</p>
      <p className="ed-fallback__detail">{t(scope === "step" ? "app.crash.stepDetail" : "app.crash.detail")}</p>
      <div className="ed-fallback__actions">
        <Button tone={scope === "app" ? "primary" : "secondary"} onClick={onRetry}>
          {t("app.retry")}
        </Button>
        {dismiss ? (
          <Button tone="ghost" onClick={dismiss.onDismiss}>
            {dismiss.label}
          </Button>
        ) : null}
        {scope === "app" ? (
          <Button tone="ghost" onClick={() => window.location.reload()}>
            {t("app.crash.reload")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
