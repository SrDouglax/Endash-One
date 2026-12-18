import type { LucideIcon } from "lucide-react";
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly tone?: "primary" | "secondary" | "ghost" | "danger";
  readonly size?: "sm" | "md";
  readonly icon?: LucideIcon;
  readonly busy?: boolean;
  readonly children?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { tone = "secondary", size = "md", icon: Icon, busy = false, className, children, disabled, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={["ed-button", `ed-button--${tone}`, `ed-button--${size}`, className].filter(Boolean).join(" ")}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...rest}
    >
      {Icon ? <Icon className="ed-button__icon" aria-hidden="true" /> : null}
      {children ? <span className="ed-button__label">{children}</span> : null}
    </button>
  );
});

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  readonly icon: LucideIcon;
  readonly label: string;
  readonly tone?: "ghost" | "secondary" | "danger" | "primary";
  readonly size?: "sm" | "md";
  readonly tooltipSide?: "top" | "bottom" | "left" | "right";
  readonly badge?: number;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon: Icon, label, tone = "ghost", size = "md", tooltipSide = "bottom", badge, className, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      data-tooltip={label}
      data-tooltip-side={tooltipSide}
      className={["ed-icon-button", `ed-button--${tone}`, `ed-icon-button--${size}`, className].filter(Boolean).join(" ")}
      {...rest}
    >
      <Icon aria-hidden="true" />
      {badge ? <span className="ed-icon-button__badge">{badge}</span> : null}
    </button>
  );
});
