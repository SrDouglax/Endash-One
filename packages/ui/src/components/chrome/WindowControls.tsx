import { Copy, Minus, Square, X, type LucideIcon } from "lucide-react";
import type { WindowFrame } from "../../data/WindowFrame";
import { useI18n, useWindowState } from "../../runtime/context";

export function WindowControls({ frame }: { readonly frame: WindowFrame }) {
  const { t } = useI18n();
  const { maximized } = useWindowState(frame);
  return (
    <div className="ed-window-controls" role="group" aria-label={t("window.controls")}>
      <ControlButton icon={Minus} label={t("window.minimize")} onClick={() => frame.minimize()} />
      <ControlButton
        icon={maximized ? Copy : Square}
        label={maximized ? t("window.restore") : t("window.maximize")}
        onClick={() => frame.toggleMaximize()}
      />
      <ControlButton icon={X} label={t("window.close")} tone="close" onClick={() => frame.close()} />
    </div>
  );
}

interface ControlButtonProps {
  readonly icon: LucideIcon;
  readonly label: string;
  readonly tone?: "close";
  readonly onClick: () => void;
}

function ControlButton({ icon: Icon, label, tone, onClick }: ControlButtonProps) {
  return (
    <button type="button" className="ed-window-controls__button" data-tone={tone} aria-label={label} title={label} onClick={onClick}>
      <Icon aria-hidden="true" />
    </button>
  );
}
