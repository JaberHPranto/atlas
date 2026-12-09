import type { ReactNode } from "react";

interface StickyNoteProps {
  children: ReactNode;
  rotate?: number;
  title: string;
  width?: number;
}

/**
 * Soft-butter sticky note with tape and a handwritten title.
 * Guideline: at most one per screen.
 */
export function StickyNote({
  title,
  children,
  rotate = 1.5,
  width = 220,
}: StickyNoteProps) {
  return (
    <aside
      className="bg-sticky text-ink relative rounded-[4px_4px_4px_14px] px-4 pt-4 pb-4.5 shadow-[0_10px_24px_rgb(0_0_0/0.35)]"
      style={{ width, transform: `rotate(${rotate}deg)` }}
    >
      <span
        aria-hidden="true"
        className="absolute -top-2.5 left-1/2 h-5 w-16 -translate-x-1/2 rotate-2 rounded-[2px] bg-[rgb(248_225_146/0.42)]"
      />
      <div className="font-hand text-xl leading-none font-bold">{title}</div>
      <div className="mt-1.5 text-[13px] leading-[19px] font-medium">
        {children}
      </div>
    </aside>
  );
}
