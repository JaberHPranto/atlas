import { Link04Icon } from "@hugeicons/core-free-icons";
import { useNavigate } from "@tanstack/react-router";
import { mergeAttributes, Node } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import type { NodeViewProps } from "@tiptap/react";
import { NodeViewWrapper, ReactNodeViewRenderer } from "@tiptap/react";
import Suggestion from "@tiptap/suggestion";
import type { NoteSummary } from "@/core/platform";
import { vault } from "@/core/platform";
import { useCreateNote, useResolveLink } from "@/core/vault/queries";
import { cx, Icon } from "@/design";
import { popupRenderer, SuggestionList } from "../suggestion-popup";

const WikiLinkKey = new PluginKey("wiki-link-suggest");
const WIKI_LINK =
  /^\[\[(?<target>[^[\]|#\n]+)(?:#(?<heading>[^[\]|\n]*))?(?:\|(?<label>[^[\]\n]*))?\]\]/u;
const MD_EXT = /\.md$/u;

interface WikiLinkAttrs {
  heading: string | null;
  label: string | null;
  target: string;
}

/** What the chip shows: the label, else the target with its heading. */
const display = ({ target, heading, label }: WikiLinkAttrs) =>
  label || (heading ? `${target} › ${heading}` : target);

function WikiLinkView({ node, selected }: NodeViewProps) {
  const attrs = node.attrs as WikiLinkAttrs;
  const navigate = useNavigate();
  const resolved = useResolveLink(attrs.target);
  const create = useCreateNote();
  const missing = resolved.isSuccess && !resolved.data;

  const open = async () => {
    const note =
      resolved.data ??
      (await create.mutateAsync({
        folder: "",
        title: attrs.target,
        kind: "note",
      }));
    navigate({ to: "/note/$", params: { _splat: note.path } });
  };

  return (
    <NodeViewWrapper as="span" className="wiki-link-wrap">
      <button
        className={cx(
          "wiki-link",
          missing && "wiki-link-missing",
          selected && "wiki-link-selected"
        )}
        contentEditable={false}
        onClick={open}
        title={
          missing
            ? `Create “${attrs.target}”`
            : `Open ${resolved.data?.path ?? attrs.target}`
        }
        type="button"
      >
        <Icon icon={Link04Icon} size={13} />
        {display(attrs)}
      </button>
    </NodeViewWrapper>
  );
}

type LinkChoice =
  | { kind: "note"; note: NoteSummary }
  | { kind: "create"; title: string };

/** File name without `.md`: how links refer to a note. */
const targetFor = (note: NoteSummary) =>
  note.path.split("/").at(-1)?.replace(MD_EXT, "") ?? note.title;

/** Titles that start with the query first, then titles containing it, then body matches. */
function titleRank(title: string, query: string) {
  const t = title.toLowerCase();
  if (t.startsWith(query)) {
    return 0;
  }
  return t.includes(query) ? 1 : 2;
}

async function suggest(query: string): Promise<LinkChoice[]> {
  const text = query.trim();
  const lower = text.toLowerCase();
  const found = text
    ? (await vault.search(text, 8)).map((hit) => hit.note)
    : await vault.recent(8);
  // Array.sort is stable, so search order breaks ties.
  const notes = text
    ? [...found].sort(
        (a, b) => titleRank(a.title, lower) - titleRank(b.title, lower)
      )
    : found;
  const items: LinkChoice[] = notes.map((note) => ({ kind: "note", note }));
  const exact = notes.some((n) => n.title.toLowerCase() === lower);
  if (text && !exact) {
    items.push({ kind: "create", title: text });
  }
  return items;
}

function renderSuggestion(item: LinkChoice, active: boolean) {
  return (
    <span className="flex items-center gap-2.5 px-2 py-1.5">
      <span
        className={cx(
          "grid size-7 shrink-0 place-items-center rounded-md border border-line",
          active ? "bg-panel text-text" : "bg-raised text-muted"
        )}
      >
        <Icon icon={Link04Icon} size={14} />
      </span>
      {item.kind === "note" ? (
        <span className="min-w-0 flex-1">
          <span className="text-text block truncate text-[13.5px] font-medium">
            {item.note.title}
          </span>
          <span className="text-faint block truncate text-xs">
            {item.note.folder || "Library"}
          </span>
        </span>
      ) : (
        <span className="text-muted min-w-0 flex-1 truncate text-[13.5px]">
          Create <span className="text-text font-medium">“{item.title}”</span>
        </span>
      )}
    </span>
  );
}

/**
 * `[[Wiki links]]` to other notes. Typing `[[` opens a note picker; the link
 * is stored as plain `[[Target]]` Markdown, so it works in Obsidian too.
 * Clicking a link opens its note, or creates it if no note matches yet.
 */
export const WikiLink = Node.create({
  name: "wikiLink",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      target: { default: "" },
      heading: { default: null },
      label: { default: null },
    };
  },

  parseHTML() {
    return [
      {
        tag: "span[data-wiki-link]",
        getAttrs: (el) => ({
          target: el.getAttribute("data-target") ?? "",
          heading: el.getAttribute("data-heading"),
          label: el.getAttribute("data-label"),
        }),
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    const attrs = node.attrs as WikiLinkAttrs;
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        "data-wiki-link": "",
        "data-target": attrs.target,
        "data-heading": attrs.heading,
        "data-label": attrs.label,
      }),
      display(attrs),
    ];
  },

  renderText({ node }) {
    return display(node.attrs as WikiLinkAttrs);
  },

  addNodeView() {
    return ReactNodeViewRenderer(WikiLinkView, { as: "span" });
  },

  markdownTokenizer: {
    name: "wikiLink",
    level: "inline",
    start: (src: string) => src.indexOf("[["),
    tokenize: (src: string) => {
      const match = WIKI_LINK.exec(src);
      if (!match?.groups?.target?.trim()) {
        return;
      }
      return {
        type: "wikiLink",
        raw: match[0],
        target: match.groups.target.trim(),
        heading: match.groups.heading ?? null,
        label: match.groups.label ?? null,
      };
    },
  },

  parseMarkdown: (token, helpers) =>
    helpers.createNode("wikiLink", {
      target: token.target,
      heading: token.heading,
      label: token.label,
    }),

  renderMarkdown: (node) => {
    const { target, heading, label } = node.attrs as WikiLinkAttrs;
    return `[[${target}${heading ? `#${heading}` : ""}${label ? `|${label}` : ""}]]`;
  },

  addProseMirrorPlugins() {
    return [
      Suggestion<LinkChoice>({
        editor: this.editor,
        pluginKey: WikiLinkKey,
        char: "[[",
        allowSpaces: true,
        allowedPrefixes: null,
        allow: ({ editor }) => !editor.isActive("codeBlock"),
        items: ({ query }) => suggest(query),
        command: ({ editor, range, props }) => {
          const target =
            props.kind === "note" ? targetFor(props.note) : props.title;
          // Swallow a "]]" the user may already have typed.
          const after = editor.state.doc.textBetween(
            range.to,
            Math.min(range.to + 2, editor.state.doc.content.size)
          );
          const to = after === "]]" ? range.to + 2 : range.to;
          editor
            .chain()
            .focus()
            .insertContentAt({ from: range.from, to }, [
              {
                type: "wikiLink",
                attrs: { target, heading: null, label: null },
              },
              { type: "text", text: " " },
            ])
            .run();
        },
        render: popupRenderer(SuggestionList<LinkChoice>, (props) => ({
          items: props.items,
          command: props.command,
          renderItem: renderSuggestion,
          itemKey: (item: LinkChoice) =>
            item.kind === "note" ? item.note.path : `create:${item.title}`,
          empty: "Type to find a note",
          label: "Link to a note",
        })),
      }),
    ];
  },
});
