import type { ReactNode } from "react";
import { cx } from "../cx";

export type Tone = "aqua" | "mint" | "butter" | "coral";

const SOFT: Record<Tone, string> = {
  aqua: "bg-(--soft-aqua) text-(--on-soft-aqua)",
  mint: "bg-(--soft-mint) text-(--on-soft-mint)",
  butter: "bg-(--soft-butter) text-(--on-soft-butter)",
  coral: "bg-(--soft-coral) text-(--on-soft-coral)",
};

export function Pill({
  tone = "aqua",
  children,
}: {
  tone?: Tone;
  children: ReactNode;
}) {
  return (
    <span
      className={cx(
        "inline-flex h-6.5 items-center gap-1.5 rounded-full px-2.75 font-semibold text-xs",
        SOFT[tone]
      )}
    >
      {children}
    </span>
  );
}

/** A coloured dot that marks a subject or note type. */
export function Dot({ tone, size = 8 }: { tone: Tone; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block shrink-0 rounded-full"
      style={{ width: size, height: size, background: `var(--${tone})` }}
    />
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="border-line-strong bg-raised text-muted inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-md border border-b-2 px-1.5 font-mono text-[10.5px] font-medium whitespace-nowrap">
      {children}
    </kbd>
  );
}
