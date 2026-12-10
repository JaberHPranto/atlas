import { parseTime } from "@/core/video/youtube";

/**
 * How an image sits in a note. "small": a thumbnail on the left, with the
 * paragraph after it alongside; "full": the page's width.
 *
 * Markdown has no layout, so a choice that differs from the default is kept
 * in the image's title: `![0:24](frame.png "full width")`. Other apps show
 * that as a tooltip and the picture as usual.
 */
export type ImageLayout = "small" | "full";

const TITLES: Record<ImageLayout, string> = {
  small: "small",
  full: "full width",
};

/** A video capture's alt text: its time, then an optional caption. */
export interface CaptureAlt {
  caption: string;
  seconds: number;
  /** The time as written, e.g. "3:00". */
  time: string;
}

const CAPTION_SEPARATOR = " · ";
const CAPTURE_ALT = /^(?<time>\S+)(?:\s+·\s*(?<caption>.*))?$/u;

/**
 * Reads a capture's alt text: `3:00` or `3:00 · Feedback page`. Null for any
 * other picture. Keeping the caption in the alt text means it shows in other
 * Markdown apps too.
 */
export function readCaptureAlt(alt: string | null): CaptureAlt | null {
  const groups = CAPTURE_ALT.exec(alt?.trim() ?? "")?.groups;
  const seconds = groups?.time ? parseTime(groups.time) : null;
  if (!groups?.time || seconds === null) {
    return null;
  }
  return { time: groups.time, seconds, caption: groups.caption?.trim() ?? "" };
}

/** The alt text for a capture at `time` with `caption` (none when blank). */
export function captureAlt(time: string, caption: string): string {
  const clean = caption.replaceAll(/\s+/gu, " ").trim();
  return clean ? `${time}${CAPTION_SEPARATOR}${clean}` : time;
}

/** Captures default to small; other pictures to full. */
const defaultLayout = (alt: string | null): ImageLayout =>
  readCaptureAlt(alt) ? "small" : "full";

export function imageLayout(
  alt: string | null,
  title: string | null
): ImageLayout {
  if (title === TITLES.full) {
    return "full";
  }
  if (title === TITLES.small) {
    return "small";
  }
  return defaultLayout(alt);
}

/** The title to store for `layout`: none when it's the default. */
export function titleForLayout(
  layout: ImageLayout,
  alt: string | null
): string | null {
  return layout === defaultLayout(alt) ? null : TITLES[layout];
}
