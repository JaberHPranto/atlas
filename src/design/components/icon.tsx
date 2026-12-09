import type { IconSvgElement } from "@hugeicons/react";
import { HugeiconsIcon } from "@hugeicons/react";

interface IconProps {
  className?: string;
  icon: IconSvgElement;
  size?: number;
}

/** Hugeicons at the house stroke width. Decorative by default. */
export function Icon({ icon, size = 16, className }: IconProps) {
  return (
    <HugeiconsIcon
      aria-hidden="true"
      className={className}
      icon={icon}
      size={size}
      strokeWidth={1.6}
    />
  );
}
