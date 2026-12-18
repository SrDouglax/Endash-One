import { Plug } from "lucide-react";
import type { CSSProperties } from "react";
import type { BrandMark } from "./brandMarks";

export interface BrandIconProps {
  readonly mark: BrandMark;
  readonly size?: number;
  readonly decorative?: boolean;
}

export function BrandIcon({ mark, size = 16, decorative = true }: BrandIconProps) {
  const label = decorative ? undefined : mark.name;
  if (mark.generic) {
    return (
      <Plug
        className="ed-brand ed-brand--generic"
        width={size}
        height={size}
        role={decorative ? undefined : "img"}
        aria-label={label}
        aria-hidden={decorative || undefined}
      />
    );
  }
  if (!mark.src) {
    return (
      <span
        className="ed-brand ed-brand--placeholder"
        data-placeholder={`missing-official-mark-${mark.name.toLowerCase()}`}
        style={{ width: size, height: size }}
        role={decorative ? undefined : "img"}
        aria-label={label}
        aria-hidden={decorative || undefined}
      />
    );
  }
  const optical: CSSProperties | undefined = mark.optical ? { transform: `scale(${mark.optical})` } : undefined;
  if (mark.monochrome) {
    const style: CSSProperties = {
      ...optical,
      width: size,
      height: size,
      maskImage: `url("${mark.src}")`,
      WebkitMaskImage: `url("${mark.src}")`,
    };
    return (
      <span
        className="ed-brand ed-brand--mono"
        style={style}
        role={decorative ? undefined : "img"}
        aria-label={label}
        aria-hidden={decorative || undefined}
      />
    );
  }
  return (
    <img
      className="ed-brand"
      src={mark.src}
      width={size}
      height={size}
      alt={decorative ? "" : mark.name}
      style={optical}
      draggable={false}
    />
  );
}
