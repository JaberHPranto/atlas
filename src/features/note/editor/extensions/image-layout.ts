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

/** Captures (alt text is a time) default to small; other pictures to full. */
const defaultLayout = (alt: string | null): ImageLayout =>
  alt && parseTime(alt) !== null ? "small" : "full";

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
