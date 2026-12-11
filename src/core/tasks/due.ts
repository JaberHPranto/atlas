import type { Tone } from "@/design";

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const TONES: Tone[] = ["aqua", "butter", "mint", "coral"];
const DAY_WORD = /^@(?<day>today|tomorrow)$/iu;
const META_WORD = /^[@!#]\S+$/u;

const pad = (n: number) => String(n).padStart(2, "0");

/** A local date as `YYYY-MM-DD`. */
export const isoDate = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

const shifted = (now: Date, days: number) => {
  const date = new Date(now);
  date.setDate(date.getDate() + days);
  return isoDate(date);
};

/**
 * Turns `@today` or `@tomorrow` among the trailing `#tag`, `!priority` and
 * `@date` words into `@YYYY-MM-DD`, so the saved line says the same thing
 * tomorrow. Anything else is left as typed.
 */
export function expandDue(text: string, now = new Date()): string {
  const words = text.trim().split(" ");
  for (let i = words.length - 1; i > 0; i -= 1) {
    const word = words[i] ?? "";
    if (!META_WORD.test(word)) {
      break;
    }
    const day = DAY_WORD.exec(word)?.groups?.day;
    if (day) {
      words[i] = `@${shifted(now, day.toLowerCase() === "today" ? 0 : 1)}`;
    }
  }
  return words.join(" ");
}

export type DueState = "overdue" | "today" | "later";

export function dueState(due: string, now = new Date()): DueState {
  const today = isoDate(now);
  if (due < today) {
    return "overdue";
  }
  return due === today ? "today" : "later";
}

/** "Today", "Tomorrow", or "Dec 18" (with the year when it isn't this one). */
export function dueLabel(due: string, now = new Date()): string {
  if (due === shifted(now, 0)) {
    return "Today";
  }
  if (due === shifted(now, 1)) {
    return "Tomorrow";
  }
  const [year, month, day] = due.split("-");
  const name = MONTHS[Number(month) - 1] ?? month;
  const base = `${name} ${Number(day)}`;
  return year === String(now.getFullYear()) ? base : `${base}, ${year}`;
}

/**
 * A project's colour: by its place in the (alphabetical) project list, so the
 * first four projects never share one, like subjects in the library.
 */
export function projectTone(path: string, allPaths: string[]): Tone {
  const index = Math.max(0, allPaths.indexOf(path));
  return TONES[index % TONES.length] ?? "aqua";
}
