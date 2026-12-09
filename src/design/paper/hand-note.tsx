import type { ReactNode } from "react";

/** A short handwritten margin note. Guideline: at most two per screen, never body text. */
export function HandNote({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`font-hand text-muted text-xl font-bold ${className ?? ""}`}
    >
      {children}
    </span>
  );
}
