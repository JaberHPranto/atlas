import type { HTMLAttributes } from "react";
import { cx } from "../cx";

/** A floating surface on the window: the building block of every screen. */
export function Panel({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cx(
        "rounded-[18px] border border-line bg-panel shadow-[var(--highlight)]",
        className
      )}
      {...rest}
    />
  );
}
