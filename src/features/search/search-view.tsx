import { Search01Icon } from "@hugeicons/core-free-icons";
import { Link, useNavigate } from "@tanstack/react-router";
import { parseSnippet } from "@/core/vault/format";
import { useSearch } from "@/core/vault/queries";
import { useSubjectTone } from "@/core/vault/subjects";
import { Dot, Icon, PencilLine } from "@/design";

export function SearchView({ query }: { query: string }) {
  const navigate = useNavigate();
  const results = useSearch(query);
  const subjectTone = useSubjectTone();

  return (
    <div className="h-full overflow-y-auto px-12 py-10">
      <h1 className="font-display text-[32px] font-semibold tracking-[-0.03em]">
        Search
      </h1>
      <PencilLine width={110} />
      <label className="border-aqua/50 bg-window mt-6 flex h-[52px] max-w-[680px] items-center gap-3 rounded-full border px-4.5">
        <Icon className="text-muted" icon={Search01Icon} size={18} />
        <span className="sr-only">Search notes</span>
        <input
          autoFocus
          className="text-text placeholder:text-faint flex-1 bg-transparent text-base outline-none"
          onChange={(e) =>
            navigate({
              to: "/search",
              search: { q: e.target.value },
              replace: true,
            })
          }
          placeholder="Search titles and notes…"
          value={query}
        />
      </label>

      <div className="mt-6 flex max-w-[680px] flex-col gap-1">
        {query && results.data?.length === 0 ? (
          <p className="text-muted">Nothing found. Try fewer words.</p>
        ) : null}
        {results.data?.map((hit) => (
          <Link
            className="hover:bg-raised rounded-xl px-3.5 py-3"
            key={hit.note.path}
            params={{ _splat: hit.note.path }}
            to="/note/$"
          >
            <div className="flex items-center gap-2.5">
              <Dot tone={subjectTone(hit.note.folder)} />
              <span className="font-semibold">{hit.note.title}</span>
              <span className="text-faint text-xs">{hit.note.folder}</span>
            </div>
            <p className="text-muted mt-1 ml-[18px] text-[13.5px]">
              {parseSnippet(hit.snippet).map((part) =>
                part.match ? (
                  <mark
                    className="text-text rounded bg-(--soft-butter) px-0.5"
                    key={part.start}
                  >
                    {part.text}
                  </mark>
                ) : (
                  <span key={part.start}>{part.text}</span>
                )
              )}
            </p>
          </Link>
        ))}
      </div>
    </div>
  );
}
