import type { ClassValue } from "clsx";
import clsx from "clsx";

/** Joins class names; a thin alias so components don't import clsx directly. */
export const cx = (...values: ClassValue[]) => clsx(values);
