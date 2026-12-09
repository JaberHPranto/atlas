import {
  Add01Icon,
  ArrowDown01Icon,
  Cancel01Icon,
} from "@hugeicons/core-free-icons";
import { useState } from "react";
import type { NoteKind, NoteSummary } from "@/core/platform";
import { KIND_LABEL } from "@/core/vault/format";
import { useSetNoteMeta } from "@/core/vault/queries";
import { useSubjectTone } from "@/core/vault/subjects";
import { ContextMenu, Icon, Pill } from "@/design";

const KINDS = Object.keys(KIND_LABEL) as NoteKind[];

/** The pills above a note's title: its kind (click to change) and its tags (add, remove). */
export function NoteMeta({ summary }: { summary: NoteSummary }) {
  const setMeta = useSetNoteMeta(summary.path);
  const subjectTone = useSubjectTone();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [draft, setDraft] = useState<string | null>(null);

  const save = (kind: NoteKind, tags: string[]) =>
    setMeta.mutate({ kind, tags });
  const addTag = () => {
    const tag = draft?.trim();
    setDraft(null);
    if (tag) {
      save(summary.kind, [...summary.tags, tag]);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        aria-haspopup="menu"
        aria-label={`Kind: ${KIND_LABEL[summary.kind]}. Change kind`}
        className="focus-visible:outline-aqua rounded-full focus-visible:outline-2"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          setMenu({ x: rect.left, y: rect.bottom + 6 });
        }}
        type="button"
      >
        <Pill tone={subjectTone(summary.folder)}>
          {KIND_LABEL[summary.kind]}
          <Icon icon={ArrowDown01Icon} size={12} />
        </Pill>
      </button>
      {menu ? (
        <ContextMenu
          items={KINDS.map((kind) => ({
            label: KIND_LABEL[kind],
            onSelect: () => save(kind, summary.tags),
            disabled: kind === summary.kind,
          }))}
          label="Note kind"
          onClose={() => setMenu(null)}
          x={menu.x}
          y={menu.y}
        />
      ) : null}

      {summary.tags.map((tag) => (
        <span className="group relative" key={tag}>
          <Pill tone="mint">#{tag}</Pill>
          <button
            aria-label={`Remove tag ${tag}`}
            className="border-line-strong bg-panel text-muted hover:text-coral absolute -top-1.5 -right-1.5 hidden size-4.5 place-items-center rounded-full border group-hover:grid focus-visible:grid"
            onClick={() =>
              save(
                summary.kind,
                summary.tags.filter((t) => t !== tag)
              )
            }
            type="button"
          >
            <Icon icon={Cancel01Icon} size={10} />
          </button>
        </span>
      ))}

      {draft === null ? (
        <button
          aria-label="Add tag"
          className="text-faint hover:bg-raised hover:text-text flex h-6 items-center gap-1 rounded-full px-2 text-xs"
          onClick={() => setDraft("")}
          type="button"
        >
          <Icon icon={Add01Icon} size={12} />
          Tag
        </button>
      ) : (
        <input
          aria-label="New tag"
          autoFocus
          className="border-aqua bg-window text-text h-6 w-28 rounded-full border px-2.5 text-xs outline-none"
          onBlur={addTag}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addTag();
            } else if (e.key === "Escape") {
              setDraft(null);
            }
          }}
          placeholder="caching"
          value={draft}
        />
      )}
    </div>
  );
}
