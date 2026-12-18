import { motion } from "motion/react";
import { useId } from "react";
import { useMotionSnapshot } from "../../runtime/context";

const DASH = "M10 42 L18 30 L62 30 L54 42 Z";

export interface BrandLogoProps {
  readonly size?: number;
  readonly breathe?: boolean;
  readonly label?: string;
  readonly className?: string;
}

export function BrandLogo({ size = 20, breathe = false, label, className }: BrandLogoProps) {
  const maskId = useId();
  const { reduced } = useMotionSnapshot();
  const calm = breathe && !reduced;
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
            initial={false}
            animate={calm ? { scaleX: [1, 0.9, 1], opacity: [1, 0.82, 1] } : { scaleX: 1, opacity: 1 }}
            transition={calm ? { duration: 5.6, ease: "easeInOut", repeat: Infinity, repeatDelay: 1.2 } : { duration: 0.24, ease: "easeOut" }}
          />
        </mask>
      </defs>
      <circle cx="36" cy="36" r="36" fill="currentColor" mask={`url(#${maskId})`} />
    </svg>
  );
}
