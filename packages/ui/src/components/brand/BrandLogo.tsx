import { motion } from "motion/react";
import { useId } from "react";
import { EASE_OUT } from "../../motion/presets";
import { useMotionSnapshot } from "../../runtime/context";

const DASH = "M10 42 L18 30 L62 30 L54 42 Z";
const AWAY = "M-62 42 L-54 30 L-10 30 L-18 42 Z";

export interface BrandLogoProps {
  readonly size?: number;
  readonly breathe?: boolean;
  readonly label?: string;
  readonly className?: string;
  readonly intro?: number;
}

export function BrandLogo({ size = 20, breathe = false, label, className, intro }: BrandLogoProps) {
  const maskId = useId();
  const { reduced } = useMotionSnapshot();
  const calm = breathe && !reduced;
  const entering = intro !== undefined && !reduced;
  const rest = intro === undefined ? 0 : intro + 1.4;
  return (
    <svg
      className={["ed-logo", className].filter(Boolean).join(" ")}
      viewBox="0 0 72 72"
      width={size}
      height={size}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      <defs>
        <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="72" height="72">
          <rect width="72" height="72" fill="white" />
          <motion.path
            d={DASH}
            fill="black"
            className="ed-logo__dash"
            initial={entering ? { d: AWAY } : false}
            animate={calm ? { d: DASH, scaleX: [1, 0.9, 1], opacity: [1, 0.82, 1] } : { d: DASH, scaleX: 1, opacity: 1 }}
            transition={{
              d: { delay: intro ?? 0, duration: 0.7, ease: EASE_OUT },
              default: calm ? { duration: 5.6, ease: "easeInOut", repeat: Infinity, repeatDelay: 1.2, delay: rest } : { duration: 0.24, ease: "easeOut" },
            }}
          />
        </mask>
      </defs>
      <circle cx="36" cy="36" r="36" fill="currentColor" mask={`url(#${maskId})`} />
    </svg>
  );
}
