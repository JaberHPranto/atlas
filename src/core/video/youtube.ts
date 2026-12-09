/** YouTube ids and timestamps, matching `src-tauri/src/youtube.rs`. */

const ID = /^[A-Za-z0-9_-]{11}$/u;
const HOST_PREFIX = /^(?:www\.|m\.|music\.)/u;
const TIME_TEXT = /^(?:(?<h>\d{1,2}):)?(?<m>\d{1,2}):(?<s>\d{2})$/u;
const T_PARAM = /^(?:(?<h>\d+)h)?(?:(?<m>\d+)m)?(?:(?<s>\d+)s?)?$/u;

/** The 11-character id from a YouTube URL (any common form) or a bare id. */
export function videoId(input: string): string | null {
  const text = input.trim();
  if (ID.test(text)) {
    return text;
  }
  let url: URL;
  try {
    url = new URL(text.includes("://") ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(HOST_PREFIX, "");
  const [first = "", second = ""] = url.pathname.split("/").filter(Boolean);
  const candidate = idFromParts(host, first, second, url.searchParams);
  return candidate && ID.test(candidate) ? candidate : null;
}

const PATH_FORMS = new Set(["shorts", "embed", "live", "v"]);

function idFromParts(
  host: string,
  first: string,
  second: string,
  query: URLSearchParams
) {
  if (host === "youtu.be") {
    return first;
  }
  if (host !== "youtube.com" && host !== "youtube-nocookie.com") {
    return null;
  }
  if (first === "watch") {
    return query.get("v");
  }
  return PATH_FORMS.has(first) ? second : null;
}

export const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;

/** 754 → "12:34", 3723 → "1:02:03". */
export function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** "12:34" or "1:02:03" → seconds; null if it isn't a time. */
export function parseTime(text: string): number | null {
  const groups = TIME_TEXT.exec(text.trim())?.groups;
  if (!groups) {
    return null;
  }
  return (
    Number(groups.h ?? 0) * 3600 + Number(groups.m) * 60 + Number(groups.s)
  );
}

/** The link a timestamp chip saves as: plays from that second on YouTube too. */
export const timestampHref = (id: string, seconds: number) =>
  `${watchUrl(id)}&t=${Math.floor(seconds)}s`;

/** Reads `t=754s`, `t=754` or `t=1h2m3s` from a YouTube URL. */
export function timeParam(href: string): number | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const t = url.searchParams.get("t") ?? url.searchParams.get("start");
  const groups = t ? T_PARAM.exec(t)?.groups : undefined;
  if (!(t && groups)) {
    return null;
  }
  return (
    Number(groups.h ?? 0) * 3600 +
    Number(groups.m ?? 0) * 60 +
    Number(groups.s ?? 0)
  );
}
