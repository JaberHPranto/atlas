import type { IconSvgElement } from "@hugeicons/react";
import type { ButtonHTMLAttributes } from "react";
import { cx } from "../cx";
import { Icon } from "./icon";

type Tone = "butter" | "aqua" | "mint" | "coral";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: IconSvgElement;
  size?: "sm" | "md";
  tone?: Tone;
  /** `solid` is a brand-colour pill; `ghost` is an outlined pill. */
  variant?: "solid" | "ghost";
}

const TONES: Record<Tone, string> = {
  butter: "bg-butter",
  aqua: "bg-aqua",
  mint: "bg-mint",
  coral: "bg-coral",
};

export function Button({
  variant = "solid",
  tone = "butter",
  icon,
  size = "md",
  className,
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-[background,transform,opacity] duration-(--dur) ease-atlas active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45",
        size === "md" ? "h-9 px-4 text-[13px]" : "h-8 px-3 text-xs",
        variant === "solid"
          ? cx(TONES[tone], "text-ink hover:brightness-105")
          : "border border-line-strong bg-transparent text-text hover:bg-hover",
        className
      )}
      type={type}
      {...rest}
    >
      {icon ? <Icon icon={icon} size={15} /> : null}
      {children}
    </button>
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: IconSvgElement;
  label: string;
}

export function IconButton({
  icon,
  label,
  className,
  type = "button",
  ...rest
}: IconButtonProps) {
  return (
    <button
      aria-label={label}
      className={cx(
        "inline-grid size-9 place-items-center rounded-full text-muted transition-colors duration-(--dur) hover:bg-hover hover:text-text",
        className
      )}
      title={label}
      type={type}
      {...rest}
    >
      <Icon icon={icon} size={18} />
    </button>
  );
}
