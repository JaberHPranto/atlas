import { Link04Icon } from "@hugeicons/core-free-icons";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { Backlink } from "@/core/platform";
import { useBacklinks } from "@/core/vault/queries";
import { Icon } from "@/design";

const LINK_SYNTAX =
  /\[\[(?<target>[^[\]|#\n]+)(?:#[^[\]|\n]*)?(?:\|(?<label>[^[\]\n]*))?\]\]/gu;
const MD_LINK = /\[(?<text>[^\]]*)\]\([^)]*\)/gu;
const MARKS = /[*_`>#]|^\s*[-+]\s(?:\[[ x]\]\s)?|==/gu;

/** A backlink's line as plain text: links shown by their label, Markdown marks dropped. */
function plainContext(line: string) {
  return line
    .replace(LINK_SYNTAX, (...args: unknown[]) => {
      const { target = "", label } = args.at(-1) as Record<
        string,
        string | undefined
      >;
      return label || target;
    })
    .replace(MD_LINK, "$<text>")
    .replace(MARKS, "")
    .trim();
}

/** How many notes show before "+N". */
const SHOWN = 3;

/** One linking note: a pill; hover or focus shows the line that links here. */
function BacklinkPill({
  backlink,
  index,
}: {
  backlink: Backlink;
  index: number;
}) {
  const tipId = `backlink-tip-${index}`;
  return (
    <span className="group relative">
      <Link
        aria-describedby={tipId}
        className="text-aqua hover:text-text focus-visible:text-text focus-visible:outline-aqua block rounded-full bg-(--soft-aqua) px-2.5 py-1 text-[13px] font-medium no-underline focus-visible:outline-2"
        params={{ _splat: backlink.note.path }}
        to="/note/$"
      >
        {backlink.note.title}
      </Link>
      <span
        className="border-line-strong bg-raised shadow-pop pointer-events-none invisible absolute top-full left-0 z-20 mt-2 w-[300px] rounded-xl border px-3 py-2.5 opacity-0 transition-opacity duration-(--dur) group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100"
        id={tipId}
        role="tooltip"
      >
        <span className="text-faint block text-xs">
          {backlink.note.folder || "Library"}
        </span>
        <span className="text-muted mt-0.5 line-clamp-3 block text-[13px] leading-[19px]">
          {plainContext(backlink.context)}
        </span>
      </span>
    </span>
  );
}

/**
 * "Linked from": one quiet line at the end of the note, a pill per linking
 * note (hover for the line that links). Nothing at all when no note links here.
 */
export function Backlinks({ path }: { path: string }) {
  const backlinks = useBacklinks(path);
  const [showAll, setShowAll] = useState(false);
  const items = backlinks.data ?? [];
  if (items.length === 0) {
    return null;
  }
  const visible = showAll ? items : items.slice(0, SHOWN);
  const hidden = items.length - visible.length;

  return (
    <section
      aria-label="Linked from"
      className="mt-10 flex flex-wrap items-center gap-2"
    >
      <Icon className="text-faint" icon={Link04Icon} size={14} />
      <span className="text-faint text-[13px]">Linked from</span>
      {visible.map((backlink, index) => (
        <BacklinkPill
          backlink={backlink}
          index={index}
          key={backlink.note.path}
        />
      ))}
      {hidden > 0 ? (
        <button
          aria-label={`Show ${hidden} more`}
          className="border-line-strong text-muted hover:text-text rounded-full border px-2.5 py-[3px] text-[13px] font-medium"
          onClick={() => setShowAll(true)}
          type="button"
        >
          +{hidden}
        </button>
      ) : null}
    </section>
  );
}
