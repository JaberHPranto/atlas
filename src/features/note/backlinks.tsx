import { Link04Icon } from "@hugeicons/core-free-icons";
import { Link } from "@tanstack/react-router";
import { useBacklinks } from "@/core/vault/queries";
import { Icon } from "@/design";

const LINK_SYNTAX =
  /\[\[(?<target>[^[\]|#\n]+)(?:#[^[\]|\n]*)?(?:\|(?<label>[^[\]\n]*))?\]\]/gu;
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
    .replace(MARKS, "")
    .trim();
}

/** "Linked from": every note with a `[[link]]` to this one, with the line that links. */
export function Backlinks({ path }: { path: string }) {
  const backlinks = useBacklinks(path);
  const items = backlinks.data ?? [];

  return (
    <section aria-label="Backlinks" className="border-line mt-14 border-t pt-5">
      <h2 className="text-faint flex items-center gap-2 text-xs font-semibold tracking-[0.08em] uppercase">
        <Icon icon={Link04Icon} size={14} />
        Linked from
        <span className="font-mono text-[11px]">{items.length}</span>
      </h2>
      {items.length === 0 ? (
        <p className="text-faint mt-2 text-[13px]">
          No notes link here yet. Type{" "}
          <span className="text-muted font-mono">[[</span> in another note to
          link to this one.
        </p>
      ) : (
        <ul className="mt-3 grid gap-2">
          {items.map(({ note, context }) => (
            <li key={note.path}>
              <Link
                className="border-line bg-raised hover:border-line-strong hover:bg-hover block rounded-xl border px-3.5 py-2.5"
                params={{ _splat: note.path }}
                to="/note/$"
              >
                <span className="flex items-baseline gap-2">
                  <span className="text-text text-[13.5px] font-medium">
                    {note.title}
                  </span>
                  <span className="text-faint truncate text-xs">
                    {note.folder || "Library"}
                  </span>
                </span>
                <span className="text-muted mt-0.5 line-clamp-2 block text-[13px]">
                  {plainContext(context)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
