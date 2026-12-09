import type { CSSProperties } from "react";

interface PaperclipProps {
  className?: string;
  /** Tilt in degrees; the guideline range is about ±6–10°. */
  rotate?: number;
  style?: CSSProperties;
}

/**
 * A paperclip that holds a card or frame. Position it absolutely on the edge of
 * the thing it clips (it pokes above the top edge by design).
 * Paper detail: use only where something is "attached" (video, snapshot, selection).
 */
export function Paperclip({ rotate = -8, className, style }: PaperclipProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height="54"
      style={{
        transform: `rotate(${rotate}deg)`,
        filter: "drop-shadow(0 2px 2px rgb(0 0 0 / 0.35))",
        ...style,
      }}
      viewBox="0 0 22 54"
      width="22"
    >
      <path
        d="M7 40V10a4 4 0 0 1 8 0v34a7 7 0 0 1-14 0V12"
        stroke="var(--clip)"
        strokeLinecap="round"
        strokeWidth="2.2"
      />
    </svg>
  );
}
