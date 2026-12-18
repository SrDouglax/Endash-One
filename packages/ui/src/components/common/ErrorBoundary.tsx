import { Bug } from "lucide-react";
import { Component, useState, type ErrorInfo, type ReactNode } from "react";
import { useI18n, useRuntime } from "../../runtime/context";
import { Button } from "./Button";
import { ReportForm } from "./ReportForm";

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
  readonly error: string | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { failed: false, resetKey: this.props.resetKey, error: null };

  static getDerivedStateFromError(error: unknown): Partial<ErrorBoundaryState> {
    return { failed: true, error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) };
  }

  static getDerivedStateFromProps(props: ErrorBoundaryProps, state: ErrorBoundaryState): Partial<ErrorBoundaryState> | null {
    if (Object.is(props.resetKey, state.resetKey)) return null;
    return { failed: false, resetKey: props.resetKey, error: null };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(error, info.componentStack);
  }

  private readonly retry = (): void => {
    this.setState({ failed: false, error: null });
  };

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return <ErrorFallback scope={this.props.scope ?? "region"} className={this.props.className} dismiss={this.props.dismiss} error={this.state.error} onRetry={this.retry} />;
  }
}

interface ErrorFallbackProps {
  readonly scope: ErrorScope;
  readonly className: string | undefined;
  readonly dismiss: ErrorBoundaryProps["dismiss"];
  readonly error: string | null;
  readonly onRetry: () => void;
}

function ErrorFallback({ scope, className, dismiss, error, onRetry }: ErrorFallbackProps) {
  const { t } = useI18n();
  const runtime = useRuntime();
  const [reporting, setReporting] = useState(false);
  const canReport = runtime.services.available;
  return (
    <div className={["ed-fallback", `ed-fallback--${scope}`, reporting ? "ed-fallback--reporting" : null, className].filter(Boolean).join(" ")} role="alert">
      <p className="ed-fallback__title">{t(scope === "app" ? "app.crash.appTitle" : scope === "step" ? "app.crash.stepTitle" : "app.crash.title")}</p>
      <p className="ed-fallback__detail">{t(scope === "step" ? "app.crash.stepDetail" : "app.crash.detail")}</p>
      <div className="ed-fallback__actions">
        <Button tone={scope === "app" && !reporting ? "primary" : "secondary"} onClick={onRetry}>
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
        {canReport && !reporting ? (
          <Button tone="ghost" icon={Bug} onClick={() => setReporting(true)}>
            {t("app.crash.report")}
          </Button>
        ) : null}
      </div>
      {reporting ? (
        <section className="ed-fallback__report" aria-labelledby="ed-fallback-report-title">
          <h3 id="ed-fallback-report-title" className="ed-fallback__report-title">
            {t("services.privacy.report")}
          </h3>
          <ReportForm
            deliverable={false}
            size="md"
            rows={3}
            initialDescription={error ? t("app.crash.reportDraft", { error }) : ""}
            onCancel={() => setReporting(false)}
          />
        </section>
      ) : null}
    </div>
  );
}
