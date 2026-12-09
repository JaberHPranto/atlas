import type { HTMLAttributes } from "react";
import type { Tone } from "../components/pill";
import { cx } from "../cx";

interface IndexCardProps extends HTMLAttributes<HTMLDivElement> {
  tone: Tone;
}

/** Cream index card with a coloured top edge and faint blue rules. Always ink text. */
export function IndexCard({ tone, className, style, ...rest }: IndexCardProps) {
  return (
    <div
      className={cx(
        "relative rounded-[12px] text-ink shadow-[0_8px_20px_rgb(0_0_0/0.3)]",
        className
      )}
      style={{
        backgroundColor: "var(--cream)",
        backgroundImage: `linear-gradient(var(--${tone}), var(--${tone})), repeating-linear-gradient(to bottom, transparent 0, transparent 21px, rgb(84 140 196 / 0.18) 21px, rgb(84 140 196 / 0.18) 22px)`,
        backgroundSize: "100% 4px, 100% 100%",
        backgroundRepeat: "no-repeat, repeat",
        backgroundPosition: "0 0, 0 44px",
        ...style,
      }}
      {...rest}
    />
  );
}
